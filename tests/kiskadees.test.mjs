import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { kiskadees, kiskadeeInsects } from '../src/kiskadees.js'

function fixture(extra = []) {
  const perches = [[3.61, 2.11, 9.78], [9.14, 2.38, 12.53], [11.68, 2.24, 25.17], [11.11, 2.07, 6.9]]
    .map(([x, y, z]) => ({ x, y, z, type: 'branch' }))
  perches.push(...extra)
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
  return { pair, player, fish, tick, hits, h, perches, hunting }
}

test('two sentinels trade calls, take turns hawking and bring real prey back to separate grips', () => {
  const { pair, tick, fish, hits } = fixture()
  const [a, b] = pair.birds
  const world = new T.Scene()
  const draw = kiskadeeInsects(world, new T.MeshBasicMaterial(), pair.birds)
  assert.equal(world.children.length, 1)
  const mesh = world.children[0]
  let wings, moved, swallowed, drying, caught, displayed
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
      if (bird.display > 0.8) {
        assert(bird.events.replies > 0 && bird.displayAt === bird.callAt)
        assert(!bird.route && !bird.air && bird.catchId == null)
        displayed = true
      }
    }
  }
  assert(moved && caught && swallowed && drying && displayed)
  assert(a.events.sallies && b.events.sallies && a.events.calls && (a.events.replies || b.events.replies))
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
// Raised supports from the island's surveyed palm crowns. One rib swings in
// the wind, so a bird must follow the grip through each extended stay.
function crowns() {
  return [[4.01, 7.8, 11.48], [7.72, 9.54, 8.8], [9.58, 6.52, 13.11],
    [-1.29, 10.25, 10.14], [2.71, 10.14, 13.79], [14.7, 6.9, 12.01]]
    .map(([x, y, z]) => ({
      x, y, z, type: 'palm',
      sample(t) { return { x, y: y + 0.064 * Math.sin(2 * t), z, yaw: 0.3 * Math.cos(t) } },
    }))
}

test('the pair spends sustained bouts in the canopy and returns to lower hunting positions', () => {
  const { pair, tick, player } = fixture(crowns())
  Object.assign(player, { x: -5, z: 1 })
  const visited = pair.birds.map(() => new Set())
  const away = [0, 0], longest = [0, 0]
  const returned = new Set()
  for (let i = 0; i < 7200; i++) {
    tick(i)
    for (const b of pair.birds) {
      away[b.id] = b.y > 4 ? away[b.id] + 1 : 0
      longest[b.id] = Math.max(away[b.id], longest[b.id])
      if (b.route) {
        if (b.route.target && b.perch.type === 'palm')
          assert(Math.abs(b.route.goal.y - b.perch.y) < 1)
        continue
      }
      visited[b.id].add(b.perch)
      if (b.perch.type === 'palm') {
        const support = b.perch.sample(i / 60)
        assert.equal(b.y, support.y)
        assert.equal(b.site.yaw, support.yaw)
      } else if (longest[b.id] > 12 * 60) returned.add(b)
    }
  }
  assert(visited.every(grips => grips.size >= 3))
  assert(longest.every(n => n > 20 * 60))
  assert.equal(returned.size, 2)
  assert(pair.birds.every(b => b.events.sallies && !b.events.alarms))
})

test('a running approach prompts early retreat, shared avoidance and respect for grackle claims', () => {
  const sites = crowns()
  const { pair, tick, player, hunting } = fixture(sites)
  const [a, b] = pair.birds
  const home = a.perch
  const free = sites.filter(p => p !== b.perch)
  hunting.neighbors = [{ site: free[0] }, { flight: { to: free[1] } }]
  Object.assign(player, { x: a.x, z: a.z - 6.7, vz: 3.3 })
  tick(0)
  assert.equal(a.warned, 0)
  assert(!a.route)
  let i = 1
  for (; i < 40 && !a.route; i++) {
    player.z += player.vz / 60
    tick(i)
  }
  assert(a.route?.escape && Math.abs(a.z - player.z) > 4.6)
  assert.equal(a.voice.kind, 'protest')
  assert(a.danger && a.danger === b.danger && b.threatAt === a.threatAt)
  assert(![free[0], free[1], b.perch].includes(a.route.to))
  const still = JSON.stringify(pair.birds)
  tick(i - 1)
  assert.equal(JSON.stringify(pair.birds), still)
  Object.assign(player, { x: -8, z: -5, vz: 0 })
  for (; i < 22 * 60; i++) {
    tick(i)
    for (const bird of pair.birds) {
      if (!bird.route) assert.notEqual(bird.perch, home)
      assert(![home, free[0], free[1]].includes(bird.route?.to))
    }
  }
})

test('an unsafe return diverts from the current flight position without losing captured prey', () => {
  const { pair, player, tick, hits } = fixture()
  let carrying, old, previous, diverted, finished
  for (let i = 0; i < 3600; i++) {
    tick(i)
    if (!carrying) {
      carrying = pair.birds.find(b => b.state === 'return' && b.catchId != null)
      if (!carrying) continue
      old = carrying.perch
      Object.assign(player, { x: old.x, z: old.z })
    } else {
      assert(Math.hypot(carrying.x - previous.x, carrying.y - previous.y, carrying.z - previous.z) < 0.23)
      if (carrying.route) {
        assert(carrying.catchId != null && carrying.route.to !== old)
        diverted ||= carrying.events.diversions && carrying.air > 0.8
      } else if (carrying.catchId == null) {
        assert.notEqual(carrying.perch, old)
        finished = true
        break
      }
    }
    previous = { x: carrying.x, y: carrying.y, z: carrying.z }
  }
  assert(diverted && finished && hits.length === 1)
})

test('a walker approaching the fish cancels a blocked launch or diverts a bird already in the air', () => {
  for (const airborne of [false, true]) {
    const { pair, player, h, tick, hits, fish } = fixture()
    let bird, original, i = 0
    for (; i < 2400; i++) {
      tick(i)
      bird = pair.birds.find(b => b.route?.fish && (!airborne || b.air === 1))
      if (bird) break
    }
    assert(bird)
    original = bird.perch
    const goal = bird.route.goal
    Object.assign(player, { x: goal.x, z: goal.z })
    if (!airborne) h.blocked = () => true
    tick(++i)
    if (airborne) {
      assert(bird.route?.escape && bird.route.to !== original && bird.events.diversions)
    } else {
      assert(!bird.route && bird.state === 'perch' && bird.perch === original)
    }
    for (let j = 0; j < 60; j++) tick(++i)
    assert(!hits.length && fish.every(f => f.active))
  }
})
