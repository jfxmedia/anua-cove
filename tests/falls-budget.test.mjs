import assert from 'node:assert/strict'
import { Swash } from '../src/swash.js'
import { fallsView } from '../src/jungle-creek.js'
import { swellTest } from './swell-fixture.mjs'

const [x, z, yaw] = fallsView
const beach = { x: -4, z: 1 }

function island(compact) {
  const s = new Swash(compact, true)
  s.flow.bake()
  s.installPool(compact, true, 413993)
  s.creek.cascade.enableFluid()
  return s
}

for (const compact of [true, false]) {
  swellTest('falls leave the beach asleep, not the stream or the jet: compact=' + compact, () => {
    const s = island(compact)
    s.setParticles(!compact)
    s.update(1, 8.5, beach)
    const steps = () => [s.sand.stats.steps, s.pool.stats.steps]
    const before = steps()
    s.update(1.05, 8.5, { x, z, yaw })
    const start = s.creek.cascade.tick, stream = s.spring.stats.steps
    const profile = {}
    s.update(1.15, 8.5, { x, z, yaw: yaw + Math.PI }, false, profile)
    assert.equal(s.creek.cascade.tick - start, 6)
    assert.equal(s.spring.stats.steps - stream, 4)
    assert(!s.sectors.cove && s.sectors.count < s.sectors.firstOuter / 10)
    assert.deepEqual(steps(), before)
    // Do not thrash when moving back and forth at the entrance.
    s.update(1.2, 8.5, { x, z: 20.15 })
    assert(!s.sectors.cove)
    s.update(12, 8.5, { x, z })
    assert.deepEqual(steps(), before)
    const exit = s.spring.stats.steps
    s.update(12.1, 8.5, { x, z: 19.6 })
    assert(s.sectors.cove)
    assert.deepEqual(steps().map((v, i) => v - before[i]), compact ? [3, 3] : [4, 4])
    assert.equal(s.spring.stats.steps - exit, 4)
    s.update(12.15, 8.5, { x, z: 20.15 })
    assert(s.sectors.cove)
    s.update(12.2, 8.5, { x, z })
    assert(!s.sectors.cove)
    s.update(12.3, 8.5, { x: 8.5, z })
    assert(s.sectors.cove)
    s.reset()
    s.update(1, 8.5, { x, z: 20.15 })
    assert(s.sectors.cove)
  })
}

swellTest('direct falls start avoids beach jobs and remains responsive on a return', () => {
  const s = island(false)
  const unexpected = () => assert.fail('scheduled a speculative job at the falls')
  s.parallel = { pipeline: true, start: unexpected }
  s.startFalls = unexpected
  s.basins = { start: unexpected, flush() {} }
  for (const t of [1, 1.05, 1.1]) s.update(t, 12, { x, z }, 'pipeline', {}, {})
  assert.equal(s.pool.time, null)
  assert.equal(s.sand.time, null)
  assert(s.spring.time > 1 && s.creek.cascade.tick === 66)
  s.update(1.2, 12, beach)
  assert(s.sectors.cove && s.pool.time > 1 && s.sand.time > 1)
})

swellTest('a fresh falls visit can cross the ridge and return before the beach ever wakes', () => {
  const s = island(false)
  s.update(1, 8.5, { x, z })
  const before = s.spring.stats.steps
  s.update(1.1, 8.5, { x, z: 30 })
  s.update(4, 8.5, { x, z: 30 })
  assert.equal(s.spring.stats.steps, before)
  s.update(4.05, 8.5, { x, z })
  assert.equal(s.spring.stats.steps - before, 1)
  assert.equal(s.pool.time, null)
  assert.equal(s.spring.sleepUntil, -Infinity)
})
