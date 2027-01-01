import test from 'node:test'
import assert from 'node:assert/strict'
import { atmosphere } from '../src/atmosphere.js'
import { crownCover, crownClosure } from '../src/crown-cover.js'
import { rainStart, showerAt, leafLoad, groundLoad, stormCloud } from '../src/rain-cycle.js'

test('fine drops precede soaking, ground storage outlasts the leaf film and both drain before the next pulse', () => {
  const phases = ['drizzle', 'medium', 'heavy', 'downpour', 'after'].map(name => rainStart(name, 0))
  const [fine, medium, heavy, peak, after] = phases
  assert.equal(rainStart('invalid', 12.1), 12.1)
  assert(0 < showerAt(fine) && showerAt(fine) < .1)
  assert(showerAt(medium) > .4 && showerAt(medium) < .6)
  assert(showerAt(heavy) > .85 && showerAt(heavy) < showerAt(peak))
  assert.equal(showerAt(peak), 1)
  assert(stormCloud(270) > 0 && showerAt(270) === 0)
  assert(leafLoad(fine) > 0 && leafLoad(fine) < leafLoad(medium))
  assert(leafLoad(medium) > groundLoad(medium))
  assert(groundLoad(peak) > .65 && groundLoad(peak) < groundLoad(320))
  assert(showerAt(after) === 0 && leafLoad(after) > 0 && groundLoad(after) > leafLoad(after))
  for (const load of [showerAt, leafLoad, groundLoad, stormCloud]) {
    assert.equal(load(150), 0)
    for (let t = -20; t <= 365; t += .125) {
      assert.equal(load(t), load(t + 360))
      assert(load(t) >= 0 && load(t) <= 1)
      assert(Math.abs(load(t) - load(t - .125)) < .03)
    }
  }
})

test('cool forest mist, storm lighting and water history share one replayable world clock', () => {
  const { clock, u } = atmosphere(null)
  function sample(time, hour) {
    u.t.value = time
    clock(hour)
    const { x, y, z, w } = u.rainState.value
    assert.deepEqual([x,y,z,w], [showerAt(time), leafLoad(time), groundLoad(time), stormCloud(time)])
    return [u.direct.value.r, u.ambient.value.g, u.forestWeather.value.y]
  }
  const [sun, sky, fog] = sample(150, 12)
  for (const hour of [6.4, 17.8]) assert(sample(150, hour)[2] > fog + .25)
  const storm = sample(300, 12)
  assert(storm[0] < .1 * sun && storm[1] < sky && storm[1] > .6 * sky && storm[2] > fog + .4)
  assert(sample(300, 0)[0] < .1 * sample(150, 0)[0])
  assert(sample(340, 12)[0] > storm[0])
  assert.deepEqual(sample(300, 12), storm)
  u.twilightMap.value.dispose()
})

test('the shelter sampler distinguishes canopy tops, lower leaves, gaps and locations beyond the survey', () => {
  const { texture, stamp } = crownCover()
  stamp(1, 1, 10, 3)
  const at = (x, y) => crownClosure(texture, x, y, 1)
  assert.equal(at(1, 10), 0)
  assert(at(1, 8) > .8 && at(1, 9.5) < .4)
  assert(at(2, 8) > at(3, 8) && at(2, 8) < at(1, 8))
  assert.equal(at(-100, 2), 0)
  assert.equal(at(10, 2), 0)
  texture.dispose()
})
