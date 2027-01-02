// Focused software/native WebGPU numerical comparison. Read bytes only,
// never a screenshot. The original fragment eye math and vertex version
// see identical encoded scene radiance, halos, flags and exposure texel.
import assert from 'node:assert/strict'
import { compile } from './gpu-shaders.mjs'
import { presentationSource, previousPresentation } from './presentation-shaders.mjs'
import { launchGpu } from './browser.mjs'

const programs = [false,true].map(spatial => {
  const next = presentationSource(spatial)
  return [compile(previousPresentation(next)), compile(next)]
})
const browser = await launchGpu()
try {
  const page = await browser.newPage()
  const origin = 'http://127.0.0.1:' + (process.env.PORT || 3000)
  assert.equal(new URL(origin).hostname,'127.0.0.1')
  await page.goto(origin + '/credits.txt')
  const result = await page.evaluate(async programs => {
    const device = await (await navigator.gpu.requestAdapter()).requestDevice()
    device.pushErrorScope('validation')
    const B = GPUBufferUsage, U = GPUTextureUsage
    const sampler = device.createSampler({ minFilter:'linear',magFilter:'linear' })
    const nearest = device.createSampler({ minFilter:'nearest',magFilter:'nearest' })
    const vertex = {
      position: new Float32Array([-1,-1,0, 1,-1,0, -1,1,0, -1,1,0, 1,-1,0, 1,1,0]),
      uv: new Float32Array([0,0, 1,0, 0,1, 0,1, 1,0, 1,1]),
    }
    const buffers = Object.fromEntries(Object.entries(vertex).map(([name,data]) => {
      const b = device.createBuffer({ size:data.byteLength,usage:B.VERTEX|B.COPY_DST })
      device.queue.writeBuffer(b,0,data)
      return [name,b]
    }))
    async function prepare(p) {
      const pipeline = await device.createRenderPipelineAsync({
        layout:'auto',
        vertex:{
          module:device.createShaderModule({ code:p.vertex }),
          buffers:p.attributes.map((name,loc) => ({
            arrayStride:name === 'position' ? 12 : 8,
            attributes:[{ shaderLocation:loc,offset:0,format:name === 'position' ? 'float32x3' : 'float32x2' }],
          })),
        },
        fragment:{ module:device.createShaderModule({ code:p.fragment }),targets:[{ format:'rgba8unorm' }] },
        primitive:{ topology:'triangle-list' },
      })
      const uniform = device.createBuffer({ size:p.slots*16,usage:B.UNIFORM|B.COPY_DST })
      return { p,pipeline,uniform }
    }
    const variants = await Promise.all(programs.map(pair => Promise.all(pair.map(prepare))))
    function texture(width,height,seed,flags = false) {
      const t = device.createTexture({ size:[width,height],format:'rgba8unorm',usage:U.TEXTURE_BINDING|U.COPY_DST })
      const bytes = new Uint8Array(width*height*4)
      const ids = [0,4,17,69,56,6,7,2,3]
      for(let i=0;i<width*height;i++) {
        const x = i%width, y = Math.floor(i/width)
        bytes.set([(i*17+seed)%256,(x*71+y*9+seed)%256,(x*3+y*47+seed*9)%256,flags ? ids[i%ids.length] : 255],i*4)
      }
      device.queue.writeTexture({ texture:t },bytes,{ bytesPerRow:width*4 },[width,height])
      return t
    }
    const configs = [
      { w:48,h:36,ow:48,oh:36,sharpen:0,sharpness:0,temporal:false },
      { w:37,h:25,ow:37,oh:25,sharpen:0,sharpness:1,temporal:false },
      { w:32,h:24,ow:48,oh:36,sharpen:.42,sharpness:.58,temporal:false },
      { w:37,h:25,ow:37,oh:25,sharpen:0,sharpness:0,temporal:true },
      { w:48,h:36,ow:48,oh:36,sharpen:0,sharpness:.58,temporal:true },
    ]
    const eyes = [[0,0],[35,127],[51,0],[80,127],[128,150],[178,15],[220,254],[255,255]]
    let cases=0,pixels=0
    for(const [spatial, pair] of variants.entries()) for(const cfg of configs) {
      const { w,h,ow,oh,sharpen,sharpness,temporal }=cfg
      const images = {
        source:texture(w,h,17,temporal),
        smallHalo:texture(5,4,39),
        wideHalo:texture(3,2,61),
        exposureMap:texture(1,1,0),
      }
      const target = device.createTexture({ size:[ow,oh],format:'rgba8unorm',usage:U.RENDER_ATTACHMENT|U.COPY_SRC })
      const read = device.createBuffer({ size:256*oh,usage:B.COPY_DST|B.MAP_READ })
      const uniforms={ haloGain:[.054,.01],texelStep:[1/w,1/h],displayStep:[1/ow,1/oh],sharpen:[sharpen],sharpness:[sharpness],temporal:[+temporal] }
      const binds = pair.map(({p,pipeline,uniform}) => {
        const f=new Float32Array(p.slots*4)
        f.set([ow,oh,-1,0])
        for(const item of p.uniforms) f.set(uniforms[item.name],item.slot*4)
        device.queue.writeBuffer(uniform,0,f)
        const entries=[{ binding:0,resource:{ buffer:uniform } }]
        for(const { name,binding,samplerVisibility } of p.textures) {
          entries.push({ binding,resource:images[name].createView() })
          if(samplerVisibility)entries.push({ binding:binding+1,resource:name==='exposureMap' ? nearest : sampler })
        }
        return device.createBindGroup({ layout:pipeline.getBindGroupLayout(0),entries })
      })
      async function run(i) {
        const { p,pipeline }=pair[i]
        const enc=device.createCommandEncoder()
        const pass=enc.beginRenderPass({ colorAttachments:[{ view:target.createView(),loadOp:'clear',storeOp:'store' }] })
        pass.setPipeline(pipeline)
        pass.setBindGroup(0,binds[i])
        for(const [loc,name] of p.attributes.entries())pass.setVertexBuffer(loc,buffers[name])
        pass.draw(6);pass.end()
        enc.copyTextureToBuffer({ texture:target },{ buffer:read,bytesPerRow:256 },[ow,oh])
        device.queue.submit([enc.finish()])
        await read.mapAsync(GPUMapMode.READ)
        const bytes=new Uint8Array(read.getMappedRange()).slice()
        read.unmap()
        return bytes
      }
      for(const [r,g] of eyes) {
        device.queue.writeTexture({ texture:images.exposureMap },new Uint8Array([r,g,0,255]),{ bytesPerRow:4 },[1,1])
        const a=await run(0),b=await run(1)
        for(let y=0;y<oh;y++)for(let x=0;x<ow;x++)for(let k=0;k<4;k++){
          const i=y*256+4*x+k
          if(a[i]!==b[i])throw Error('Presentation byte mismatch '+JSON.stringify({ spatial,cfg,r,g,x,y,k,old:a[i],next:b[i] }))
        }
        cases++;pixels+=ow*oh
      }
      for(const t of [...Object.values(images),target,read])t.destroy()
    }
    const error=(await device.popErrorScope())?.message
    device.destroy()
    return { cases,pixels,error }
  },programs)
  assert.equal(result.error,undefined)
  assert.equal(result.cases,80)
  assert(result.pixels>100000)
  console.log('Matched all presentation RGBA bytes for',result.cases,'cases and',result.pixels,'pixels')
} finally {
  await browser.close()
}
