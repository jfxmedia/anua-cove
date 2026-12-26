import test from 'node:test'
import assert from 'node:assert/strict'
import { compareRuns, deviceBudget, passes } from '../tools/island-gate.mjs'
const scenes=['foam-lip','summit']
function run(i,variant) {
  const config={protocol:'fixed-water-island/1',source:'software-webgpu-workload',driver:'test',devicePath:{sea:'separate'},browser:'test',touch:true,renderer:true,output:[64,64],warmViewport:[64,64],dpr:1,effects:'balanced',reflections:'adaptive',layers:{surface:true},scenes,framesPerScene:6,entryHash:'0'.repeat(63)+variant,scale:75,internal:'48×48',effectTargets:{},samples:4,spatial:false,seaProfile:null,runId:'uuid'+i,startTime:i*100+1,endTime:i*100+2}
  const results=scenes.flatMap((name,j)=>Array.from({length:6},(_,frame)=>({name,frame,output:config.output,internal:config.internal,effectTargets:{},input:{frameIndex:j*6+frame,x:1,z:1,yaw:0,pitch:0,t:2+frame/30,hour:12},draws:30,triangles:15000,renderPasses:8,submits:4,passWork:Object.fromEntries(passes.map(p=>[p,[1,p==='sea'&&variant===1&&j===0?800:1000]])),gpu:{exposure:1,sea:8}})))
  return {config,results}
}
const runs=()=>[run(0,0),run(1,1),run(2,1),run(3,0)]
const opts={axis:'build',metric:'sea.triangles',goals:['foam-lip'],min:10,limit:2}
test('checks named scenes in both orders; first cut stays separate',()=>{
  const s=runs(),result=compareRuns(s,opts)
  assert(result.pass);assert.equal(result.rows.length,4);assert.equal(result.rows[0].after,800)
  s[2].results[6].triangles+=3000
  assert(compareRuns(s,opts).failures.some(s=>s.includes('summit cut: triangles')))
})
test('incomplete, reused, reordered or mismatched experiments cannot pass',()=>{
  for(const mutation of [x=>x[2].results.pop(),x=>x[2].config.runId=x[1].config.runId,x=>x[2].config.startTime=0,x=>x[1].results[1].input.yaw=1,x=>x[1].config.samples=1,x=>x[1].config.seaProfile='gradient',x=>x[1].results[1].effectTargets.lighting=1]){
    const s=runs();mutation(s);assert.throws(()=>compareRuns(s,opts))
  }
})
test('allows only the declared control; no cost reduction from an omitted timestamp',()=>{
  const s=runs();s.forEach((r,i)=>{r.config.entryHash=s[0].config.entryHash;r.config.seaProfile=i===1||i===2?'gradient':'full'})
  assert(compareRuns(s,{...opts,axis:'seaProfile'}).pass)
  s[1].results[1].gpu.sea=undefined
  assert.throws(()=>compareRuns(s,{...opts,axis:'seaProfile',metric:'sea.gpu'}),/timestamp/)
})
function device(mode) {
  const labels=mode==='island'?['Beach','Brush','Jungle sprint','Fast turns','Dive','Climb','Summit','Sunset','Big wave']:['Cove first','Clear shallows','Foam lip','Rock runoff','East pools','Dive','Cove last']
  const config={version:'test',route:'/gpu/',driver:'qualcomm adreno-test',browser:'test',renderPath:{sea:'separate'},resolution:'test',outputResolution:'test',samples:4,waterLayers:{},effectScale:'balanced',effectSizes:{},reflections:'adaptive',view:'First person',shoreImplementation:'WebAssembly'}
  return {...config,frameIntervalsMs: Array(labels.length*300).fill(26),island:{mode,laps:1,segments:labels.map((name,i)=>({name,offset:i*300,stats:{frames:300,mean:26,p95:26,sampledGpuMs:{samples:25,mean:22},gpuPerFrameMs:{sea:10}}}))}}
}
test('water-only or software evidence cannot pass physical island acceptance',()=>{
  const a=device('water-detail'),b=device('island')
  assert(deviceBudget(a,b,30).pass);assert(!deviceBudget(a,b,60).pass)
  b.frameIntervalsMs.fill(100,6*300,7*300);Object.assign(b.island.segments[6].stats,{p95:100,mean:100});assert(!deviceBudget(a,b,30).pass)
  b.frameIntervalsMs[6*300]=10;assert.throws(()=>deviceBudget(a,b,30),/raw frame/)
  assert.throws(()=>deviceBudget(a,a,30));b.driver=a.driver='swiftshader';assert.throws(()=>deviceBudget(a,b,30))
})
test('requires the declared effective feature on actual frames; no query-only pass',()=>{
  const s=runs();s.forEach((r,i)=>{
    r.config.entryHash=s[0].config.entryHash;r.config.feature='terrainBlocks';r.config.featureEnabled=i===1||i===2
    r.results.forEach(row=>row.effective={active:r.config.featureEnabled})
  })
  assert(compareRuns(s,{...opts,axis:'terrainBlocks'}).pass)
  s[1].results[0].effective.active=false;assert.throws(()=>compareRuns(s,{...opts,axis:'terrainBlocks'}),/readback/)
})
test('future inlet only counts when both physical basin forecasts actually served work',()=>{
  const s=runs();s.forEach((r,i)=>{
    r.config.entryHash=s[0].config.entryHash;r.config.feature='inletForecast';r.config.featureEnabled=i===1||i===2
    r.results.forEach((row,j)=>row.effective={active:r.config.featureEnabled,poolHits:j,sandHits:j,replies:j,circuitOpen:false})
  })
  assert(compareRuns(s,{...opts,axis:'inletForecast'}).pass)
  s[1].results.forEach(r=>r.effective.poolHits=0);assert.throws(()=>compareRuns(s,{...opts,axis:'inletForecast'}),/reuse/)
})
test('single sample is encoded as zero MSAA samples in the renderer',()=>{
  const s=runs();s.forEach((r,i)=>{
    r.config.entryHash=s[0].config.entryHash;r.config.feature='motionInputs';r.config.featureEnabled=i===1||i===2;r.config.samples=0
    r.results.forEach(row=>row.effective={active:r.config.featureEnabled,temporal:false})
  })
  assert(compareRuns(s,{...opts,axis:'motionInputs'}).pass)
  s[2].results[0].effective.temporal=true;assert.throws(()=>compareRuns(s,{...opts,axis:'motionInputs'}),/motion-input-only/)
})
test('paired builds need observed runoff mirror draws and effective candidate policy',()=>{
  const s=runs()
  for(const [i,r] of s.entries()) {
    r.config.scenes=['foam-lip','rock-runoff'];r.config.mirrorPolicy=i===1||i===2?'shadow-swept-v1':null
    r.results.forEach(row=>{if(row.name==='summit'){row.name='rock-runoff';row.mirror=true}})
  }
  assert(compareRuns(s,{...opts,axis:'mirrorPolicy'}).pass)
  s[1].results.forEach(r=>r.mirror=false);assert.throws(()=>compareRuns(s,{...opts,axis:'mirrorPolicy'}),/mirror submission/)
})
