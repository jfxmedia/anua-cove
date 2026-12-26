// Local analysis only: no fetching, uploads or write access. Structural
// comparisons are not frame-rate predictions for a physical GPU.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export const passes = ['ripples','shadows','caustics','mirror','scenery','lighting','sea','exposure']
const common = ['protocol','source','driver','devicePath','browser','touch','renderer','output','warmViewport','dpr','effects','reflections','layers','feature','scenes','framesPerScene']
const axes = { mirrorPolicy:['entryHash','mirrorPolicy'], build:['entryHash'], control:[], seaProfile:['seaProfile'], samples:['samples'], scale:['scale','internal','effectTargets'], spatial:['spatial'], terrainBlocks:['featureEnabled'], inletForecast:['featureEnabled'], motionInputs:['featureEnabled'] }
const bounds = ['entryHash','seaProfile','samples','scale','internal','effectTargets','spatial','featureEnabled','mirrorPolicy']
const warm = (run, scene) => run.results.filter(r => r.name === scene && r.frame !== 0)
const cuts = (run, scene) => run.results.filter(r => r.name === scene && r.frame === 0)
const mean = values => values.reduce((a,b) => a+b,0)/values.length
const key = r => [r.name,r.frame,r.input]
const knownTotals = ['draws','triangles','renderPasses','submits','textureBytes','vertexBytes','otherBufferBytes','dispatches']
function average(rows, metric) {
  const [pass, field] = metric.split('.')
  if (!field) {
    if (['shoreMs','submittedMs'].includes(metric)) {
      assert(rows.length>=4 && rows.every(r=>Number.isFinite(r[metric]) && r[metric]>=0), 'Insufficient software CPU samples: '+metric)
      return mean(rows.map(r=>r[metric]))
    }
    assert(knownTotals.includes(metric), 'Unknown work counter: '+metric)
    return mean(rows.map(r => {
      if (['draws','triangles','renderPasses','submits'].includes(metric)) assert(Number.isFinite(r[metric]), 'Missing '+metric)
      return r[metric] ?? 0
    }))
  }
  assert(passes.includes(pass) && ['draws','triangles','gpu'].includes(field),'Unknown pass metric: '+metric)
  if (field === 'gpu') {
    const valid = rows.filter(r => Number.isFinite(r.gpu?.exposure))
    // Conditional pass means inflate infrequent passes. Missing timestamp from
    // an actually executed pass is unknown, never a bargain priced at zero.
    assert(valid.length >= 4 && valid.length >= rows.length * .6, 'Insufficient software GPU samples: '+pass)
    return mean(valid.map(r => {
      if (!Number.isFinite(r.gpu[pass])) {
        assert(pass === 'mirror' && r.mirror === false || pass === 'caustics' && r.caustic === false, 'Missing active timestamp: '+pass)
        return 0
      }
      return r.gpu[pass]
    }))
  }
  return mean(rows.map(r => {
    assert(r.passWork && Object.hasOwn(r.passWork,'sea'), 'Missing pass submission counters')
    if (!r.passWork[pass]) {
      assert(pass === 'mirror' && r.mirror === false, 'Missing active pass: '+pass)
      return 0
    }
    const value = r.passWork[pass][field === 'draws' ? 0 : 1]
    assert(Number.isFinite(value) && value >= 0,'Invalid '+metric)
    return value
  }))
}
function validateRun(run) {
  const {config:c,results} = run
  assert.equal(c.protocol,'fixed-water-island/1')
  assert.equal(c.source,'software-webgpu-workload')
  assert(/^[a-f0-9]{64}$/.test(c.entryHash), 'Missing compiled build identity')
  assert(c.framesPerScene >= 2 && c.scenes.length > 0, 'Empty repeat')
  assert.equal(new Set(c.scenes).size,c.scenes.length)
  assert.equal(results.length,c.scenes.length*c.framesPerScene, 'Incomplete run')
  for (let i=0; i<results.length; i++) {
    const r=results[i]
    assert.equal(r.name,c.scenes[Math.floor(i/c.framesPerScene)])
    assert.equal(r.frame,i%c.framesPerScene)
    assert.equal(r.input?.frameIndex,i)
    for (const k of ['x','z','yaw','pitch','t','hour']) assert(Number.isFinite(r.input[k]), 'Missing replay input: '+k)
    assert.deepEqual(r.output,c.output)
    assert.equal(r.internal,c.internal)
    if (c.feature) {
      assert.equal(r.effective?.active,c.featureEnabled,'Feature readback missing or inactive')
      if (c.feature==='motionInputs') assert((c.samples||1)===1 && r.effective.temporal===false,'Not a motion-input-only trial')
    }
    if (['single-film','clear-gate'].includes(c.seaProfile)) assert.equal(r.effective?.active,true,'Film experiment material inactive')
  }
  if(c.feature==='inletForecast' && c.featureEnabled) {
    const coast=results.filter(r=>['foam-lip','clear-shallows','rock-runoff','east-pools','cove-first'].includes(r.name))
    const first=coast[0]?.effective,last=coast.at(-1)?.effective
    assert(first && last && results.every(r=>!r.effective.circuitOpen) &&
      last.poolHits>first.poolHits && last.sandHits>first.sandHits && last.replies>first.replies,
      'No effective beach worker reuse across measurement, or circuit opened')
  }
}
function match(a,b,axis) {
  const allowed=axes[axis]
  assert(allowed, 'Unknown or missing change axis: '+axis)
  for (const k of [...common,...bounds]) if (!allowed.includes(k))
    assert.deepEqual(a.config[k], b.config[k], 'Unmatched '+k)
  if (allowed.includes('featureEnabled')) assert.equal(a.config.feature, axis,'Wrong runtime feature')
  if (axis==='mirrorPolicy') {
    assert(a.config.mirrorPolicy===null && b.config.mirrorPolicy==='shadow-swept-v1', 'Unverified archive/candidate mirror policy')
    for (const r of [a,b]) assert(r.results.some(f=>f.name==='rock-runoff' && f.mirror && f.passWork?.mirror?.[0]>0),'No actual Rock runoff mirror submission')
  }
  if (axis !== 'control') assert.notDeepEqual(a.config[allowed[0]],b.config[allowed[0]], 'Declared change did not change: '+axis)
  assert.deepEqual(a.results.map(key),b.results.map(key),'Camera, time, order or path changed')
  if (axis !== 'scale') for (let i=0;i<a.results.length;i++)
    assert.deepEqual(a.results[i].effectTargets,b.results[i].effectTargets,'Active render targets changed')
}
// A1, B1, B2, A2: both orders have to support the conclusion independently.
// Guardrails are directional relative *submitted work*, not wall-time on a
// shared CPU. Show turn/cut cost separately; never average it away.
export function compareRuns(runs,{axis,metric,goals,min=5,limit=5}) {
  assert.equal(runs.length,4,'Require both execution orders (A B B A)')
  assert(Number.isFinite(min) && min>=0 && min<=100 && Number.isFinite(limit) && limit>=0 && limit<=100)
  runs.forEach(validateRun)
  assert.equal(new Set(runs.map(r=>r.config.runId)).size,4,'Do not reuse a run as its reverse-order replicate')
  for (const [i,r] of runs.entries()) {
    assert(r.config.runId && Number.isFinite(r.config.startTime) && r.config.endTime > r.config.startTime,'Missing independent run provenance')
    if (i) assert(r.config.startTime >= runs[i-1].config.endTime, 'ABBA runs must be sequential and in acquisition order')
  }
  const [a,b,b2,a2]=runs
  match(a,b,axis);match(a2,b2,axis);match(a,a2,'control');match(b,b2,'control')
  assert(Array.isArray(goals) && goals.length && goals.every(s=>a.config.scenes.includes(s)), 'Declare measured target scenes')
  const rows=[],failures=[]
  for (const [l,r,label] of [[a,b,'AB'],[a2,b2,'BA']]) for (const scene of a.config.scenes) {
    const before=warm(l,scene),after=warm(r,scene)
    const base=average(before,metric),next=average(after,metric)
    const win=base>0?(1-next/base)*100:null
    rows.push({order:label,scene,metric,before:base,after:next,winPercent:win,
      cutDraws:[average(cuts(l,scene),'draws'),average(cuts(r,scene),'draws')],
      counters:Object.fromEntries(knownTotals.map(k=>[k,[average(before,k),average(after,k)]])),
      // Expose each pass (skips count as zero) even when targeting CPU uploads.
      byPass:Object.fromEntries(passes.map(p=>[p,['draws','triangles'].map(f=>[average(before,p+'.'+f),average(after,p+'.'+f)])]))})
    if (goals.includes(scene) && (win===null || win+1e-9<min)) failures.push(label+' '+scene+': '+metric+' did not reach '+min+'% saving')
    // Catch a strictly worse workload hiding elsewhere. Tiny changes in
    // scheduling get a fixed tolerance on top of the relative guardrail.
    for (const [kind,lf,rf] of [['cut',cuts(l,scene),cuts(r,scene)],['steady',before,after]]) {
      for (const [m,epsilon] of [['draws',2],['triangles',1000],['renderPasses',1],['textureBytes',4096]]) {
        const old=average(lf,m),now=average(rf,m)
        if (now>old*(1+limit/100)+epsilon) failures.push(label+' '+scene+' '+kind+': '+m+' '+old.toFixed(0)+' → '+now.toFixed(0))
      }
    }
  }
  return {scope:'software workload only; no device FPS or thermal claim',metric,axis,min,limit,rows,failures,pass:!failures.length}
}

