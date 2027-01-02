import test from 'node:test'
import assert from 'node:assert/strict'
import { crossesPlayer, pathBlocked } from '../src/bird-clearance.js'
import { ShoreBird } from '../src/shore-bird.js'
import { positionAt } from '../src/grackle-flight.js'
import { canopyFlock } from '../src/canopy-flock.js'
import { excursion } from '../src/canopy-flight.js'

const walker = { x: 0, y: 1.62, z: 0 }
const far = { ...walker, x: 80 }

test('sweep clips the feet to head interval, with a short lead on a moving walker', () => {
  const a = { x: -2, y: 1, z: 0 },
    b = { x: 2, y: 1, z: 0 }
  assert(crossesPlayer(a, b, walker))
  assert(!crossesPlayer({ ...a, y: 4 }, b, walker, 0, 0, 0.3))
  assert(!crossesPlayer(a, b, { ...walker, y: 5 }))
  assert(crossesPlayer(a, b, { ...walker, z: -2, vz: 4 }, 0, 1))
  assert(!crossesPlayer(a, b, { ...walker, z: -2, vz: -4 }, 0, 1))
  assert(!crossesPlayer(a, b, { ...walker, z: -5, vz: 4 }, 0, 2.5))
  assert(pathBlocked({ ...walker, y: 4 }, walker, 0.2, () => walker))
  assert(!pathBlocked({ ...walker, x: 0.3 }, walker, 0.2, (t) => ({ ...walker, x: 0.3 + t * 7 })))
})

test('a grackle can turn away even on a second approach without another vacant palm', () => {
  const habitat = {
    bed: () => 0,
    surface: () => 0,
    clearGround: () => true,
    range: 24,
    perches: [],
    patches: [],
  }
  const b = new ShoreBird(habitat, () => -1)
  b.advance(0, far)
  b.position = { x: -6, y: 0, z: 1 }
  b.yaw = Math.PI / 2
  assert(b.launch({ x: 5, y: 0, z: 1, type: 'sand' }, far))
  b.flight.diverted = true
  const target = positionAt(b.flight, 1)
  let nearest = Infinity
  for (let i = 1; i < 300 && b.flight; i++) {
    const t = i / 60
    const p = { ...walker, x: target.x, z: target.z + (1 - t) * 3.4, vz: -3.4 }
    const { x, y, z } = b.position
    b.advance(t, p)
    assert(Math.hypot(x - b.position.x, y - b.position.y, z - b.position.z) < 0.27)
    if (b.position.y < 2.05)
      nearest = Math.min(nearest, Math.hypot(b.position.x - p.x, b.position.z - p.z))
  }
  assert(nearest > 0.78, 'closest pass ' + nearest)
  assert(!b.flight)
  assert(b.events.diversions)
})

function crossing(height) {
  const sites = [0, 12, 16].map((x, i) => ({ x, y: height, z: 0, tree: i, yaw: 0, cover: 0 }))
  const h = { tanager: sites, trogon: sites, clear: () => true, visible: () => false }
  const flock = canopyFlock(h)
  const [b, mate] = flock.birds
  for (const other of flock.birds.slice(1)) other.active = false
  Object.assign(mate, sites[2], { site: sites[2] })
  Object.assign(b, sites[0], { site: sites[0], alarmAt: 0 })
  const f = (b.flight = excursion(b, sites[1], 0, h, mate, far))
  const meet = f.launch + f.duration / 2 - 0.02
  const p = { ...walker, x: 6, vz: 3.6 }
  let nearest = Infinity
  for (let i = 1; i < 300 && b.flight; i++) {
    const t = i / 60
    p.z = -f.bend + (t - meet) * p.vz
    const { x, y, z } = b
    flock.step(t, 1 / 60, p, 12)
    nearest = Math.min(nearest, Math.hypot(b.x - p.x, b.z - p.z))
    assert(Math.hypot(b.x - x, b.y - y, b.z - z) < 0.3)
  }
  assert(!b.flight)
  return { nearest, tree: b.site.tree }
}

test('a screened low transfer avoids the player during the alarm cooldown, a high one continues', () => {
  const low = crossing(0.7)
  assert(low.nearest > 0.78, 'closest pass ' + low.nearest)
  assert.equal(crossing(5).tree, 1)
})
