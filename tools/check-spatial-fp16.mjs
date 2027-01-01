// Research-only: compare precisions in the shipped Neural spatial 12x4 kernel.
// No game code, model coefficients, history policy, bindings, or defaults change.
// node tools/check-spatial-fp16.mjs             (deterministic CPU model)
// CHROME=/usr/bin/chromium CHROME_SANDBOX=1 node tools/check-spatial-fp16.mjs --gpu
// GPU mode uses only a local synthetic compute dispatch on a fresh loopback
// page; it explicitly skips unsupported shader-f16 adapters. Neither mode
// measures frame time, device temperature, image fidelity in motion or power.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { translate } from 'naga-wasm'
import { spatialWeights } from '../gpu/spatial-weights.js'
import { spatialWGSL } from '../gpu/spatial.js'
import { launchGpu } from './browser.mjs'

assert.equal(typeof Math.f16round,'function','Use the pinned Node 24+ runtime')
const f=Math.fround,h=Math.f16round
const weights=spatialWeights.map(row=>row.map(x=>f(Number(x.toFixed(7)))))
const halfWeights=weights.map(row=>row.map(h))
const modes=['half-input-f32','half-serial','half-fma']
assert.equal(weights.length,13)
assert(weights.every(row=>row.length===4 && row.every(Number.isFinite)))
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x))
const add=(a,b)=>f(a+b),mul=(a,b)=>f(a*b),sub=(a,b)=>f(a-b)
const dot=(a,b)=>a.reduce((sum,x,i)=>add(sum,mul(x,b[i])),0)

function features({colors,frac,scale,ids}) {
  const [x,y]=frac.map(f),dx=[x,sub(1,x),x,sub(1,x)],dy=[y,y,sub(1,y),sub(1,y)]
  const base=dx.map((d,i)=>mul(sub(1,d),sub(1,dy[i])))
  const detail=clamp(mul(sub(f(scale),.5),4),0,1)
  const rgb=colors.map(row=>row.map(f)),lum=rgb.map(row=>dot(row,[.25,.5,.25]))
  const mean=dot(lum,[.25,.25,.25,.25])
  const inputs=lum.map((l,i)=>{
    const delta=sub(l,mean),diagonal=Math.abs(sub(l,lum[3-i]))
    const edge=add(mul(dx[i],Math.abs(sub(l,lum[i^1]))),mul(dy[i],Math.abs(sub(l,lum[i^2]))))
    return [1,detail,base[i],mean,delta,Math.abs(delta),diagonal,edge,...[5,6,8,4].map(tag=>Number(ids[i]===tag))]
  })
  return {inputs,base,rgb}
}
// A model of two permissible execution styles, not a guarantee of a GPU
// compiler's precision or contraction decisions. The final f32 exp2, positive
// prior, normalization and convex color mix are identical in every variant.
function infer({inputs,base,rgb},mode) {
  const useHalf=mode!=='float32',computeHalf=mode==='half-serial'||mode==='half-fma',fused=mode==='half-fma'
  const w=useHalf?halfWeights:weights
  const logits=inputs.map(row=>{
    const x=useHalf?row.map(h):row
    const round=computeHalf?h:f
    let out=0
    for(let j=0;j<4;j++){
      // First constant input is the bias just as in shipped spatialWGSL.
      let hidden=w[0][j]
      for(let i=1;i<12;i++)hidden=fused?h(hidden+x[i]*w[i][j]):round(hidden+round(x[i]*w[i][j]))
      const activation=Math.max(0,hidden),coefficient=w[12][j]
      out=fused?h(out+activation*coefficient):round(out+round(activation*coefficient))
    }
    return f(out)
  })
  const k=base.map((value,i)=>mul(add(value,f(.012)),f(2**clamp(logits[i],-3,3))))
  const sum=dot(k,[1,1,1,1])
  return [0,1,2].map(j=>f(dot(k,rgb.map(row=>row[j]))/sum))
}