// Consume a locally saved, real S26 benchmark from Settings. The water route
// alone cannot pass an island-wide gate; the entire island route is required.
export function deviceBudget(water,whole,fps) {
  assert(fps === 30 || fps === 60)
  for (const r of [water,whole]) {
    for (const k of ['version','route','driver','browser','renderPath','resolution','outputResolution','samples','waterLayers','effectScale','effectSizes','reflections','view','shoreImplementation'])
      assert(r[k] != null,'Missing device configuration: '+k)
  }
  assert.equal(water.island?.mode,'water-detail')
  assert.equal(whole.island?.mode,'island','Need Test whole island alongside water detail')
  for (const k of ['version','route','driver','browser','renderPath','resolution','outputResolution','samples','waterLayers','gi','effectScale','effectSizes','reflections','view','upscale','seaProfile','shoreImplementation'])
    assert.deepEqual(water[k],whole[k],'Mismatched device profile: '+k)
  assert(/adreno/i.test(water.driver) && !/swiftshader/i.test(water.driver),'Require a captured Adreno report; emulation is not a phone')
  const budget=1000/fps,rows=[]
  assert.equal(water.island.schedule,whole.island.schedule,'Different shore schedule')
  for (const r of [water,whole]) {
    const needed=r===water?['Cove first','Clear shallows','Foam lip','Rock runoff','East pools','Dive','Cove last']:['Beach','Brush','Jungle sprint','Fast turns','Dive','Climb','Summit','Sunset','Big wave']
    assert.equal(r.island.laps,1)
    assert.deepEqual(r.island.segments.map(s=>s.name),needed,'Missing, repeated or reordered device stops')
    let offset=0
    for (const s of r.island.segments) {
      const t=s.stats, g=t?.sampledGpuMs
      assert(!s.sparse && Number.isFinite(t?.mean) && Number.isFinite(t.p95) && t.frames>=20 && t.mean*t.frames>=7200,'Incomplete stop: '+s.name)
      assert(s.offset===offset && Array.isArray(r.frameIntervalsMs) &&
        s.offset+t.frames<=r.frameIntervalsMs.length,'Missing raw intervals: '+s.name)
      const raw=r.frameIntervalsMs.slice(s.offset,s.offset+t.frames).sort((x,y)=>x-y)
      assert(raw.every(x=>Number.isFinite(x)&&x>0) && Math.abs(raw[Math.ceil(.95*raw.length)-1]-t.p95)<.01 &&
        Math.abs(mean(raw)-t.mean)<.01,'Segment does not match its raw frame times: '+s.name)
      offset += t.frames
      const normalized=t.gpuPerFrameMs
      // GPU allowance after the other sampled passes. Negative means even
      // eliminating this pass would not reach the budget; never add CPU time.
      const other=g&&normalized&&Number.isFinite(normalized.sea)?g.mean-normalized.sea:null
      rows.push({route:r.island.mode,scene:s.name,mean:t.mean,p95:t.p95,frames:t.frames,gpuSamples:g?.samples??0,seaMs:normalized?.sea??null,
        seaAllowanceMs:other===null?null:budget-other,pass:t.mean<=budget && t.p95<=budget})
    }
    assert.equal(offset,r.frameIntervalsMs.length,'Unassigned device frames')
  }
  return {budget,foregroundAgeSeconds:{water:water.foregroundSeconds??null,island:whole.foregroundSeconds??null},rows,pass:rows.every(r=>r.pass),scope:'these sampled physical views only; no thermal inference'}
}

if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const [, ,mode,...args]=process.argv
  const load=async file=>JSON.parse(await readFile(file,'utf8'))
  let result
  if (mode==='device') {
    assert.equal(args.length,3,'device WATER.json ISLAND.json 30|60')
    result=deviceBudget(await load(args[0]),await load(args[1]),Number(args[2]))
  } else {
    assert(mode==='compare' && args.length>=7 && args.length<=9,'compare A1 B1 B2 A2 AXIS METRIC TARGET[,TARGET] [MIN_WIN_PCT] [REGRESSION_PCT]')
    result=compareRuns(await Promise.all(args.slice(0,4).map(p=>load(resolve(p,'work.json')))),{
      axis:args[4],metric:args[5],goals:args[6].split(','),min:Number(args[7]??5),limit:Number(args[8]??5)})
  }
  console.log(JSON.stringify(result,null,2))
  if (!result.pass) process.exitCode=1
}
