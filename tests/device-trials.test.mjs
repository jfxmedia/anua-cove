import test from 'node:test'
import assert from 'node:assert/strict'
import {
  trialPlan,
  trialQuery,
  checkpoint,
  checkDevice,
  takeProgress,
} from '../src/device-trials.js'
import { duration } from '../src/route.js'
import { coveSeconds, coveRepeats } from '../src/telemetry.js'
import { foamTransferMode } from '../src/shore-kernel.js'
import { compareDeviceTrials } from '../tools/compare-device-trials.mjs'

const identity = {
  driver: 'mock',
  browser: 'test',
  route: '/gpu/',
  version: 'test',
  outputResolution: '800 × 400',
  effectScale: 'balanced',
  reflections: 'adaptive',
}
function result(step) {
  const flags = new URLSearchParams(step.profile.query)
  const seconds = step.mode === 'walk' ? 40 : 30
  const stats = {
    frames: 500,
    mean: 20,
    p95: 22,
    meanGpuFoliageDraws: flags.has('gpuFoliage') ? 6 : 0,
  }
  return {
    ...identity,
    gi: 'Off',
    view: 'First person',
    shoreImplementation: 'WebAssembly',
    waterLayers: { surface: true, particleEffects: true, mesh: false, particles: false },
    frames: seconds * 50,
    mean: 20,
    fps: 50,
    p95: 22,
    totals: { over50ms: 1, shorePhases: {}, p99: 30 },
    renderPath: Object.fromEntries(
      ['gpuFoliage', 'clusterLod', 'adaptiveWater'].map((k) => [k, flags.has(k)]),
    ),
    resolution: step.profile.percent === 100 ? '800 × 400' : '600 × 300',
    renderPercent: step.profile.percent,
    samples: flags.has('msaa') ? 0 : 4,
    upscale: flags.get('upscale'),
    sections: step.mode === 'walk' ? { wade: stats } : { pass1: stats, pass2: stats, pass3: stats },
    cove: step.mode === 'walk' ? undefined : { motion: step.mode === 'motion', workload: [1] },
    frameIntervalsMs: [1],
    ticket: 'excluded',
  }
}
function fresh(quick) {
  return { ...identity, quick, rows: [], skipped: [], elapsed: 0 }
}

test('device trial schedules isolate native, scalar, reduced sampling and combined rendering', () => {
  for (const quick of [true, false]) {
    const plan = trialPlan(quick)
    assert.equal(plan.length, quick ? 11 : 66)
    let report = fresh(quick)
    const cache = new Map()
    const storage = { getItem: (key) => cache.get(key), removeItem: (key) => cache.delete(key) }
    for (const [index, step] of plan.entries()) {
      const query = trialQuery(index, step)
      cache.set('test', JSON.stringify(report))
      report = takeProgress(storage, 'test', query)
      assert.throws(() => takeProgress(storage, 'test', query), /No active/)
      checkDevice(report, identity)
      const flags = new URLSearchParams(query)
      assert(flags.has('verify') && !flags.has('bench'))
      const foam = foamTransferMode(flags)
      assert.equal(foam, step.profile.id === 'scalar' ? 'scalar' : 'simd')
      checkpoint(report, step, result(step), foam)
    }
    assert.equal(
      report.elapsed,
      quick ? 11 * duration : 22 * (duration + 2 * coveSeconds * coveRepeats),
    )
    assert.equal(report.rows.length, plan.length)
    assert.deepEqual(report.skipped, [])
    assert.doesNotMatch(JSON.stringify(report), /ticket|workload|frameIntervalsMs|shorePhases/)
    assert.doesNotThrow(() => compareDeviceTrials([report]))
    if (!quick)
      for (let i = 0; i < 33; i++) {
        assert.equal(report.rows[i].profile, report.rows[i + 33].profile)
        assert(report.rows[i + 33].elapsed - report.rows[i].elapsed >= 600)
      }
  }
})

test('fallback paths, absent draws, and disabled reconstruction are never counted as tested', () => {
  const report = fresh(true)
  const plan = trialPlan(true)
  for (const id of ['scalar', 'terrain', 'foliage', 'reconstruction', 'water', 'combined']) {
    const step = plan.find((s) => s.profile.id === id)
    const run = result(step)
    delete run.renderPath.clusterLod
    delete run.renderPath.adaptiveWater
    run.sections.wade.meanGpuFoliageDraws = 0
    if (id === 'reconstruction') run.upscale = 'control'
    checkpoint(report, step, run, 'simd')
  }
  assert.equal(report.skipped.length, 6)
  assert.equal(report.rows.length, 0)
})

test('interrupted or unmatched trials cannot silently continue', () => {
  const step = trialPlan(true)[0]
  const report = fresh(true)
  const run = result(step)
  for (const field of Object.keys(identity)) {
    const wrong = { ...identity, [field]: 'changed' }
    assert.throws(() => checkDevice(report, wrong))
    assert.throws(() => checkpoint(report, step, { ...run, ...wrong }, 'simd'))
  }
  for (const invalid of [
    { totals: null },
    { gi: 'On' },
    { view: 'Third person' },
    { sections: {} },
    { waterLayers: {} },
  ])
    assert.throws(() => checkpoint(report, step, { ...run, ...invalid }, 'simd'))
  assert.throws(
    () =>
      takeProgress(
        { getItem: () => JSON.stringify(report), removeItem: () => {} },
        'test',
        trialQuery(0, step) + '&adaptiveWater=1',
      ),
    /order/,
  )
  assert.equal(report.elapsed, 0)
})
