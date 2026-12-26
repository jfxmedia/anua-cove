import assert from 'node:assert/strict'
import test from 'node:test'
import {
  coveProfile,
  sparseCove,
  summarize,
  walkProfile,
  walkSummary,
  walkTotals,
} from '../src/telemetry.js'
import { privateReport } from '../src/walk-report.js'

function walk() {
  const frames = [1000 / 60, 1000 / 30, 50, 51, 100, 120]
  const work = [0, 1, 6, 11, 27, 36].map((at, i) => ({
    at,
    draws: 20 + i,
    triangles: 600 * i,
    shoreUpdated: i === 1 || i === 3,
    mirror: i === 2 || i === 3,
    callbackMs: 10 + i,
    shoreMs: i === 1 || i === 3 ? 8 : 2,
    effectsMs: 1,
    gpu: [
      { scenery: 15, sea: 5, exposure: 1, compaction: 0.35 },
      {},
      { scenery: 4, sea: 10, mirror: 3, exposure: 1 },
      { mirror: 7, compaction: 5 },
    ][i],
  }))
  return {
    version: 'v0.001',
    route: '/water/',
    renderer: 'Three.js r187 · WebGL 2',
    driver: 'Test driver',
    view: 'First person',
    shoreImplementation: 'WebAssembly',
    gi: 'Off',
    reflections: 'adaptive',
    effectScale: 'balanced',
    effectSizes: { mirror: '317 × 564', lighting: '418 × 743', caustics: '1024 × 1280' },
    resolution: '720 × 1280',
    renderPercent: 80,
    outputResolution: '900 × 1600',
    samples: 4,
    quality: 'High',
    lighting: 'Advanced',
    walkNumber: 2,
    foregroundSeconds: 605.4,
    seconds: 40,
    fixedShadowFrames: 1,
    movingShadowFrames: 5,
    causticFrames: 6,
    gpuTimerAvailable: true,
    browser: 'private UA',
    timestamp: 'private timestamp',
    ticket: 'private ticket',
    ...summarize(frames),
    frameIntervalsMs: frames,
    sections: walkProfile(frames, work),
    totals: walkTotals(frames, work),
  }
}

test('local summaries distinguish particle simulation from markers without changing private reports', () => {
  const run = walk()
  const shared = privateReport(run)
  run.waterLayers = { surface: true, mesh: false, particleEffects: true, particles: false }
  assert.match(walkSummary(run), /Water on · Mesh off · Particle sim on · Markers off/)
  assert.deepEqual(privateReport(run), shared)
})

test('optional spatial upscaling is labeled locally without widening private reports', () => {
  const run = walk()
  const shared = privateReport(run)
  assert.doesNotMatch(walkSummary(run), /Upscale spatial/)
  run.upscale = 'spatial'
  assert.match(walkSummary(run), /Upscale spatial/)
  assert.deepEqual(privateReport(run), shared)
})

test('walk totals use exact frame budgets and pair each interval with the preceding work', () => {
  const { totals: t, sections } = walk()
  assert.equal(t.p50, 50)
  assert.equal(t.p99, 120)
  assert.equal(t.longestMs, 120)
  assert.deepEqual([t.over60fpsBudget, t.over30fpsBudget, t.over50ms, t.over100ms], [5, 4, 3, 1])
  assert.equal(sections.trail.over30fpsBudget, 0)
  assert.equal(sections.beach.over50ms, 0)
  assert.equal(t.cadence.both.mean, 51)
  assert.equal(t.cadence.neither.frames, 3)
  assert.equal(t.cadence.neither.over50ms, 2)
  assert.equal(t.cadence.mirror.mean, 50)
  assert.equal(t.fullShoreMs, 8)
  assert.equal(t.otherShoreMs, 2)
  assert.equal(t.meanDraws, 22.5)
  assert.equal(walkTotals([], []), null)
  assert.equal(walkTotals([12], []), null)
})

test('sampled GPU totals count skipped mirrors as zero and omit unfinished queries', () => {
  const { totals: t } = walk()
  assert.equal(t.mirrorFrames, 2)
  assert.deepEqual(t.gpuMs.mirror, { samples: 1, mean: 3, p95: 3 })
  assert.deepEqual(t.sampledGpuMs, { samples: 2, mean: 19.5, p95: 21 })
  assert.equal(t.gpuMs.sea.p95, 10)
})

test('clipboard includes comparison settings, pacing and sample counts without widening private uploads', () => {
  const run = walk()
  const text = walkSummary(run)
  assert.ok(text.includes('/water/ · Three.js r187 · WebGL 2 · 720 × 1280'))
  assert.ok(text.includes('MSAA 4× · Render 80% · Output 900 × 1600'))
  assert.match(text, /Effects balanced · mirror 317 × 564 · lighting 418 × 743 · caustics 1024 × 1280/)
  assert.ok(text.includes('Walk 2 · 605 s foreground before start'))
  assert.ok(text.includes('>50 ms 3 (50.0%)'))
  assert.ok(text.includes('both 51.0/51.0 (1, 1)'))
  assert.ok(text.includes('All · sum 19.5/21.0 (2)'))
  assert.ok(text.includes('mirror 3.00 (1)'))
  assert.ok(text.includes('Geometry compaction included above · mean/P95 ms 0.35/0.35 (1)'))
  assert.doesNotMatch(text, /private|undefined|NaN|Infinity|16\.666666/)
  const shared = privateReport(run)
  assert.equal('totals' in shared, false)
  assert.equal('route' in shared, false)
  assert.equal('effectScale' in shared, false)
  assert.equal('effectSizes' in shared, false)
  assert.equal('sampledGpuMs' in shared.sections.trail, false)
  assert.equal('compactionMs' in shared.sections.trail, false)
  assert.equal('foregroundSeconds' in shared, false)
})

