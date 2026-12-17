import { test } from 'node:test'
import assert from 'node:assert/strict'
import { walkProfile, walkSummary } from '../src/telemetry.js'

test('per-stage timings distinguish missed deadlines, simulation cadence and sampled mirror frames', () => {
  const work = [
    { at: 0, shoreUpdated: true, shoreMs: 8, mirror: true, gpu: { mirror: 3, exposure: 1 } },
    { at: 1, shoreUpdated: false, shoreMs: 3, gpu: { exposure: 0.5 } },
    { at: 2, shoreUpdated: true, shoreMs: 6, gpu: {} },
    { at: 8, shoreUpdated: false, shoreMs: 0.5 },
  ].map((s) => ({ ...s, callbackMs: 11, effectsMs: 2, draws: 30, triangles: 100 }))
  const { trail, beach } = walkProfile([44, 16, 55, 25], work)
  assert.equal(trail.fullShoreMs, 7)
  assert.equal(trail.otherShoreMs, 3)
  assert.equal(trail.mirrorFrames, 1)
  assert.equal(trail.over25ms, 2)
  assert.equal(trail.over50ms, 1)
  assert.equal(beach.over25ms, 0)
  assert.deepEqual(trail.gpuMs.mirror, { samples: 1, mean: 3, p95: 3 })
  assert.deepEqual(trail.gpuMs.exposure, { samples: 2, mean: 0.75, p95: 1 })
  assert.deepEqual(beach.gpuMs, {})
})

test('clipboard summary includes renderer, intervals by section and no raw trace or browser identity', () => {
  const sections = walkProfile(
    [12],
    [
      {
        at: 0,
        callbackMs: 4,
        effectsMs: 1.5,
        shoreMs: 1,
        gpu: { exposure: 0.6, sea: 1.1 },
        draws: 200,
        triangles: 2e6,
      },
    ],
  )
  const text = walkSummary({
    ...sections.trail,
    driver: 'Test GPU',
    browser: 'private UA',
    renderer: 'Three.js WebGPU',
    resolution: '800 × 600',
    view: 'First person',
    shoreImplementation: 'WebAssembly',
    sections,
    frameIntervalsMs: ['private trace'],
  })
  assert.match(text, /Test GPU/)
  assert.match(text, /800 × 600/)
  assert.match(text, /Trail \| 83.3 \| 12.0/)
  assert.match(text, /sea 1.10 \(1\)/)
  assert.doesNotMatch(text, /private/)
})
