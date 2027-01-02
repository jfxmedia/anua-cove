// Numerical-only WebGPU regression: exercise the real exposure pass materials,
// target sizing and texture bindings with encoded radiance (no preview or game).
import assert from 'node:assert/strict'
import { Camera, Vector4 } from 'three'
import { exposure } from '../src/exposure.js'
import { compile } from './gpu-shaders.mjs'
import { launchGpu } from './browser.mjs'

const programs = []
const cache = new Map()
function program(material) {
  const { vertexShader: vert, fragmentShader: frag, defines } = material
  const key = JSON.stringify({vert, frag, defines})
  if (!cache.has(key)) {
    cache.set(key, programs.length)
    programs.push(compile({vert, frag, defines}))
  }
  return cache.get(key)
}
const climates = {
  dry: {rain:[0,0,0,0], forest:[.15,.08,.5,.2], darkness:0},
  storm: {rain:[.85,.85,.9,.9],forest:[.9,.7,.2,.95],darkness:0},
  mist: {rain:[0,.25,.4,0],forest:[.6,.85,.2,.4],darkness:0},
  after: {rain:[0,.85,.9,0],forest:[.5,.28,.5,.3],darkness:0},
  night: {rain:[0,.85,.9,0],forest:[.7,.7,.2,.6],darkness:1},
}
function capture(w,h,ow,oh,kind,phase=0,weather='dry') {
  const climate=climates[weather]
  const meter=exposure(false,{value:climate.darkness},null,false,{
    rainState:{value:new Vector4(...climate.rain)},forestWeather:{value:new Vector4(...climate.forest)},
  })
  meter.resize(w,h,ow,oh)
  // This supplies a fresh meter, so the comparison isolates optics from history.
  const textures=[{w,h,source:true}]
  const ids=new Map([[meter.composite.texture,0]])
  function id(texture) {
    if(!ids.has(texture)){
      const i=ids.size
      textures[i]={w:texture.image.width,h:texture.image.height}
      ids.set(texture,i)
    }
    return ids.get(texture)
  }
  const passes=[]
  try {
    meter.render({
      setRenderTarget(target){this.target=target},
      render(scene){
        const m=scene.children[0].material
        const output=this.target?id(this.target.texture):null
        const index=program(m),p=programs[index]
        const values={}
        for (const u of p.uniforms){
          const v=m.uniforms[u.name]?.value
          assert.notEqual(v,undefined,'Unexpected uniform '+u.name)
          values[u.name]=v?.toArray?.()??[+v]
        }
        const samplers=Object.fromEntries(p.textures.map(t=>[t.name,id(m.uniforms[t.name].value)]))
        passes.push({index,output,values,samplers})
      },
    },1,new Camera())
    assert.equal(passes.length,6,'No additional exposure or bloom passes')
    assert.equal(passes[5].output,null)
  } finally { meter.dispose() }
  return {w,h,ow,oh,kind,phase,weather,passes,textures}
}

