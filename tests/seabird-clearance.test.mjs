import test from 'node:test'
import assert from 'node:assert/strict'
import { angle, distance } from '../src/grackle-flight.js'
import { seabirdFlight } from '../src/seabird-flight.js'

const posts = [{ x: 4.39, z: -12.62, top: 1.48 }, { x: 1.14, z: -15.26, top: 1.32 }]
const water = { level: () => 0 }
const beach = { x: 0, y: 1.62, z: 0 }

function approach(playerAt) {
  const flock = seabirdFlight(posts, water), [b] = flock.birds
  let previous, closest = Infinity, skim
  for (let i = 0; i <= 60 * 14; i++) {
    const t = i / 60, player = playerAt(t)
    flock.step(t, player)
    if (t === 8) skim = { x: b.x, y: b.y, z: b.z }
    if (distance(b, player) < 1.5) closest = Math.min(closest, b.y - player.y)
    if (previous) {
      assert(distance(b, previous) < 0.22 && Math.abs(b.y - previous.y) < 0.1)
      assert(Math.abs(angle(previous.yaw, b.yaw)) < 0.08)
    }
    previous = { ...b }
  }
  return { b, closest, skim }
}

test('pelican pulls up over a swimmer and a moving interception on the low leg', () => {
  const { skim } = approach(() => beach)
  assert(skim.y < 1)
  for (const vx of [0, 2.6]) {
    const { closest, b } = approach(t => ({
      x: skim.x + vx * (t - 8), z: skim.z, y: vx ? 1.62 : 0.22, vx,
    }))
    assert(closest > 1.35 && closest < Infinity)
    assert.equal(b.site, posts[0])
  }
})

test('pelican clears a player standing on the cap and refuses a newly occupied final approach', () => {
  const standing = approach(() => ({ ...posts[0], y: posts[0].top + 1.62 }))
  assert(standing.closest > 1.35 && standing.closest < Infinity)
  const late = approach(t => t < 10.25 ? beach : { ...posts[0], y: 1.62 })
  assert(late.closest > 1.35)
  for (const { b } of [standing, late]) {
    assert.equal(b.events.passes, 1)
    assert.equal(b.events.landings, 0)
    assert.equal(b.site, null)
  }
})