// Keep the rotated/mirrored foam, clear-water, foliage and mixed-class
// footprints from check-spatial-kernel.mjs and add deterministic stress cases.
const water=[.07,.29,.38],crest=[1,.97,.93],leaf=[.12,.24,.05],sand=[.74,.59,.33]
const palettes=[
  {name:'foam-glint',colors:[crest,water,water,water],ids:[8,6,6,6]},
  {name:'foam-crossing',colors:[water,crest,crest,water],ids:[6,8,8,6]},
  {name:'leaf-sky',colors:[leaf,[.54,.73,.94],leaf,[.54,.73,.94]],ids:[5,1,5,1]},
  {name:'mixed-edge',colors:[water,leaf,sand,[.18,.63,.55]],ids:[8,4,5,6]},
  {name:'shore-edge',colors:[water,sand,[.95,.94,.89],[.24,.20,.14]],ids:[6,7,8,7]},
  {name:'dark-foliage',colors:[[.002,.003,.001],leaf,[.15,.4,.05],[.85,.77,.49]],ids:[5,5,5,1]},
  {name:'flat',colors:Array(4).fill(water),ids:[6,6,6,6]},
  {name:'black-white',colors:[[0,0,0],[1,1,1],[1,1,1],[0,0,0]],ids:[0,1,4,5]},
]
const cases=[]
function addSymmetric(colors,ids,[x,y],scale,name){
  for(const [order,frac] of [
    [[0,1,2,3],[x,y]],[[1,0,3,2],[1-x,y]],[[2,3,0,1],[x,1-y]],[[0,2,1,3],[y,x]],
  ])cases.push({name,colors:order.map(i=>colors[i]),ids:order.map(i=>ids[i]),frac,scale})
}
for(const scale of [.5,2/3,.75,.89]) {
  for(const palette of palettes){
    for(const frac of [[0,0],[.12,.37],[.49,.51],[.68,.81],[.125,.1875],[.875,.8125]]){
      addSymmetric(palette.colors,palette.ids,frac,scale,palette.name)
      for(const tag of [1,4,5,6,7,8])
        addSymmetric(palette.colors,Array(4).fill(tag),frac,scale,palette.name)
    }
  }
}
const knownCases=cases.length
let rng=0x5cf9e7a1
function random(){rng^=rng<<13;rng^=rng>>>17;rng^=rng<<5;return (rng>>>0)/4294967296}
for(let i=0;i<120000;i++){
  const palette=palettes[i%palettes.length],unstructured=i%5===0
  const color=unstructured?Array.from({length:4},()=>[random(),random(),random()]):palette.colors.map(c=>c.map(v=>clamp(v+(palette.name==='flat'?0:(random()-.5)*.12),0,1)))
  const ids=unstructured?Array.from({length:4},()=>[0,1,4,5,6,7,8][Math.floor(random()*7)]):palette.ids
  cases.push({name:unstructured?'random':palette.name,colors:color,ids,frac:[random(),random()],scale:.5+random()*.5})
}
const quantize=x=>Math.round(clamp(x,0,1)*255)
function stats(){return {channels:0,footprints:0,absSum:0,maxCodeError:0,aboveHalfCode:0,changedBytes:0,changedFootprints:0,maxRoundedDelta:0,maxBoundError:0}}
function observe(s,ref,actual,colors){
  let changed=false
  s.footprints++
  for(let j=0;j<3;j++){
    assert(Number.isFinite(ref[j])&&Number.isFinite(actual[j]),'Non-finite output')
    const error=Math.abs(actual[j]-ref[j])*255,delta=Math.abs(quantize(actual[j])-quantize(ref[j]))
    const taps=colors.map(c=>f(c[j]))
    s.channels++;s.absSum+=error;s.maxCodeError=Math.max(s.maxCodeError,error)
    s.aboveHalfCode+=Number(error>.5);s.changedBytes+=Number(delta>0);changed ||= delta>0
    s.maxRoundedDelta=Math.max(s.maxRoundedDelta,delta)
    s.maxBoundError=Math.max(s.maxBoundError,Math.min(...taps)-actual[j],actual[j]-Math.max(...taps))
  }
  s.changedFootprints+=Number(changed)
}
function summarize(s){
  const {absSum,...rest}=s
  return {...rest,meanCodeError:absSum/s.channels,changedByteFraction:s.changedBytes/s.channels,
    changedFootprintFraction:s.changedFootprints/s.footprints,aboveHalfFraction:s.aboveHalfCode/s.channels}
}
const cpu=Object.fromEntries(modes.map(mode=>[mode,{all:stats(),edge:stats(),flat:stats(),random:stats()}]))
for(const c of cases){
  const input=features(c),ref=infer(input,'float32')
  for(const mode of modes){
    const actual=infer(input,mode),s=cpu[mode]
    observe(s.all,ref,actual,c.colors)
    observe(s[c.name==='flat'?'flat':c.name==='random'?'random':'edge'],ref,actual,c.colors)
  }
}
for(const s of Object.values(cpu)) {
  for(const row of Object.values(s)){
    assert(row.maxBoundError<2e-6,'Output escaped convex color bounds')
    assert(row.aboveHalfCode===0,'Half-code numerical quality guard failed')
    assert(row.maxRoundedDelta<=1,'More than one rounded output code changed')
  }
  assert(s.flat.maxCodeError<.001,'Flat color changed')
}
console.log(JSON.stringify({cpu:{knownCases,totalFootprints:cases.length,
  errorUnits:'8-bit RGB code steps (normalized error × 255), not percent or scene error',
  variants:Object.fromEntries(modes.map(mode=>[mode,Object.fromEntries(Object.entries(cpu[mode]).map(([k,s])=>[k,summarize(s)]))])),
  limitation:'Sequential f32 feature model; half serial and half fused multiply-add model two execution styles, not a mathematical bound for all GPU implementations. No frame history, real images, physical performance, or training.'}},null,2))

