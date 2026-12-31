import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { kiskadees, kiskadeeInsects } from '../src/kiskadees.js'

function fixture() {
  const perches = [[3.61, 2.11, 9.78], [9.14, 2.38, 12.53], [11.68, 2.24, 25.17], [11.11, 2.07, 6.9]]
    .map(([x, y, z]) => ({ x, y, z, type: 'branch' }))
  const h = { surface: () => 0 }
  const pair = kiskadees(perches, h)
  const player = { x: 5.6, z: 6.05, y: 1.62 }
  const fish = [
    { id: 0, x: 5.32, z: 8.86, y: 0.17, active: true },
    { id: 1, x: 7.54, z: 12.86, y: 0.18, active: true },
  ]
  const hits = []
  const hunting = {
    fish, level: () => 0.2, impact: (...args) => hits.push(args),
    catchFish(id) {
      assert(fish[id].active)
      fish[id].active = false
      return true
    },
  }
  const tick = (i, day = true) => pair.step(i / 60, 1 / 60, player, null, day, hunting)
  return { pair, player, fish, tick, hits, h, perches }
}

test('two sentinels trade calls, take turns hawking and bring real prey back to separate grips', () => {
  const { pair, tick, fish, hits } = fixture()
  const [a, b] = pair.birds
  const world = new T.Scene()
  const draw = kiskadeeInsects(world, new T.MeshBasicMaterial(), pair.birds)
  assert.equal(world.children.length, 1)
  const mesh = world.children[0]
  let wings, moved, swallowed, drying, caught
  for (let i = 0; i < 2400; i++) {
    const before = hits.length
    tick(i)
    assert(a.perch !== b.perch && !(a.route && b.route))
    draw(i / 60)
    assert.equal(mesh.visible, !!(a.insect || b.insect))
    if (mesh.visible) {
      assert.equal(mesh.count, 1)
      const positions = mesh.geometry.attributes.position.array
      assert(positions.every(Number.isFinite))
      if (!wings) wings = positions.slice()
      else moved ||= wings.some((v, j) => v !== positions[j])
    }
    for (const bird of pair.birds) {
      assert([bird.pitch, bird.bank, bird.yaw, bird.x, bird.y, bird.z].every(Number.isFinite))
      if (bird.catchId != null) {
        const f = fish[bird.catchId]
        assert(!f.active)
        if (hits.length > before) {
          const bill = new T.Vector3(0, 0.063, 0.094)
          bill.applyEuler(new T.Euler(bird.pitch, bird.yaw, bird.bank, 'YXZ')).add(bird)
          assert(bill.distanceTo(f) < 0.002 && bird.y > 0.23 && bird.air === 1)
          caught = true
        }
        swallowed ||= bird.swallow > 0.95 && bird.state === 'perch'
      }
      drying ||= bird.shake > 0.9 && bird.wet > 0
    }
  }
  assert(moved && caught && swallowed && drying)
  assert(a.events.sallies && b.events.sallies && a.events.calls && b.events.replies)
  pair.reset()
  draw(0)
  assert(!mesh.visible && pair.birds[0] === a && a.events.calls === 0 && b.events.flights === 0)
})

test('deep fish and a fish already caught during the approach cannot be claimed', () => {
  const { pair, fish, tick, hits } = fixture()
  let chase = false
  for (let i = 0; i < 2400; i++) {
    tick(i)
    const route = pair.birds.find(b => b.route?.fish)?.route
    if (!route) continue
    chase = true
    route.fish.active = false
    for (const f of fish) f.y = 0.06
  }
  assert(chase && hits.length === 1)
  assert(pair.birds.every(b => !b.events.fish && b.catchId == null))
})

test('sleep follows a moving branch, a close approach alarms both birds, and obstacles veto escapes', () => {
  const { pair, player, h, tick, perches } = fixture()
  const [a, b] = pair.birds
  perches[0].sample = t => ({ ...perches[0], y: 2.11 + 0.027 * Math.sin(t) })
  for (let i = 0; i <= 600; i++) tick(i, false)
  assert.equal(a.y, perches[0].sample(10).y)
  assert(a.blink && b.blink && !a.events.calls && !b.events.flights)
  player.x = a.x + 0.29
  player.z = a.z
  h.blocked = () => true
  tick(601)
  assert.equal(a.voice.kind, 'protest')
  assert.equal(a.threatAt, b.threatAt)
  assert(!a.route)
  h.blocked = () => false
  for (let i = 602; i < 702; i++) tick(i)
  assert(a.route && !a.route.target && a.air > 0)
})
