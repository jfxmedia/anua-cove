import assert from 'node:assert/strict'
import test from 'node:test'
import { cascadeSkin, columns } from '../src/cascade-skin.js'
import { maxFans, rate, rimLaunch } from '../src/cascade.js'
import { falls } from '../src/jungle-creek.js'

const crown = {
  x: 13, y: falls.y, z: falls.z, t: .25,
  vx: -1.5, vz: .4, lift: 1.7, width: .51, bias: .23, knots: 7, froth: .8,
}

function draw(skin, age, crowns, spray = true) {
  const t = crown.t + age
  skin.update(t, { tick: Math.floor(t * rate), samples: [], events: [], obstacles: [],
    film: { channels: [] }, crowns }, spray)
  const { index, drawRange, attributes: { path } } = skin.geometry
  const threads = [], beads = []
  for (let j = 0; j < drawRange.count; j++) {
    const i = index.getX(j)
    if (path.getY(i) === 4) beads.push(i)
    else if (path.getY(i) >= 2) threads.push(i)
  }
  return { threads, beads }
}

test('three closed, tapering necks diverge from the strike and meet their own ballistic tips', () => {
  const skin = cascadeSkin()
  const { position, path, flux, surfaceAxis } = skin.geometry.attributes
  for (const age of [.041, .0415, .053]) {
    const { threads } = draw(skin, age, [crown])
    assert.equal(threads.length, 3 * 18 * 3)
    for (let branch = 0; branch < 3; branch++) {
      const rim = {}
      rimLaunch(crown, 1 << branch, rim)
      const ids = threads.slice(branch * 54, (branch + 1) * 54)
      const radii = new Map()
      for (const i of new Set(ids)) {
        const u = path.getY(i) - 2, flight = age * u
        const dx = position.getX(i) - (rim.x + rim.vx * flight)
        const dy = position.getY(i) - (rim.y + (rim.vy - 4.905 * flight) * flight)
        const dz = position.getZ(i) - (rim.z + rim.vz * flight)
        const radius = Math.hypot(dx, dy, dz)
        assert(Math.abs(dx * rim.vx + dy * (rim.vy - 9.81 * flight) + dz * rim.vz) < .000005)
        assert(Math.abs(Math.hypot(surfaceAxis.getX(i), surfaceAxis.getY(i), surfaceAxis.getZ(i)) - 1) < 1e-6)
        if (u === 0 || u === 1) {
          assert(radius < .000002)
          if (u === 1) assert.equal(path.getW(i), crown.t)
        } else {
          assert(dx * surfaceAxis.getX(i) + dy * surfaceAxis.getY(i) + dz * surfaceAxis.getZ(i) > .99 * radius)
          radii.set(u, radius)
        }
        assert(Math.abs(flux.getZ(i) - crown.froth * Math.exp(-5.8 * flight)) < .000001)
      }
      assert(radii.get(.25) > radii.get(.5) && radii.get(.5) > radii.get(.75) && radii.get(.75) > .001)
      for (let j = 0; j < ids.length; j += 3) {
        const labels = ids.slice(j, j + 3).map(i => (i % columns + 3 - Math.floor(i / columns) % 3) % 3)
        assert.equal(new Set(labels).size, 3)
      }
    }
  }
})

test('a retired tip loses its thread, then free beads outlive the stretched necks', () => {
  const skin = cascadeSkin()
  const count = (age, knots, spray) => {
    const { threads, beads } = draw(skin, age, [{ ...crown, knots }], spray)
    return [threads.length / 54, beads.length / 144]
  }
  assert.deepEqual(count(0, 7), [0, 0])
  assert.deepEqual(count(.05, 7), [3, 3])
  assert.deepEqual(count(.05, 5), [2, 2])
  assert.deepEqual(count(.05, 0), [0, 0])
  assert.deepEqual(count(.05, 7, false), [0, 0])
  assert.deepEqual(count(.16, 7), [0, 3])
  assert.deepEqual(count(.4, 7), [0, 0])
})

test('a fine neck pinches off earlier, leaving its free bead on the arc', () => {
  const skin = cascadeSkin()
  const fine = { ...crown, width: .17 }
  assert(draw(skin, .022, [fine]).threads.length > 0)
  const { threads, beads } = draw(skin, .055, [fine])
  assert.equal(threads.length, 0)
  assert.equal(beads.length, 3 * 144)
  assert(draw(skin, .055, [crown]).threads.length > 0)
})

test('fully populated crowns stay within the original five rows and 16-bit draw budget', () => {
  const skin = cascadeSkin()
  const { threads, beads } = draw(skin, .05, Array(maxFans).fill(crown))
  assert.equal(new Set(threads).size, 5 * columns * maxFans)
  assert.equal(beads.length, 3 * 144 * maxFans)
  assert(skin.geometry.attributes.position.count < 65536)
  assert(skin.geometry.drawRange.count <= skin.geometry.index.count)
})
