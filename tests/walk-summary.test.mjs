import assert from 'node:assert/strict'
import test from 'node:test'
import { summarize, walkProfile, walkSummary, walkTotals } from '../src/telemetry.js'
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
