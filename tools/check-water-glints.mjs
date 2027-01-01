// Offline proof of the shipped resolve on synthetic highlights. No images,
// phone reports, network traffic outside loopback, or timing claims.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { reconstructionJitter, reconstructionSource } from '../gpu/reconstruction.js'
import { launchGpu } from './browser.mjs'

const server = createServer((req, res) => res.end('<!doctype html><title>Water grid</title>'))
await new Promise((ok, fail) => server.on('error',fail).listen(0,'127.0.0.1',ok))
let browser
try {
  browser = await launchGpu()
  const page = await browser.newPage()
  await page.goto('http://127.0.0.1:' + server.address().port)
  const sources = [false,true].flatMap(tiled => [false,true].map(neural => reconstructionSource(tiled,neural)))
  const jitter = Array.from({length:32}, (_,i) => reconstructionJitter(i,32))
  const report = await page.evaluate(async ({sources,jitter}) => {
    const device = await (await navigator.gpu.requestAdapter()).requestDevice()
    const {queue} = device, U=GPUTextureUsage, B=GPUBufferUsage
    device.pushErrorScope('validation')
    const uniform=device.createBuffer({size:240,usage:B.UNIFORM|B.COPY_DST})
    const data=new Float32Array(60)
    for(let m=0;m<48;m+=16) for(let d=0;d<16;d+=5)data[m+d]=1
    data.set([2/3,2,0,1],48)
    const w=24,h=20
    const tex=(format,usage=U.COPY_DST,size=[w,h])=>device.createTexture({
      size,format,usage:usage|U.TEXTURE_BINDING,
    })
    const depth=tex('depth32float',U.RENDER_ATTACHMENT)
    const cmd=device.createCommandEncoder()
    cmd.beginRenderPass({colorAttachments:[],depthStencilAttachment:{
      view:depth.createView(),depthClearValue:.5,depthLoadOp:'clear',depthStoreOp:'store',
    }}).end()
    queue.submit([cmd.finish()])
    const tags=tex('r8uint'), sea=tex('r8uint'), source=tex('rgba8unorm')
    const pastMeta=tex('r32uint'), meta=tex('r32uint',U.STORAGE_BINDING|U.COPY_SRC)
    const put=(t,bytes)=>queue.writeTexture({texture:t},bytes,{bytesPerRow:bytes.byteLength/h},[w,h])
    put(tags,new Uint8Array(w*h).fill(1))
    const results=[]
    for (const [id,code] of sources.entries()){
      const pipeline=await device.createComputePipelineAsync({
        layout:'auto',compute:{module:device.createShaderModule({code})},
      })
      let tests=0, before=0, after=0, maxResidual=0, middle=0, middleBase=0, gaps=0, gapsBase=0
      for(const [ow,oh] of [[48,40],[40,33],[36,30]]){
        const out=tex('rgba8unorm',U.STORAGE_BINDING|U.COPY_SRC,[ow,oh])
        const past=tex('rgba8unorm',U.COPY_DST,[ow,oh])
        const read=device.createBuffer({size:256*(oh+h),usage:B.MAP_READ|B.COPY_DST})
        const inputs=[null,depth,tags,source,past,pastMeta,out,meta,source,depth,sea]
        // Valid packed history at unit depth for tracked neighbours.
        put(pastMeta,new Uint32Array(w*h).fill(0x3f800007))
        queue.writeTexture({texture:past},new Uint8Array(ow*oh*4).fill(23),{bytesPerRow:ow*4},[ow,oh])
        const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
          entries:inputs.map((t,binding)=>({binding,resource:t?.createView()??{buffer:uniform}}))})
        const frame=async (kind,marked,phase)=>{
          const [jx,jy]=jitter[phase]
          data[50]=phase%2
          data.set([jx/w,jy/h,jx/w,jy/h,+(kind!=='disabled'),1,0,0],52)
          queue.writeBuffer(uniform,0,data)
          const pixels=new Uint8Array(w*h*4), flags=new Uint8Array(w*h).fill(kind==='spray'?0:6)
          for(let i=0;i<w*h;i++){
            const x=i%w,y=Math.floor(i/w)
            if(kind==='mixed' && (x+phase)%2)flags[i]=0
            const lit=kind==='three'?(x===10&&y===10||x===10&&y===12||x===12&&y===10):
              kind==='single'?x===10&&y===10:kind==='line'?x===10:
              kind==='diagonal'?x===y&&x%2===0:
              kind==='gaps'?(x+phase)%4===0&&(y+(phase>>1))%2===0:
              kind==='band'?x>=8&&x<15:((x+phase)%2===0&&(y+(phase>>1))%2===0)
            const value=lit?213:121
            const base=kind==='tracked'&&!lit?(x%2?226:113):255
            pixels.set([value,value,value,lit&&marked?254:base],4*i)
          }
          put(source,pixels)
          put(sea,flags)
          const enc=device.createCommandEncoder()
          const pass=enc.beginComputePass()
          pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.dispatchWorkgroups(Math.ceil(ow/8),Math.ceil(oh/8));pass.end()
          enc.copyTextureToBuffer({texture:out},{buffer:read,bytesPerRow:256},[ow,oh])
          enc.copyTextureToBuffer({texture:meta},{buffer:read,offset:256*oh,bytesPerRow:256},[w,h])
          queue.submit([enc.finish()])
          await read.mapAsync(GPUMapMode.READ)
          const bytes=new Uint8Array(read.getMappedRange()).slice()
          read.unmap()
          return bytes
        }
        for(const kind of ['grid','single','line','band','spray','disabled','mixed','three','tracked','gaps','diagonal']){
          const target=ow>=40&&(kind==='grid'||kind==='tracked'||kind==='gaps')
          for(let phase=0;phase<(target?32:4);phase++){
            const a=await frame(kind,false,phase),b=await frame(kind,true,phase)
            let lo=255,hi=0,loB=255,hiB=0
            for(let y=0;y<oh+h;y++)for(let x=0;x<(y<oh?ow:w);x++){
              const i=256*y+4*x
              if(a[i+3]!==b[i+3]||(!target||y>=oh)&&
                  (a[i]!==b[i]||a[i+1]!==b[i+1]||a[i+2]!==b[i+2]))
                throw Error('Changed control or metadata: '+[id,ow,kind,phase,x,y])
              if(target&&x>=11&&y>=11&&x<ow-11&&y<oh-11){
                lo=Math.min(lo,a[i]);hi=Math.max(hi,a[i])
                loB=Math.min(loB,b[i]);hiB=Math.max(hiB,b[i])
              }
            }
            if(target){
              if(kind==='gaps'){
                if(ow===48){gapsBase+=hi-lo;gaps+=hiB-loB}
              }else if(ow===48){
                before+=hi-lo;after+=hiB-loB;maxResidual=Math.max(maxResidual,hiB-loB)
              }else{
                middleBase+=hi-lo;middle+=hiB-loB
              }
            }
            tests++
          }
        }
        out.destroy();past.destroy();read.destroy()
      }
      results.push({id,tests,before,after,maxResidual,middleBase,middle,gapsBase,gaps})
    }
    const error=await device.popErrorScope()
    device.destroy()
    if(error)throw Error(error.message)
    return results
  },{sources,jitter})
  console.log(report)
  for(const row of report){
    assert(row.gapsBase>0 && row.gaps<row.gapsBase*.85)
    assert(row.middle<row.middleBase && row.middle>.4*row.middleBase)
    assert(row.before>0 && row.after<row.before*.1 && row.maxResidual<7)
  }
} finally {
  await browser?.close()
  server.close()
}