const phone=process.env.PHONE_BLOOM==='1'
const cases=[]
if(phone){
  for(const [w,h] of [[1079,1953],[809,1465],[723,1309],[540,977]])cases.push(capture(w,h,1079,1953,'patch'))
}else{
for(const [w,h] of [[90,160],[68,120],[45,80],[47,83]]){
  for(const kind of ['dark','knee','bright','patch'])cases.push(capture(w,h,90,160,kind))
  for(let phase=-2;phase<=2;phase++)cases.push(capture(w,h,90,160,'point',phase))
}
for(const [w,h] of [[360,640],[270,480],[241,429],[180,320]])cases.push(capture(w,h,360,640,'patch'))
for(const weather of ['storm','mist','after','night'])for(const kind of ['dark','bright','patch'])cases.push(capture(68,120,90,160,kind,0,weather))
}
const browser=await launchGpu()
try {
  const page=await browser.newPage()
  const origin='http://127.0.0.1:31991'
  await page.route(origin+'/**',route=>route.fulfill({body:'<!doctype html><title>Bloom numerical checks</title>',contentType:'text/html'}))
  await page.goto(origin)
  const result=await page.evaluate(async ({programs,cases,phone})=>{
    const store = v => Math.round(255 * Math.sqrt(Math.min(64, Math.max(0,v))/(1+Math.min(64, Math.max(0,v)))))
    function image(w,h,kind,phase=0) {
      const data = new Uint8Array(w*h*4)
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        let c = .15
        if(kind==='bright')c=4
        if(kind==='dark')c=.12
        if(kind==='knee')c=1.2
        if(kind==='point') {
          if(x===Math.floor(w/2)+phase && y===Math.floor(h*.31))c=13
        }
        if(kind==='patch') {
          // Fixed angular area, integrating a smooth bright reflected opening.
          const dx=(x+.5)/w-.5,dy=(y+.5)/h-.5
          c+=8*Math.exp(-((dx*1.78)**2+dy**2)/.0008)
        }
        const k=store(c);data.set([k,k,k,255],4*(y*w+x))
      }
      return data
    }

    const device=await (await navigator.gpu.requestAdapter()).requestDevice()
    device.pushErrorScope('validation')
    const B=GPUBufferUsage,U=GPUTextureUsage
    const sampler=device.createSampler({minFilter:'linear',magFilter:'linear'}),nearest=device.createSampler({minFilter:'nearest',magFilter:'nearest'})
    const vertex={
      position:new Float32Array([-1,-1,0,1,-1,0,-1,1,0,-1,1,0,1,-1,0,1,1,0]),
      uv:new Float32Array([0,0,1,0,0,1,0,1,1,0,1,1]),
    }
    const buffers=Object.fromEntries(Object.entries(vertex).map(([k,a])=>{
      const b=device.createBuffer({size:a.byteLength,usage:B.VERTEX|B.COPY_DST})
      device.queue.writeBuffer(b,0,a);return [k,b]
    }))
    async function prepare(p){
      const pipeline=await device.createRenderPipelineAsync({
        layout:'auto',
        vertex:{module:device.createShaderModule({code:p.vertex}),buffers:p.attributes.map((n,i)=>({
          arrayStride:n==='position'?12:8,
          attributes:[{shaderLocation:i,offset:0,format:n==='position'?'float32x3':'float32x2'}],
        }))},
        fragment:{module:device.createShaderModule({code:p.fragment}),targets:[{format:'rgba8unorm'}]},
        primitive:{topology:'triangle-list'},
      })
      return {p,pipeline}
    }
    const compiled=await Promise.all(programs.map(prepare))
    function texture(w,h){
      return device.createTexture({size:[w,h],format:'rgba8unorm',usage:U.TEXTURE_BINDING|U.COPY_DST|U.COPY_SRC|U.RENDER_ATTACHMENT})
    }
    function target(w,h){
      const stride=Math.ceil(w*4/256)*256
      return {tex:texture(w,h),w,h,stride,read:device.createBuffer({size:stride*h,usage:B.COPY_DST|B.MAP_READ})}
    }
    async function stats(obj,decode){
      await obj.read.mapAsync(GPUMapMode.READ)
      const bytes=new Uint8Array(obj.read.getMappedRange())
      let sum=0,moment=0,centerY=0,max=0,min=Infinity
      for(let y=0;y<obj.h;y++)for(let x=0;x<obj.w;x++){
        const v=bytes[y*obj.stride+4*x]/255
        const c=decode?v*v/Math.max(.015625,1-v*v):v
        const dx=((x+.5)/obj.w-.5)*1.78,dy=(y+.5)/obj.h-.5
        sum+=c;moment+=c*(dx*dx+dy*dy);centerY+=c*(y+.5)/obj.h;max=Math.max(max,c);min=Math.min(min,c)
      }
      obj.read.unmap()
      return {mean:sum/(obj.w*obj.h),radius:sum>0?Math.sqrt(moment/sum):0,centerY:sum>0?centerY/sum:0,max,min,w:obj.w,h:obj.h}
    }
    const rows=[]
    for(const c of cases){
      const objects=c.textures.map(({w,h})=>target(w,h)),screen=target(c.ow,c.oh)
      device.queue.writeTexture({texture:objects[0].tex},image(c.w,c.h,c.kind,c.phase),{bytesPerRow:c.w*4},[c.w,c.h])
      const uniforms=[]
      const enc=device.createCommandEncoder()
      const capture=[]
      for(const [i,s] of c.passes.entries()){
        if(phone && s.output===null)continue
        const {p,pipeline}=compiled[s.index]
        const obj=s.output===null?screen:objects[s.output]
        const f=new Float32Array(p.slots*4)
        f.set([obj.w,obj.h,s.output===null?-1:1,0])
        for(const u of p.uniforms)f.set(s.values[u.name],u.slot*4)
        const uniform=device.createBuffer({size:p.slots*16,usage:B.UNIFORM|B.COPY_DST})
        uniforms.push(uniform)
        device.queue.writeBuffer(uniform,0,f)
        const entries=[{binding:0,resource:{buffer:uniform}}]
        for(const t of p.textures){
          entries.push({binding:t.binding,resource:objects[s.samplers[t.name]].tex.createView()})
          if(t.samplerVisibility)entries.push({binding:t.binding+1,resource:t.name==='exposureMap'||t.name==='previous'?nearest:sampler})
        }
        const bind=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries})
        const pass=enc.beginRenderPass({colorAttachments:[{view:obj.tex.createView(),loadOp:'clear',storeOp:'store'}]})
        pass.setPipeline(pipeline);pass.setBindGroup(0,bind)
        for(const [loc,name] of p.attributes.entries())pass.setVertexBuffer(loc,buffers[name])
        pass.draw(6);pass.end()
        if(i!==0){enc.copyTextureToBuffer({texture:obj.tex},{buffer:obj.read,bytesPerRow:obj.stride},[obj.w,obj.h]);capture.push(obj)}
      }
      device.queue.submit([enc.finish()])
      const outputs=[]
      for(const obj of capture)outputs.push(await stats(obj,obj!==screen))
      rows.push({kind:c.kind,phase:c.phase,w:c.w,h:c.h,weather:c.weather,outputs})
      for(const obj of [...objects,screen]){obj.tex.destroy();obj.read.destroy()}
      for(const uniform of uniforms)uniform.destroy()
    }
    const error=(await device.popErrorScope())?.message
    device.destroy()
    return {error,rows}
  },{programs,cases,phone})
  assert.equal(result.error,undefined)
  assert.equal(result.rows.length,cases.length)
  for(const row of result.rows){
    if(row.kind==='dark')for(const o of row.outputs.slice(0,4))assert.equal(o.max,0)
    if(row.kind==='bright')for(const o of row.outputs.slice(0,4))assert(o.min>3 && o.max<5)
    if(row.kind==='knee')for(const o of row.outputs.slice(0,4))assert(o.mean>0 && o.mean<.2)
    if(row.kind==='patch')assert(row.outputs[0].max>.1)
    if(row.kind==='point'){
      const first=row.outputs[0]
      // One encoded 13-unit impulse. Quantization of the new subpixel
      // contributions may add a few percent; no phase may erase it.
      assert(Math.abs(first.mean*row.w*row.h-13)<.4)
      const y=(Math.floor(row.h*.31)+.5)/row.h
      assert(Math.abs(first.centerY-y)<.035,'Halo must remain on the source side of the offscreen image')
      assert(Math.abs(row.outputs[1].centerY-y)<.06,'Second level must preserve the same orientation')
    }
    let w=row.w,h=row.h
    for(const o of row.outputs.slice(0,4)){
      w=Math.ceil(w/2);h=Math.ceil(h/2)
      assert.deepEqual([o.w,o.h],[w,h],'Bloom must keep the same four downsampled targets')
    }
  }
  // The same input radiance must yield the same halo buffers at a fixed
  // scale. Different current weather only affects the final contribution.
  const lookup=(kind,weather)=>result.rows.find(r=>r.w===68&&r.h===120&&r.kind===kind&&r.weather===weather)
  if(!phone)for(const weather of ['storm','mist','after']){
    assert.deepEqual(lookup('dark',weather).outputs,lookup('dark','dry').outputs)
    for(const kind of ['bright','patch']){
      const now=lookup(kind,weather).outputs,dry=lookup(kind,'dry').outputs
      assert.deepEqual(now.slice(0,4),dry.slice(0,4))
      assert(now[4].mean>dry[4].mean,'Bright reflection must scatter more under '+weather)
      assert(now[4].mean-dry[4].mean<.01,'Weather gain must remain restrained')
    }
  }
  console.log('Checked',result.rows.length,'encoded-radiance WebGPU exposure cases; all retained four halo targets')
  const scale=result.rows.filter(r=>r.kind==='patch'&&r.h>=320).map(r=>({
    internal:[r.w,r.h],tightRadius:r.outputs[1].radius,wideRadius:r.outputs[3].radius,
  }))
  console.log('Relative halo second moments at '+(phone?'1079×1953':'360×640')+' output:',JSON.stringify(scale))
}finally{await browser.close()}
