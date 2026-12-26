import test from 'node:test'
import assert from 'node:assert/strict'
import { startInletForecast } from '../src/inlet-forecast.js'

function exercise(run) {
  const saved = globalThis.Worker
  let worker, phase = 1
  class Fake {
    constructor() { worker = this }
    postMessage(job) { if (job.packet) { assert.ok(!this.pending); this.pending = job } }
    reply() {
      const { phases, packet } = this.pending
      for (let i = 0; i < phases.length / 2; i++) {
        const q = phases[2 * i]
        packet.set([q, q + 1, q + 2, q + 3], 4 * i)
      }
      this.pending = null
      this.onmessage({ data: { packet, computeMs: 1 } })
    }
    terminate() { this.stopped = true }
  }
  globalThis.Worker = Fake
  try {
    const f = startInletForecast({ module: {}, train: new Uint8Array(1),
      coefficients: [new Float32Array(1), new Float32Array(1)], counts: [1, 1],
      phaseSize: 2, dt: 0.125, phaseAt(t, target) { target[0] = t; target[1] = phase } })
    try { run(f, worker, v => { phase = v }) } finally { f.stop() }
  } finally {
    if (saved) globalThis.Worker = saved
    else delete globalThis.Worker
  }
}

test('fixed-inlet forecast never blocks a cold/late worker or trusts a stale phase', () =>
  exercise((f, w, setPhase) => {
    assert.equal(f.read(0, 0), undefined)
    assert.equal(f.stats.jobs, 0)
    w.onmessage({ data: null })
    for (const t of [0, 0.125, 0.25]) {
      assert.equal(f.read(0, t), undefined)
      assert.equal(f.read(1, t), undefined)
    }
    assert.equal(f.stats.jobs, 1)
    w.reply()
    assert.deepEqual([...f.read(0, 0.375)], [0.375, 1.375, 2.375])
    assert.deepEqual([...f.read(1, 0.375)], [3.375])
    setPhase(2)
    assert.equal(f.read(1, 0.5), undefined)
    assert.equal(f.stats.changedPhase, 1)
    // A nearly identical but re-anchored time cannot use the other grid.
    assert.equal(f.read(0, 0.500000000000001), undefined)
    // While that job is in flight, seek forward. Its late reply cannot
    // take effect at the new time, even with the same manual wave state.
    assert.equal(f.read(1, 17), undefined)
    w.reply()
    assert.equal(f.read(1, 17.125), undefined)
    w.reply()
    assert.deepEqual([...f.read(0, 17.25)], [17.25, 18.25, 19.25])
    w.onerror()
    assert.equal(f.read(0, 17.375), undefined)
    assert.ok(w.stopped)
  }))

test('low-hit forecast stops, avoids an endless stream of wasted work', () =>
  exercise((f, w) => {
    w.onmessage({ data: null })
    for (let i = 0; i < 10; i++) {
      assert.equal(f.read(0, 100 * i), undefined)
      if (w.pending) w.reply()
    }
    assert.ok(w.stopped)
    assert.ok(f.stats.circuitOpen)
    assert.equal(f.stats.wastedRows, f.stats.retiredRows)
    assert.ok(f.stats.jobs <= 6)
  }))