// Replace only the actual logits expression; retain the exact production
// features, clamp, exp2, positive prior and normalization. Four taps remain
// vector lanes, allowing implementations to pack half operations natively.
const names=['1.','detail','base','mean','delta','abs(delta)','diagonal','edge','leaf','water','foam','reactive']
const expectedLogits='let logits='+weights[0].map((_,j)=>'max(vec4f(0.),'+names.map((x,i)=>x+'*'+spatialWeights[i][j].toFixed(7)).join('+')+')*'+spatialWeights[12][j].toFixed(7)).join('+')+';'
assert.equal(spatialWGSL.match(/let logits=[\s\S]*?;/)?.[0].replace(/\s+/g,' ' ).replace(/ /g,''),expectedLogits.replace(/ /g,''),'Recheck the shipped logits inputs and weight order')
function candidateWGSL(mode){
  const halfMath=mode!=='half-input-f32',fused=mode==='half-fma'
  const inputs=names.map((name,i)=>i===0?'vec4h(1.0h)':i===1||i===3?`vec4h(f16(${name}))`:`vec4h(${name})`)
  const input=i=>halfMath?`h${i}`:`vec4f(h${i})`
  const weight=(i,j)=>halfMath?`f16(${spatialWeights[i][j].toFixed(7)})`:`f32(f16(${spatialWeights[i][j].toFixed(7)}))`
  const vector=halfMath?'vec4h':'vec4f',zero=halfMath?'0.0h':'0.'
  const operations=[]
  let output=fused?`${vector}(${zero})`:''
  for(let j=0;j<4;j++){
    let body=`${input(0)}*${weight(0,j)}`
    for(let i=1;i<12;i++)body=fused?`fma(${input(i)},${vector}(${weight(i,j)}),${body})`:`${body}+${input(i)}*${weight(i,j)}`
    operations.push(`let hidden${j}=max(${vector}(${zero}),${body});`)
    output=fused?`fma(hidden${j},${vector}(${weight(12,j)}),${output})`:
      `${output?output+'+':''}hidden${j}*${weight(12,j)}`
  }
  const replacement=inputs.map((value,i)=>`let h${i}=${value};`).join('\n  ')+'\n  '+operations.join('\n  ')+`\n  let logits=${halfMath?'vec4f('+output+')':output};`
  const original=spatialWGSL.match(/let logits=[\s\S]*?;/)
  assert(original,'Recheck the shipped logits expression')
  // Keep the pre/post code literally identical; no precision changes to
  // output normalization, class extraction, dimensions, or history.
  return 'enable f16;\n'+spatialWGSL.replace(original[0],replacement)
}
const shaders=[{name:'float32',code:spatialWGSL},...modes.map(name=>({name,code:candidateWGSL(name)}))]
const compute=`
@group(0) @binding(0) var<storage,read> inputs:array<vec4f>;
@group(0) @binding(1) var<storage,read_write> results:array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid:vec3u){
  if(gid.x>=arrayLength(&results)){return;}
  let k=5u*gid.x;
  let a=inputs[k]; let b=inputs[k+1u]; let c=inputs[k+2u]; let d=inputs[k+3u];
  let p=inputs[k+4u];
  let ids=vec4u(vec4f(a.w,b.w,c.w,d.w));
  results[gid.x]=vec4f(neuralSpatial(a.rgb,b.rgb,c.rgb,d.rgb,p.xy,p.z,ids),1.);
}`
for(const shader of shaders) {
  shader.code+=compute
  const translated=translate({from:'wgsl',source:shader.code,to:'spirv'})
  assert.equal(translated[0],0x07230203,shader.name)
}
console.log(JSON.stringify({staticWGSL:{validated:shaders.map(s=>s.name),source:'Production neuralSpatial with only logits expression replaced in trial'}}))
if(!process.argv.includes('--gpu'))process.exit(0)

