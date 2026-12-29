import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { entryProfile, stoneEntry } from '../src/stone-entry.js'
import { advanceEntry, newEntry, rate } from '../src/entry-flow.js'

function simulate(profile, hz = 60) {
  const entry = stoneEntry(new Scene(), {}, { level: () => 0 })
  const drops = [], hits = [], samples = []
  const wake = { moving() {}, hit(...args) { hits.push(args) } }
  entry.start(0, 0, 1, profile)
  const g = entry.mesh.geometry
  for (let i = 1; i <= hz; i++) {
    const time = 1 + i / hz
    entry.step(time, wake, d => drops.push(d))
    if (i % (hz / 6)) continue
    let height = 0, min = Infinity, max = -Infinity
    const position = g.attributes.position
    for (let j = 0; j < g.drawRange.count; j++) {
      const k = g.index.getX(j)
      height = Math.max(height, position.getY(k))
      min = Math.min(min, position.getX(k))
      max = Math.max(max, position.getX(k))
    }
    samples.push([g.drawRange.count, height, g.drawRange.count ? max - min : 0])
  }
  assert(!entry.mesh.visible)
  return { drops, hits, samples }
}

test('one throw has the same moving mesh, airborne beads and pinch-off across frame rates', () => {
  const p = entryProfile(2.8, -4.7, .5, .29, { seed: 714, spin: -11, angle: .9 })
  const reference = simulate(p)
  for (const hz of [30, 144]) assert.deepEqual(simulate(p, hz), reference)
  assert.equal(reference.hits.length, 1)
  assert(reference.drops.every(d => d.stone && d.y > 0 && d.r > .001 && d.r < .006))
  assert(reference.drops.reduce((s, d) => s + d.r ** 3, 0) < p.radius ** 3)
})

test('the same aim produces distinct torn edges, spray and recoil for different throws', () => {
  const patterns = new Set()
  for (let seed = 0; seed < 16; seed++) {
    const { drops, samples } = simulate(entryProfile(3, -5, 0, .35, { seed, spin: 8 }))
    patterns.add(JSON.stringify([samples[0], drops.length, drops[0].vx]))
  }
  assert.equal(patterns.size, 16)
})

test('shedding originates at simulated rim nodes, including along tears and at the returning neck', () => {
  const p = entryProfile(3, -5, 0, .42, { seed: 3923, spin: 9 })
  const e = newEntry(0, 0, 0, 0, p)
  const wake = { moving() {}, hit() {} }
  let torn = 0, crown = 0, neck = 0
  for (let tick = 1; tick <= rate; tick++) {
    const time = tick / rate
    advanceEntry(e, time, wake, d => {
      assert.equal(d.t, time)
      const source = e.sheets.find(s => s.nodes.some(q => q.x === d.x && q.y === d.y && q.z === d.z))
      assert(source)
      if (source.jet) {
        assert(d.t > p.delay)
        neck++
      } else crown++
    })
    for (const sheet of e.sheets)
      if (sheet.nodes.some(q => q.torn) && sheet.nodes.some(q => !q.torn && q.live)) torn++
    advanceEntry(e, time, wake, () => assert.fail('a paused clock emitted another drop'))
  }
  assert(crown > 60 && neck > 4 && torn > 0)
})

test('size, current, slope, depth and incidence control lift, footprint and cavity formation', () => {
  const deep = entryProfile(3, -5, 0, .6, { seed: 73 })
  const big = entryProfile(3, -5, 0, .6, { seed: 73, radius: .15 })
  const a = simulate(deep), b = simulate(big)
  assert(big.delay > deep.delay && big.power > deep.power)
  assert(b.samples[0][2] > a.samples[0][2] * 1.6 && b.drops.length > a.drops.length)
  for (const p of [entryProfile(3, -5, 0, .02), entryProfile(5, -.3, 0, .6)]) {
    const { hits, drops, samples } = simulate(p)
    assert.equal(hits.length, 0)
    assert(drops.length > 0 && drops.length < a.drops.length)
    assert(samples[0][1] < a.samples[0][1] / 2)
  }
  const current = entryProfile(3, -5, 0, .6, { waterVx: 3, waterVz: .44 })
  assert.equal(current.tx, 0)
  assert.equal(current.tz, -.44)
  assert(entryProfile(3, -5, 0, .6, { slopeX: .24, waterVy: .2 }).down > deep.down)
})

test('a second throw leaves the first rim intact and disabling particles cannot queue a spray burst', () => {
  const entry = stoneEntry(new Scene(), {}, { level: () => 0 })
  const p = entryProfile(3, -5, 0, .45)
  const wake = { moving() {}, hit() {} }
  entry.start(0, 0, 1, p)
  entry.step(1.05, wake)
  entry.start(1, 0, 1.05, p)
  entry.step(1.1, wake)
  const { index, attributes, drawRange } = entry.mesh.geometry
  const xs = Array.from(index.array.slice(0, drawRange.count), k => attributes.position.getX(k))
  assert(Math.min(...xs) < .1 && Math.max(...xs) > 1)
  let count = 0
  entry.step(1.2, wake, d => {
    assert(d.t > 1.1)
    count++
  })
  assert(count > 0)
  entry.reset()
  entry.step(1.3, wake, () => assert.fail('drop after reset'))
  assert(!entry.mesh.visible && drawRange.count === 0)
})

test('a broken waterline cannot draw a wall of spray from the lip down to the pool', () => {
  const entry = stoneEntry(new Scene(), {}, { level: x => x < 0 ? 0 : 1.83 })
  entry.start(.008, 0, 1, entryProfile(-3, -5, 0, .08, { seed: 14 }))
  entry.step(1.05, { moving() {}, hit() {} })
  const g = entry.mesh.geometry
  assert(g.drawRange.count > 0)
  for (let i = 0; i < g.drawRange.count; i++)
    assert(g.attributes.position.getY(g.index.getX(i)) > 1.8)
})
