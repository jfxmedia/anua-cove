import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector2, Vector4 } from 'three'
import { creekWater, creekRows } from '../src/creek-water.js'
import { pool } from '../src/jungle-creek.js'
import { waveletField } from '../src/wavelets.js'

const hit = { x: 13.23, z: 22.14, vx: -1.1, vy: -4, vz: 0.13, volume: 0.000125, stage: 2 }

function replay(ppm, interval, strikes, inPool = () => true) {
  const events = []
  let target, pending
  const cascade = { tick: 0, strikes: [] }
  const renderer = {
    isAnuaGPU: true,
    getRenderTarget: () => target,
    setRenderTarget(t) { target = t },
    batch(draw) {
      const submit = () => { pending = undefined }
      draw(submit)
      submit()
    },
    render(scene) {
      const u = scene.children[0].material.uniforms
      if (target === field.resolved || !u.emit.value) return
      assert.equal(pending, undefined, 'submit before replacing the shared kicks texture')
      pending = u.kicks.value.version
      const { data, width } = u.kicks.value.image
      const { x, y } = u.rippleOrigin.value
      const cells = []
      let net = 0, peak = 0
      for (let i = 0; i < data.length; i++) {
        const q = data[i] - 128
        if (!q) continue
        net += q
        peak = Math.max(peak, Math.abs(q))
        const px = x * ppm + i % width - u.shift.value.x
        const pz = y * ppm + Math.floor(i / width) - u.shift.value.y
        assert(inPool((px + 0.5) / ppm, (pz + 0.5) / ppm))
        cells.push([px, pz, q])
      }
      assert.equal(net, 0)
      assert(peak >= 2 && peak <= 20)
      events.push({ tick: Math.round(u.t.value * 60), cells })
    },
  }
  const field = waveletField(
    renderer,
    { rocks: { ppm }, contact: {}, creek: { cascade, inPool } },
    { wavelets: {}, rippleOrigin: { value: new Vector2() }, wakeRegion: { value: new Vector4() } },
  )
  for (let i = 0; i <= 4; i += interval) {
    cascade.tick = i
    cascade.strikes = strikes.filter(e => e.i <= i)
    // Cross a scroll boundary on the second tick of the paired draw.
    const pose = { x: i < 2 ? 9.99 : 10.01, z: 22, depth: 0, lift: 0 }
    field.advance(i / 60, pose)
    field.advance(i / 60, pose)
  }
  assert.equal(field.wake.active, false)
  assert.equal(field.stats.drops, 0)
  field.dispose()
  return events
}

test('moving plunge loads follow solved ticks across a scroll without replaying returns or rock contacts', () => {
  const strikes = [
    { ...hit, i: 1 },
    { ...hit, i: 2, secondary: true, x: 13.47 },
    { ...hit, i: 3, stage: 1 },
    { ...hit, i: 3, obstacle: {} },
    { ...hit, i: 4, returning: true },
  ]
  for (const ppm of [16, 24]) {
    const single = replay(ppm, 1, strikes)
    assert.deepEqual(single.map(e => e.tick), [1, 2])
    assert.notDeepEqual(single[0].cells, single[1].cells)
    assert.deepEqual(replay(ppm, 2, strikes), single)
  }
})

test('thin strands combine before quantization and transfer no volume across a dry edge', () => {
  for (const ppm of [16, 24]) {
    const wet = x => x < hit.x + 0.025
    const small = { ...hit, i: 1, volume: hit.volume / 16 }
    assert.deepEqual(replay(ppm, 1, [small], wet), [])
    const grouped = replay(ppm, 1, Array(16).fill(small), wet)
    assert.equal(grouped.length, 1)
    assert.deepEqual(grouped, replay(ppm, 1, [{ ...hit, i: 1 }], wet))
    assert.deepEqual(replay(ppm, 1, [{ ...hit, i: 1 }], () => false), [])
  }
})

test('at a fixed impact point an oblique jet pushes its short ripple downstream', () => {
  for (const ppm of [16, 24]) {
    // Centre the load on the same cell after the half-tick of travel.
    // Translating a circular, zero-volume kick would leave its moment zero.
    const x = 13 * ppm, z = 22 * ppm
    function impulse(vx, vz) {
      const strike = { ...hit, i: 1, vx, vz, rough: .8,
        x: (x + .5) / ppm - vx / 120, z: (z + .5) / ppm - vz / 120 }
      const [{ cells }] = replay(ppm, 1, [strike])
      let along = 0, across = 0
      for (const [i, j, q] of cells) {
        along += q * (i - x)
        across += q * (j - z)
      }
      return [along, across]
    }
    assert.deepEqual(impulse(0, 0), [0, 0])
    const [push, cross] = impulse(4, 0)
    assert(push > 0 && cross === 0)
    assert.deepEqual(impulse(-4, 0), [-push, 0])
    assert.deepEqual(impulse(0, 4), [0, push])
  }
})

test('actual plunge parcels excite both ripple grids at the surveyed landing', () => {
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  const creek = creekWater({ image, userData: { updateRects: new Map() } })
  creek.advance(4 / 60, pool)
  for (const ppm of [16, 24]) {
    const single = replay(ppm, 1, creek.cascade.strikes, creek.inPool)
    assert(single.length > 0)
    assert.deepEqual(replay(ppm, 2, creek.cascade.strikes, creek.inPool), single)
  }
})