// All original known cases plus evenly sampled additional independent
// stress cases; no image data, depth fields, temporal replay or UI.
const count=Number(process.env.FP16_GPU_CASES||8192)
assert(Number.isInteger(count)&&count>=knownCases&&count<=cases.length,'Invalid FP16_GPU_CASES')
const selected=cases.slice(0,knownCases)
for(let i=0;i<count-knownCases;i++)selected.push(cases[knownCases+Math.floor(i*(cases.length-knownCases)/(count-knownCases))])
const rows=selected.flatMap(({colors,ids,frac,scale})=>[...colors.flatMap((c,i)=>[...c,ids[i]]),...frac,scale,0])
const server=createServer((_,reply)=>reply.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>Spatial precision proof</title>'))
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
let browser
try{
  browser=await launchGpu()
  const page=await browser.newPage()
  await page.goto('http://127.0.0.1:'+server.address().port+'/')
  const result=await page.evaluate(async ({shaders,rows})=>{
    const adapter=await navigator.gpu?.requestAdapter()
    if(!adapter)return {status:'SKIP',reason:'No WebGPU adapter'}
    if(!adapter.features.has('shader-f16'))return {status:'SKIP',reason:'Adapter does not expose shader-f16'}
    let device
    try{device=await adapter.requestDevice({requiredFeatures:['shader-f16']})}
    catch(e){return {status:'SKIP',reason:'Optional shader-f16 device request failed: '+e.message}}
    if(!device.features.has('shader-f16')){device.destroy();return {status:'SKIP',reason:'shader-f16 not granted'}}
    device.pushErrorScope('validation')
    const count=rows.length/20,bytes=count*16,B=GPUBufferUsage
    const input=device.createBuffer({size:rows.length*4,usage:B.STORAGE|B.COPY_DST})
    const output=device.createBuffer({size:bytes,usage:B.STORAGE|B.COPY_SRC})
    const read=device.createBuffer({size:bytes*shaders.length,usage:B.MAP_READ|B.COPY_DST})
    device.queue.writeBuffer(input,0,new Float32Array(rows))
    const cmd=device.createCommandEncoder()
    for(let i=0;i<shaders.length;i++){
      const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module:device.createShaderModule({code:shaders[i].code})}})
      const pass=cmd.beginComputePass()
      pass.setPipeline(pipeline);pass.setBindGroup(0,device.createBindGroup({
        layout:pipeline.getBindGroupLayout(0),entries:[input,output].map((buffer,binding)=>({binding,resource:{buffer}}))}))
      pass.dispatchWorkgroups(Math.ceil(count/64));pass.end()
      cmd.copyBufferToBuffer(output,0,read,i*bytes,bytes)
    }
    device.queue.submit([cmd.finish()])
    const error=await device.popErrorScope()
    if(error)throw Error(error.message)
    await read.mapAsync(GPUMapMode.READ)
    const outputRows=Array.from(new Float32Array(read.getMappedRange()))
    read.unmap();device.destroy()
    return {status:'ran',outputRows,adapter:{vendor:adapter.info?.vendor,architecture:adapter.info?.architecture,isFallbackAdapter:adapter.info?.isFallbackAdapter}}
  },{shaders,rows})
  if(result.status==='SKIP')console.log(JSON.stringify({gpu:result}))
  else{
    assert.equal(result.outputRows.length,count*4*shaders.length)
    const reports={}
    for(let i=1;i<shaders.length;i++){
      const s=stats()
      for(let j=0;j<count;j++){
        const a=4*j,b=4*(i*count+j),ref=result.outputRows.slice(a,a+3),actual=result.outputRows.slice(b,b+3)
        assert.equal(result.outputRows[a+3],1,'Missing reference output')
        assert.equal(result.outputRows[b+3],1,'Missing candidate output')
        observe(s,ref,actual,selected[j].colors)
      }
      const pass=s.maxBoundError<2e-6&&s.aboveHalfCode===0&&s.maxRoundedDelta<=1
      reports[shaders[i].name]={status:pass?'PASS':'FAIL',...summarize(s)}
      if(!pass)process.exitCode=1
    }
    console.log(JSON.stringify({gpu:{adapter:result.adapter,footprints:count,reports,
      limitation:'Synthetic spatial-only numerical comparison, not temporal output or device timing.'}},null,2))
  }
}finally{
  await browser?.close()
  await new Promise(resolve=>server.close(resolve))
}
