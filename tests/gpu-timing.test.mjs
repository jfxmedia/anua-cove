import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gpuTiming } from '../src/gpu-timing.js'
import { walkProfile } from '../src/telemetry.js'

function mock() {
  let current = null,
    serial = 0
  const queries = new Set()
  return {
    queries,
    disjoint: false,
    ready: true,
    QUERY_RESULT_AVAILABLE: 1,
    QUERY_RESULT: 2,
    getExtension: () => ({ TIME_ELAPSED_EXT: 11, GPU_DISJOINT_EXT: 12, QUERY_COUNTER_BITS_EXT: 13 }),
    getParameter(k) {
      assert.equal(k, 12)
      const was = this.disjoint
      this.disjoint = false
      return was
    },
    getQuery: (target, k) => (target === 11 && k === 13 ? 64 : 0),
    isContextLost: () => false,
    createQuery() {
      const q = { elapsed: 0 }
      queries.add(q)
      return q
    },
    beginQuery(target, q) {
      assert.equal(target, 11)
      assert.equal(current, null)
      assert(queries.has(q))
      current = q
    },
    endQuery(target) {
      assert.equal(target, 11)
      current.elapsed = ++serial * 1e6
      current = null
    },
    getQueryParameter(q, param) {
      if (param === 1) return this.ready
      assert.equal(param, 2)
      assert(this.ready)
      return q.elapsed
    },
    deleteQuery(q) {
      assert(!current)
      assert(queries.delete(q))
    },
  }
}

test('unavailable GPU clocks leave the walk usable with CPU and frame timing', () => {
  assert.equal(gpuTiming({ getExtension: () => null }), null)
  assert.equal(gpuTiming({ ...mock(), getQuery: () => 0 }), null)
})

test('sampled queries never wait, never overlap, reuse resources, and drop disjoint results', () => {
  const gl = mock()
  const timer = gpuTiming(gl)
  assert.equal(timer.sample(0), null)
  const a = timer.sample(0.5)
  a.mark('scenery')
  a.mark('exposure')
  a.mark()
  assert.deepEqual(a.values, {})
  gl.ready = false
  assert.equal(timer.sample(1), null)
  assert.deepEqual(a.values, {})
  gl.ready = true
  const b = timer.sample(2)
  assert.deepEqual(a.values, { scenery: 1, exposure: 2 })
  b.mark('mirror')
  b.mark('exposure')
  b.mark()
  gl.disjoint = true
  const c = timer.sample(3)
  assert.deepEqual(b.values, {})
  c.mark('lighting')
  c.mark('exposure')
  c.mark()
  assert.equal(gl.queries.size, 2)
  timer.dispose()
  assert.deepEqual(c.values, { lighting: 5, exposure: 6 })
  assert.equal(gl.queries.size, 0)
})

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

import { walkSummary } from '../src/telemetry.js'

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
    renderer: 'Three.js WebGL 2',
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
