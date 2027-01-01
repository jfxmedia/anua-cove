// Offline experiment only. This file is not imported by the game.
// Compares production downsample WGSL against tile-local R8 mip generation.
// No network access, screenshots, settings, or model/asset changes.
// CHROME=/usr/bin/chromium CHROME_SANDBOX=1 node tools/check-caustic-mip-fusion.mjs
// Use --cpu-only for arithmetic, layout, and shader translation checks.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { translate } from 'naga-wasm'
import { launchGpu } from './browser.mjs'
import { effectScales, projectorWidth } from '../src/resolution.js'

const production = await readFile(new URL('../gpu/textures.js', import.meta.url), 'utf8')
const baseline = /function downsample\(device, timer\) \{[\s\S]*?createShaderModule\(\{\s*code: `([\s\S]*?)`,/.exec(production)?.[1]
assert(baseline?.includes('return textureSampleLevel(src,tap,in.uv,0.);'), 'Production downsample changed; review this experiment')
const widths = [...new Set(Object.values(effectScales).flatMap(effects =>
  [1, 400000, 1000000, 2000000].map(pixels => projectorWidth(effects, pixels, 1))))].sort((a,b) => a-b)
const dimensions = widths.map(w => [w, w * 1.25])
const eligible = dimensions.filter(([w,h]) => w % 16 === 0 && h % 16 === 0)
const excluded = dimensions.filter(size => !eligible.includes(size))
assert(eligible.every(([w]) => w % 64 === 0), 'Packed alternative needs 64-wide source tiles')
const policies = ['half-up', 'half-even']

// The direct path uses one 16x16 source tile per 64-lane workgroup.
// The packed path uses a 64x16 source tile per 256-lane workgroup, so
// even mip 4 has complete, nonoverlapping four-byte words. It needs no
// storage-texture feature and copies the packed bytes into true R8 textures.
// Shared arrays are separate for each level: no reader/writer races.
function shader(path, policy) {
  const packed = path === 'packed', tw = packed ? 32 : 8, th = 8
  const levels = Array.from({ length: 4 }, (_, i) => ({ w: tw >> i, h: th >> i, n: i+1 }))
  const declarations = levels.map(({w,h,n}) => `var<workgroup> mip${n}: array<u32,${w*h}>;`).join('\n')
  const outputs = packed
    ? '@group(0) @binding(2) var<storage,read_write> output: array<u32>;'
    : levels.map(({n}) => `@group(0) @binding(${n+1}) var out${n}: texture_storage_2d<r8unorm,write>;`).join('\n')
  const quantize = policy === 'half-up'
    ? 'return pack4x8unorm(vec4f(x)) & 255u;'
    : 'let v=clamp(x,0.,1.)*255.; let lower=u32(v); let f=v-f32(lower); return lower+select(0u,1u,f>.5||(f==.5&&(lower&1u)==1u));'
  const reduce = policy === 'half-up' ? 'return (sum+2u)/4u;' :
    'let q=sum/4u; let r=sum%4u; return q+select(0u,1u,r>2u||(r==2u&&(q&1u)==1u));'
  const stores = levels.map(({w,h,n}) => packed ? `
  // Each writer owns exactly four adjacent bytes; no atomics or padding writes.
  if (lid.x<${w/4}u && lid.y<${h}u) {
    let x=lid.x*4u;
    let i=lid.y*${w}u+x;
    let at=vec2u(group.x*${w}u+x,group.y*${h}u+lid.y);
    let word=mip${n}[i] | (mip${n}[i+1u]<<8u) | (mip${n}[i+2u]<<16u) | (mip${n}[i+3u]<<24u);
    output[offset(${n}u,base)+at.y*pitch(base.x>>${n}u)+at.x/4u]=word;
  }` : `
  if (lid.x<${w}u && lid.y<${h}u) {
    let at=group.xy*vec2u(${w},${h})+lid.xy;
    textureStore(out${n},vec2i(at),vec4f(f32(mip${n}[lid.y*${w}u+lid.x])/255.,0.,0.,1.));
  }`)
  const reductions = levels.slice(1).map(({w,h,n}) => `
  if (lid.x<${w}u && lid.y<${h}u) {
    let p=lid.y*4u*${w}u+lid.x*2u;
    let sum=mip${n-1}[p]+mip${n-1}[p+1u]+mip${n-1}[p+${w*2}u]+mip${n-1}[p+${w*2+1}u];
    mip${n}[lid.y*${w}u+lid.x]=average(sum);
  }
  workgroupBarrier();${stores[n-1]}`).join('\n')
  return `
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var tap: sampler;
${outputs}
${declarations}
fn quantize(x:f32)->u32 { ${quantize} }
fn average(sum:u32)->u32 { ${reduce} }
${packed ? `
fn pitch(w:u32)->u32 { return ((w+255u)/256u)*64u; }
fn offset(level:u32,base:vec2u)->u32 {
  var words=0u;
  for(var i=1u;i<level;i++) { words+=pitch(base.x>>i)*(base.y>>i); }
  return words;
}` : ''}
@compute @workgroup_size(${tw},${th})
fn main(@builtin(local_invocation_id) lid:vec3u,@builtin(workgroup_id) group:vec3u) {
  let base=textureDimensions(src);
  let at=group.xy*vec2u(${tw},${th})+lid.xy;
  let uv=(vec2f(at)+.5)/vec2f(base/2u);
  mip1[lid.y*${tw}u+lid.x]=quantize(textureSampleLevel(src,tap,uv,0.).r);
  workgroupBarrier();${stores[0]}
  ${reductions}
}`
}

const variants = ['storage-r8','packed'].flatMap(path => policies.map(policy =>
  ({ path, policy, code: shader(path, policy) })))
for (const { path, policy, code } of variants) {
  const spirv = translate({ from:'wgsl', to:'spirv', source:code })
  assert.equal(spirv[0], 0x07230203, path+' '+policy)
}
function average(sum, policy) {
  const q = Math.floor(sum/4), r = sum%4
  return q + Number(r>2 || r===2 && (policy==='half-up' || q%2===1))
}
for(let sum=0;sum<=1020;sum++) {
  assert.equal(average(sum,'half-up'), Math.round(sum/4))
  assert.equal(average(sum,'half-even'), sum%4===2 ? (Math.floor(sum/4)%2 ? Math.ceil(sum/4) : Math.floor(sum/4)) : Math.round(sum/4))
  assert(average(sum,'half-up')>=0 && average(sum,'half-up')<=255)
}
let packedWords=0
const cost = eligible.map(([w,h]) => {
  let offset=0, texels=0
  for (let level=1;level<=4;level++) {
    const width=w>>level, height=h>>level, pitch=Math.ceil(width/256)*256, tileWidth=64>>level, tileHeight=16>>level
    const written=new Uint8Array(pitch*height/4)
    assert(width%tileWidth===0 && height%tileHeight===0 && tileWidth%4===0)
    for(let gy=0;gy<height/tileHeight;gy++) for(let gx=0;gx<width/tileWidth;gx++) {
      for(let y=0;y<tileHeight;y++) for(let x=0;x<tileWidth;x+=4) {
        const word=(gy*tileHeight+y)*pitch/4+(gx*tileWidth+x)/4
        assert.equal(written[word]++,0,'Packed output overlap')
      }
    }
    for(let y=0;y<height;y++) for(let x=0;x<pitch;x+=4)
      assert.equal(written[y*pitch/4+x/4],Number(x<width),'Packed output hole/padding write')
    packedWords+=width*height/4; texels+=width*height; offset+=pitch*height
  }
  return {width:w,height:h,baselineFilteredSamples:texels,fusedFilteredSamples:w*h/4,
    savedFilteredSamples:texels-w*h/4,packedScratchBytes:offset,packedOutputBytes:texels,
    baselinePasses:4,directDispatches:1,packedDispatches:1,packedCopies:4}
})
console.log(JSON.stringify({cpu:{wgslVariants:variants.length,roundingSums:1021,
  packedWords,excluded:excluded.map(size=>({size,reason:'odd dimensions before mip 4; original render chain required'})),cost}},null,2))
if (process.argv.includes('--cpu-only')) process.exit(0)

// Independent loopback page, no external site or normal game required.
const server=createServer((_,reply)=>reply.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end('<!doctype html><title>Caustic mip fusion proof</title>'))
await new Promise((resolve,reject)=>{ server.once('error',reject); server.listen(0,'127.0.0.1',resolve) })
let browser
try {
  browser=await launchGpu()
  const page=await browser.newPage()
  await page.goto('http://127.0.0.1:'+server.address().port+'/')
  const result=await page.evaluate(async ({baseline,variants,eligible,excluded})=>{
    const adapter=await navigator.gpu?.requestAdapter()
    if(!adapter) return {status:'SKIP',reason:'Browser did not expose a WebGPU adapter'}
    const tier=adapter.features.has('texture-formats-tier1') ? 'texture-formats-tier1' :
      adapter.features.has('texture-formats-tier2') ? 'texture-formats-tier2' : null
    const skips=[]
    let device
    if(tier&&adapter.limits.maxStorageTexturesPerShaderStage>=4) {
      try { device=await adapter.requestDevice({requiredFeatures:[tier]}) }
      catch(e) { skips.push({path:'storage-r8',reason:'Optional device request failed: '+e.message}) }
    } else skips.push({path:'storage-r8',reason:'No R8 storage feature or four storage texture bindings'})
    if(!device) {
      // A fresh adapter avoids reusing one consumed by a failed requestDevice.
      const fallback=await navigator.gpu.requestAdapter()
      if(!fallback) return {status:'SKIP',reason:'Fallback WebGPU adapter unavailable',skips}
      device=await fallback.requestDevice()
    }
    const direct=device.features.has('texture-formats-tier1') || device.features.has('texture-formats-tier2')
    if(!direct&&!skips.some(s=>s.path==='storage-r8'))skips.push({path:'storage-r8',reason:'Optional feature not granted on device'})
    const B=GPUBufferUsage,U=GPUTextureUsage,queue=device.queue
    device.pushErrorScope('validation')
    const shaderModule=device.createShaderModule({code:baseline})
    const render=await device.createRenderPipelineAsync({
      layout:'auto',vertex:{module:shaderModule},fragment:{module:shaderModule,targets:[{format:'r8unorm'}]}
    })
    const sampler=device.createSampler({minFilter:'linear',magFilter:'linear'})
    const active=[]
    for(const variant of variants) {
      if(variant.path==='storage-r8'&&!direct) continue
      try {
        const module=device.createShaderModule({code:variant.code})
        const report=await module.getCompilationInfo()
        const errors=report.messages.filter(m=>m.type==='error')
        if(errors.length) throw Error(errors.map(m=>m.lineNum+':'+m.linePos+' '+m.message).join('; '))
        const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module}})
        active.push({...variant,pipeline})
      } catch(e) { throw Error(variant.path+' '+variant.policy+' pipeline failed: '+e.message) }
    }
    const stats=Object.fromEntries(active.map(v=>[v.path+'/'+v.policy,{counts:[0,0,0,0],mismatches:[0,0,0,0],maxDelta:[0,0,0,0],tieMismatch:[0,0,0,0],examples:[]}]))
    const arithmetic={ 'half-up':[0,0,0,0], 'half-even':[0,0,0,0], ties:[0,0,0,0] }
    const rows=[]
    // Integer source values cover each possible 2x2 sum including every
    // half-tie, arranging four taps in different orders. Random and sparse
    // glint fields stress continuation of these ties through all four mips.
    function source(w,h,kind) {
      const out=new Uint8Array(w*h)
      let rng=0x89431d2a
      const random=()=>{rng^=rng<<13;rng^=rng>>>17;rng^=rng<<5;return rng>>>0}
      for(let y=0;y<h;y+=2)for(let x=0;x<w;x+=2){
        const i=(y/2)*(w/2)+x/2, s=i%1021
        let values
        if(kind==='ties'){
          let left=s
          values=Array.from({length:4},()=>{const v=Math.min(left,255);left-=v;return v})
          for(let j=3;j>0;j--){const k=random()%(j+1);[values[j],values[k]]=[values[k],values[j]]}
        } else if(kind==='random') values=Array.from({length:4},()=>random()&255)
        else values=Array.from({length:4},()=>random()%17===0?255:random()%9===0?128:random()&15)
        const at=y*w+x
        out[at]=values[0];out[at+1]=values[1];out[at+w]=values[2];out[at+w+1]=values[3]
      }
      return out
    }
    function average(sum,policy){const q=Math.floor(sum/4),r=sum%4;return q+Number(r>2||r===2&&(policy==='half-up'||q%2===1))}
    const view=(tex,mip)=>tex.createView({baseMipLevel:mip,mipLevelCount:1,baseArrayLayer:0,arrayLayerCount:1,dimension:'2d'})
    function assertDataRange(lo,hi,mip){
      if(hi===0||lo===255)throw Error('Production mip was unexpectedly flat at extreme: '+[lo,hi,mip])
    }
    function testShape(w,h,kind,skipFusion=false){
      const base=source(w,h,kind), sizes=[]
      let bytes=0
      for(let l=1;l<=4;l++){
        const width=w>>l,height=h>>l,pitch=Math.ceil(width/256)*256
        sizes.push({width,height,pitch,offset:bytes,l});bytes+=pitch*height
      }
      const entries=skipFusion?[]:active
      const names=['baseline','baseline-repeat',...entries.map(v=>v.path+'/'+v.policy)]
      const images=names.map(name=>device.createTexture({size:[w,h],format:'r8unorm',mipLevelCount:5,
        usage:U.COPY_DST|U.COPY_SRC|U.TEXTURE_BINDING|U.RENDER_ATTACHMENT|
          (name.startsWith('storage-r8')?U.STORAGE_BINDING:0)}))
      const read=device.createBuffer({size:bytes*images.length,usage:B.MAP_READ|B.COPY_DST})
      const packed=entries.some(v=>v.path==='packed')?device.createBuffer({size:bytes,usage:B.STORAGE|B.COPY_SRC}):null
      const cmd=device.createCommandEncoder()
      for(let i=0;i<images.length;i++){
        const image=images[i]
        queue.writeTexture({texture:image},base,{bytesPerRow:w},[w,h])
        if(i<2){
          for(const {l} of sizes){
            const pass=cmd.beginRenderPass({colorAttachments:[{view:view(image,l),loadOp:'clear',storeOp:'store'}]})
            pass.setPipeline(render);pass.setBindGroup(0,device.createBindGroup({
              layout:render.getBindGroupLayout(0),entries:[{binding:0,resource:view(image,l-1)},{binding:1,resource:sampler}]}))
            pass.draw(3);pass.end()
          }
        }else{
          const v=entries[i-2],isPacked=v.path==='packed'
          const resources=[view(image,0),sampler,...(isPacked?[{buffer:packed}]:sizes.map(({l})=>view(image,l)))]
          const pass=cmd.beginComputePass()
          pass.setPipeline(v.pipeline);pass.setBindGroup(0,device.createBindGroup({
            layout:v.pipeline.getBindGroupLayout(0),entries:resources.map((resource,binding)=>({binding,resource}))}))
          pass.dispatchWorkgroups(w/(isPacked?64:16),h/16);pass.end()
          if(isPacked) for(const {l,width,height,pitch,offset} of sizes)
            cmd.copyBufferToTexture({buffer:packed,offset,bytesPerRow:pitch},{texture:image,mipLevel:l},[width,height])
        }
        for(const {l,width,height,pitch,offset} of sizes)cmd.copyTextureToBuffer({texture:image,mipLevel:l},
          {buffer:read,offset:i*bytes+offset,bytesPerRow:pitch},[width,height])
      }
      queue.submit([cmd.finish()])
      return (async()=>{
        await read.mapAsync(GPUMapMode.READ)
        const data=new Uint8Array(read.getMappedRange())
        const counts={}, ranges=[]
        for(let i=0;i<names.length;i++)counts[names[i]]=[0,0,0,0]
        for(const {l,width,height,pitch,offset} of sizes){
          const level=l-1, prev=sizes[level-1]
          let lo=255,hi=0
          for(let y=0;y<height;y++)for(let x=0;x<width;x++){
            const at=offset+y*pitch+x, ref=data[at]
            lo=Math.min(lo,ref);hi=Math.max(hi,ref)
            if(data[bytes+at]!==ref) throw Error('Production downsample was not repeatable at '+[w,h,l,x,y])
            // Excluded shapes deliberately use production's odd-size UV
            // filtering; integer reduction claims do not apply there.
            if(skipFusion) continue
            const p=level?prev.offset+2*y*prev.pitch+2*x:2*y*w+2*x, src=level?data:base, stride=level?prev.pitch:w
            const sum=src[p]+src[p+1]+src[p+stride]+src[p+stride+1]
            if(sum%4===2)arithmetic.ties[level]++
            for(const policy of ['half-up','half-even'])
              if(average(sum,policy)!==ref)arithmetic[policy][level]++
            for(let i=2;i<names.length;i++){
              const name=names[i],actual=data[i*bytes+at],s=stats[name]
              s.counts[level]++
              if(actual===ref)continue
              counts[name][level]++;s.mismatches[level]++
              if(sum%4===2)s.tieMismatch[level]++
              s.maxDelta[level]=Math.max(s.maxDelta[level],Math.abs(actual-ref))
              if(s.examples.length<8)s.examples.push({w,h,kind,mip:l,x,y,sum,ref,actual})
            }
          }
          assertDataRange(lo,hi,l)
          ranges.push([lo,hi])
        }
        read.unmap();read.destroy();packed?.destroy();images.forEach(t=>t.destroy())
        rows.push({size:[w,h],kind,excluded:skipFusion,baselineRanges:ranges,mismatches:Object.fromEntries(Object.entries(counts).slice(2))})
      })()
    }
    for(const [w,h] of eligible)for(const kind of ['ties','random','glints'])await testShape(w,h,kind)
    for(const [w,h] of excluded)await testShape(w,h,'ties',true)
    const error=await device.popErrorScope()
    if(error) throw Error('WebGPU validation: '+error.message)
    const exact={}
    for(const path of ['storage-r8','packed']){
      const tested=Object.entries(stats).filter(([name])=>name.startsWith(path+'/'))
      exact[path]=tested.length?{status:tested.some(([,s])=>s.counts.every(c=>c>0)&&s.mismatches.every(m=>m===0))?'PASS':'FAIL',
        policies:tested.filter(([,s])=>s.counts.every(c=>c>0)&&s.mismatches.every(m=>m===0)).map(([name])=>name)}:{status:'SKIP'}
    }
    device.destroy()
    return {status:Object.values(exact).some(x=>x.status==='FAIL')?'FAIL':'PASS',adapter:{
      vendor:adapter.info?.vendor,architecture:adapter.info?.architecture,isFallbackAdapter:adapter.info?.isFallbackAdapter
    },direct,skips,exact,arithmetic,stats,rows}
  },{baseline,variants,eligible,excluded})
  console.log(JSON.stringify({gpu:result},null,2))
  if(result.status==='FAIL'&&!process.argv.includes('--report-only'))process.exitCode=1
}finally{
  await browser?.close()
  await new Promise(resolve=>server.close(resolve))
}
