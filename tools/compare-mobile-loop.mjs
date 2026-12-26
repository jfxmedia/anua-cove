// Compare fixed-input software work evidence before/after; no hardware FPS.
import assert from 'node:assert/strict'
import { readFile, access } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
const [first, second] = process.argv.slice(2)
assert(first && second, 'Usage: node tools/compare-mobile-loop.mjs BASELINE_DIR CANDIDATE_DIR')
const runs = await Promise.all([first, second].map(async dir => JSON.parse(await readFile(join(dir, 'work.json'), 'utf8'))))
const [a, b] = runs
const aaTrial = process.env.COMPARE_MSAA === '1'
const upscaleTrial = process.env.COMPARE_UPSCALE === '1'
const seaTrial = process.env.COMPARE_SEA_PROFILE === '1'
assert(Number(aaTrial)+Number(upscaleTrial)+Number(seaTrial)<=1, 'Only one requested comparison axis at a time')
if (!seaTrial) assert.equal(a.config.seaProfile ?? null,b.config.seaProfile ?? null,'Different sea shader diagnostics; use an explicit COMPARE_SEA_PROFILE trial')
else assert.notEqual(a.config.seaProfile ?? 'full',b.config.seaProfile ?? 'full','Sea shader diagnostic did not change')
// For an explicit reconstruction trial we intentionally vary the pixel budget
// or the upscaler. Keep all other settings and frame inputs matched.
if (upscaleTrial) assert(a.config.scale !== b.config.scale || !!a.config.spatial !== !!b.config.spatial, 'Upscale trial must vary scale or reconstruction')
if (aaTrial) assert.deepEqual([a.config.samples || 1,b.config.samples || 1].sort((x,y)=>x-y), [1,4], 'AA trial must be 1× vs 4×')
for (const key of ['driver', 'browser', 'touch', 'renderer', 'reflections', 'effects', 'output', 'samples', 'scenes', 'framesPerScene', 'dpr', 'layers', 'scale', 'internal', 'effectTargets', 'warmViewport'])
  if (!(key === 'samples' && aaTrial) && !(upscaleTrial && ['scale','internal','effectTargets'].includes(key)))
    assert.deepEqual(a.config[key], b.config[key], `Incompatible run: ${key}`)
if (!upscaleTrial) assert.equal(!!a.config.spatial, !!b.config.spatial, 'Incompatible reconstruction')
else console.log('Reconstruction trial:', a.config.scale, a.config.spatial ? 'spatial' : 'default', '→', b.config.scale, b.config.spatial ? 'spatial' : 'default', 'at matched output; effect target sizes may vary.')
assert.deepEqual(a.results.map(r => [r.name, r.frame]), b.results.map(r => [r.name,r.frame]))
for (let i=0; i<a.results.length; i++)
  if (a.results[i].effectTargets && b.results[i].effectTargets && (!upscaleTrial || a.config.scale === b.config.scale))
    assert.deepEqual(a.results[i].effectTargets,b.results[i].effectTargets, 'Mismatched active effect targets')
if (upscaleTrial) for (const r of [a,b]) {
  console.log('Rendered', r.config.internal, 'active effect targets:', r.results.at(-1).effectTargets)
  assert(r.results.every(f => f.internal === r.config.internal), 'Unstable internal resolution')
  assert(r.results.every(f => JSON.stringify(f.effectTargets) === JSON.stringify(r.results.at(-1).effectTargets)), 'Unstable effect target sizes')
}
if (aaTrial) console.log('MSAA diagnostic: intentional coverage difference; inspect silhouettes and motion before adopting.')
const warm = r => r.results.filter(row => row.frame > 0)
const metrics = ['draws','triangles','renderPasses','computePasses','dispatches','submits','bufferWrites','vertexBytes','otherBufferBytes','textureWrites','textureBytes','texturesAllocated','buffersAllocated','pipelinesAllocated','bindGroupsAllocated']
const sum = (r, key) => warm(r).reduce((s, row) => s + (row[key] || 0), 0)
console.log('Matched measured frames:', warm(a).length, '· output', a.config.output.join(' × '), '·', a.config.driver)
console.table(metrics.map(key => {
  const before = sum(a, key), after = sum(b, key)
  return { metric: key, before, after, change: before ? ((after / before - 1) * 100).toFixed(1) + '%' : after ? 'new' : '0%' }
}))
console.table(['startupMs','startupFiles','fileBytes'].map(key => ({ startup: key, before: a.config[key], after: b.config[key] })))
for (const key of ['submittedMs','completedMs','shoreMs','effectsMs','actorMs','cullMs']) {
  const avg = r => sum(r,key)/warm(r).length
  console.log(key, avg(a).toFixed(2), '→', avg(b).toFixed(2), '(software timings; repeat/reverse order before interpreting)')
}
for (const key of ['ripples','shadows','caustics','mirror','scenery','lighting','sea','exposure']) {
  const vals = r => warm(r).flatMap(x => Number.isFinite(x.gpu?.[key]) ? [x.gpu[key]] : [])
  const l = vals(a), r = vals(b)
  if (l.length && r.length) console.log('software GPU', key, (l.reduce((s,v)=>s+v,0)/l.length).toFixed(2), '→', (r.reduce((s,v)=>s+v,0)/r.length).toFixed(2), `ms (n=${l.length}/${r.length})`)
}
for (const r of [a,b]) {
  const frames = warm(r)
  if (!frames.every(f=>f.passWork)) continue
  const passes = ['ripples','shadows','caustics','mirror','scenery','lighting','sea','exposure']
  console.table(passes.map(pass=>({pass,
    draws: (frames.reduce((n,f)=>n+(f.passWork[pass]?.[0]||0),0)/frames.length).toFixed(1),
    triangles: Math.round(frames.reduce((n,f)=>n+(f.passWork[pass]?.[1]||0),0)/frames.length)
  })))
}
for (const row of warm(a)) {
  const name = `${row.name}-${row.frame}.png`
  const files = [join(first,name),join(second,name)]
  if (!(await Promise.all(files.map(f => access(f).then(()=>true,()=>false)))).every(Boolean)) continue
  const [x,y] = await Promise.all(files.map(f => sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true })))
  assert.deepEqual(x.info, y.info)
  let total=0, peak=0, changed=0
  for(let i=0;i<x.data.length;i+=3) {
    let pixel=0
    for(let j=0;j<3;j++) { const d=Math.abs(x.data[i+j]-y.data[i+j]); total+=d; peak=Math.max(peak,d);pixel=Math.max(pixel,d) }
    changed+=Number(pixel>10)
  }
  console.log(name, `mean absolute RGB delta ${(total/x.data.length).toFixed(4)} / 255, max ${peak}, pixels >10 ${changed}/${x.data.length/3}`)
}