test('absent GPU timers and timers without completed samples are distinguishable', () => {
  const run = walk()
  for (const row of [run.totals, ...Object.values(run.sections)]) {
    row.gpuMs = {}
    row.sampledGpuMs = null
  }
  assert.match(walkSummary(run), /no completed samples/)
  assert.match(walkSummary({ ...run, gpuTimerAvailable: false }), /No GPU timer samples/)
})

test('beach samples keep the last interval of each repeat and exclude warm-up', () => {
  const times = [240, 11, 15, 121, 35, 25, 140, 16, 20]
  const samples = times.map((_, i) => ({
    repeat: Math.floor(i / 3),
    warmup: i % 3 === 0,
    draws: 1,
    triangles: 50,
    shoreMs: 9,
    effectsMs: 0,
    callbackMs: 10,
    shoreUpdated: true,
    worker: i === 8 ? 'fallback' : i % 3 === 1 ? 'completed' : undefined,
    waitMs: i === 8 ? 6 : i % 3 === 1 ? 2 : 0,
  }))
  const result = coveProfile(times, samples)
  assert.deepEqual(result.frames, [11, 15, 35, 25, 16, 20])
  assert.equal(result.sections.pass2.p95, 35)
  assert.equal(result.seconds, 0.122)
  assert(sparseCove(result.sections))
  assert(sparseCove({ pass1: { frames: 19, mean: 550 } }))
  assert(sparseCove({ pass1: { frames: 200, mean: 40 } }))
  assert(!sparseCove({ pass1: { frames: 300, mean: 1000 / 30 } }))
  assert.equal(result.medianMeanMs, 18)
  assert.equal(result.spreadMs, 17)
  const totals = walkTotals(result.frames, result.work)
  assert.equal(totals.workerJobs, 4)
  assert.equal(totals.workerFallbacks, 1)
  assert.equal(totals.waitMs, 3)
  assert.equal(totals.shoreMainMs, 7)
  assert.equal(coveProfile(times.slice(0, 7), samples.slice(0, 7)), null)
  assert.equal(coveProfile(times, samples.slice(1)), null)
})

test('shore timing separates overlapping jobs from solver and atlas work', () => {
  const rows = [0, 1].map((i) => ({
    sprayDrops: i ? 10 : 0, breakerPatches: i ? 0 : 4,
    shoreUpdated: !i, draws: 1, triangles: 2, callbackMs: 11, effectsMs: 1,
    shoreMs: i ? 4 : 9, waitMs: i ? 0 : 2, basinsMs: 2, atlasMs: 1, commitMs: i ? 1 : undefined,
  }))
  const totals = walkTotals([20, 30], rows)
  assert.equal(totals.deferredFrames, 1)
  assert.deepEqual(totals.sprayDrops, { mean: 5, p95: 10 })
  assert.deepEqual(totals.breakerPatches, { mean: 2, p95: 4 })
  assert.deepEqual(totals.shorePhases.survey, { mean: 2.5, p95: 4 })
  Object.assign(rows[0], { poolWorker: 'completed', poolWaitMs: 3 })
  Object.assign(rows[1], { poolWorker: 'fallback', poolWaitMs: 1 })
  const split = walkTotals([20, 30], rows)
  assert.equal(split.shoreMainMs, 3.5)
  assert.deepEqual(split.shorePhases.survey, { mean: 0.5, p95: 1 })
  assert.match(walkSummary({ ...walk(), totals: split }), /Parallel pool · jobs 2 · fallbacks 1 .*2.0\/3.0/)
  assert.match(walkSummary({ ...walk(), totals }), /basins 2.0\/2.0 .*atlas copy 1.0\/1.0/)
})

test('effective GPU means count cached passes as zero and report loaded formats without sharing data', () => {
  const r = walk()
  const original = privateReport(r)
  r.renderPath = { sea: 'array', textures: 16, samplers: 16, astc: true,
    resolutionMode: 75, temporal: false, compressedMaps: [['pachira', 'ASTC4x4']] }
  assert.equal(r.totals.gpuPerFrameMs.mirror, 1.5)
  assert.equal(r.totals.gpuPerFrameMs.sea, 7.5)
  assert.match(walkSummary(r), /Loaded compressed maps · pachira:ASTC4x4/)
  assert.match(walkSummary(r), /coverage 2\/6/)
  assert.deepEqual(privateReport(r), original)
})
