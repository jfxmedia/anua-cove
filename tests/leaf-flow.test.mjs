import assert from 'node:assert/strict'
import test from 'node:test'
import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three'
import { BrushField } from '../src/brush.js'
import { land } from '../src/coast.js'
import { leafFlow } from '../src/leaf-flow.js'
import { bindLeaves } from '../src/leaf-surface.js'

const clear = { x: 0, y: 0 }, rain = { x: 1, y: 1 }
const floor = land(0, 18)
function stand(offset = 0, seed = 45) {
  const brush = new BrushField()
  const env = { brush }
  function leaf(x, z, y, span, length) {
    const id = brush.register(x, floor + y, z)
    const positions = [], breeze = [], uv = []
    for (let j = 0; j <= 4; j++) for (let i = 0; i <= 2; i++) {
      const u = (i - 1) * .5, v = j / 4
      positions.push(x + u * span, floor + y - v * length * .53, z + v * length)
      breeze.push(v)
      uv.push(.25 + u * .48, v * .48)
    }
    const g = new BufferGeometry()
    for (const [key, a, n] of [['position', positions, 3], ['breeze', breeze, 1], ['uv', uv, 2]])
      g.setAttribute(key, new Float32BufferAttribute(a, n))
    bindLeaves(env, g, [{ id, type: 0, begin: 0, steps: 4, spans: 2 }])
    return id
  }
  const upper = leaf(0, 18, 1.5, .24, .34)
  const lower = leaf(offset, 18.27, 1, .13, .28)
  const base = leaf(0, 18.51, .57, .11, .27)
  const landed = []
  const sim = leafFlow(env.leaves, brush, null, (...args) => landed.push(args), seed)
  function release(mass, x = 0) {
    sim.launch(new Vector3(x, floor + 1.63, 18.13), 0, -5, 0, mass)
  }
  function step(t, weather = clear, player) {
    brush.step([], t)
    sim.step(t, weather, null, player)
    const s = sim.stats
    assert(Math.abs(s.supplied - s.held - s.drained - s.dried) < 1e-6)
  }
  return { brush, upper, lower, base, step, release, sim, landed }
}

test('one incident drop rolls down a moving blade, falls off the tip and drives smaller blades below', () => {
  const { brush, upper, lower, base, sim, step, landed, release } = stand()
  step(0)
  release(24)
  const seen = new Set()
  let rolling = false
  for (let k = 1; k < 135; k++) {
    step(k / 30)
    if (sim.stats.sliding) rolling = true
    for (const id of [upper, lower, base])
      if (Math.abs(brush.leafRain.bend(id, 1)) > .0001) seen.add(id)
    if (!sim.stats.transfers) assert(!seen.has(lower))
  }
  assert.equal(sim.stats.rainHits, 1)
  assert(rolling && sim.stats.tipDrips >= 2)
  assert.equal(sim.stats.smaller, 2)
  assert.equal(sim.stats.chained, 1)
  assert.deepEqual([...seen], [upper, lower, base])
  assert.equal(landed.length, 1)
  assert(landed[0][1] > 18.78)
})

test('a missed blade stays still, drops can merge and a dry idle step adds nothing', () => {
  const { brush, lower, step, release, sim, landed } = stand(.4)
  step(0)
  release(7)
  release(14, .005)
  step(2 / 30)
  assert.equal(sim.stats.merged, 1)
  assert.equal(sim.stats.attached, 1)
  assert(sim.stats.held > 20)
  for (let k = 3; k <= 150; k++) {
    step(k / 30)
    assert.equal(brush.leafRain.bend(lower, 1), 0)
  }
  assert.equal(landed.length, 1)
  assert.equal(sim.stats.held, 0)
  assert.equal(sim.stats.rainHits, 2)
})

test('a storm replays across display rates, freezes, recovers after a seek and varies by seed', () => {
  function run(hz, seed, x) {
    const { sim, step } = stand(0, seed)
    let max = 0
    for (let i = 0; i <= hz * 8; i++) {
      const t = i / hz
      step(t, rain, { x, z: 18 })
      let n = 0
      sim.draw(t, (a, b, c, r) => {
        assert(Number.isFinite(a + b + c) && r > 0)
        n++
      }, rain)
      max = Math.max(max, n)
    }
    assert(max <= sim.capacity)
    const state = { ...sim.stats }
    step(8, rain, { x, z: 18 })
    assert.deepEqual(sim.stats, state)
    step(0)
    assert.equal(sim.stats.held, 0)
    return state
  }
  const a = run(30, 11, 0)
  assert(a.rainHits > 5 && a.released > 0)
  assert.deepEqual(a, run(60, 11, 0))
  assert.notDeepEqual(a, run(30, 12, 0))
  assert.equal(run(30, 11, 15).supplied, 0)
})
