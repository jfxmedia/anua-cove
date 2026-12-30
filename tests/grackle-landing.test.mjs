import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene, Vector3 } from 'three'
import { rng } from '../src/coast.js'
import { grackleRig } from '../src/grackle.js'
import { canopyIndex } from '../src/grackle-canopy.js'
import { positionAt, rethinkGap } from '../src/grackle-flight.js'
import { landingResponse } from '../src/grackle-landing.js'
import { palmPerches } from '../src/palm-perch.js'
import { coconut } from '../src/palms.js'
import { ShoreBird } from '../src/shore-bird.js'

const far = { x: 45, y: 1.7, z: 45 }
const flat = { bed: () => 0, surface: () => 0, clearGround: () => true, blocked: () => false, range: 24 }

test('motion, steep grip and a narrow twig increase the chance of corrective beats', () => {
  const base = { x: 0, y: 1, z: 0, type: 'branch', radius: 0.025, slope: 0 }
  function count(p) {
    const bird = { balance: rng(3711) }
    let active = 0
    for (let i = 0; i < 300; i++) if (landingResponse(bird, p, i)) active++
    return active
  }
  const twig = { ...base, radius: 0.008 }
  const swinging = { ...twig, type: 'palm', sample: (t) => ({ ...twig, x: 0.1 * Math.sin(t * 3) }) }
  const quiet = count(base)
  const narrow = count(twig)
  const moving = count(swinging)
  assert(quiet < 35 && narrow > quiet + 80)
  assert(count({ ...twig, slope: 0.55 }) > narrow)
  assert(moving > narrow + 50 && moving < 300)
})

test('level sand and rock finish the flare and fold without another burst', () => {
  for (const type of ['sand', 'rock']) {
    const b = new ShoreBird({ ...flat, perches: [] }, () => -1)
    b.advance(0, far)
    assert(b.launch({ x: -3, z: 7, y: 0, type }))
    let i = 0
    while (b.flight && ++i < 180) b.advance(i / 60, far)
    assert.equal(b.events.landings, 1)
    assert.equal(b.landing, null)
    const phase = b.phase
    b.advance(i / 60 + 0.2, far)
    assert.equal(b.phase, phase)
    const rig = grackleRig(new Scene(), {})
    rig.pose(b)
    assert.equal(Math.abs(rig.root.getObjectByName('Wing shoulder').parent.rotation.z), 1.57)
  }
})

function palmArrival() {
  const crown = { x: -7, y: 9, z: 8 }
  const sites = [],
    parts = []
  const g = { P: [], U: [], I: [], C: [], B: [] }
  coconut(
    g,
    crown.x,
    crown.y,
    crown.z,
    4.3,
    true,
    false,
    rng(827),
    false,
    palmPerches(sites, crown, parts),
  )
  const site = sites.find((s) => s.frond === 6)
  const b = new ShoreBird({ ...flat, perches: sites, canopy: canopyIndex(parts) }, () => -1)
  b.advance(0, far)
  b.position = {
    x: site.x + (site.x - crown.x) * 1.7,
    y: site.y - 2,
    z: site.z + (site.z - crown.z) * 1.7,
  }
  assert(b.launch(site, far))
  return b
}

test('the last strokes clear a real wind-bent palm, pause for grip, then balance over planted feet', () => {
  const b = palmArrival(),
    replay = palmArrival()
  const f = b.flight
  const rig = grackleRig(new Scene(), {})
  const wings = ['Wing shoulder', 'Secondary feathers', 'Primary feathers'].flatMap((name) =>
    rig.root.getObjectsByProperty('name', name),
  )
  const shoulder = wings[0].parent
  const p = new Vector3()
  let peak = 0,
    grip,
    reopened = false
  for (let i = 1; i <= Math.ceil((f.duration + 0.45) * 60); i++) {
    const t = i / 60,
      last = b.phase
    b.advance(t, far)
    if (i % 2 === 0) {
      replay.advance(t, far)
      assert.equal(replay.phase, b.phase)
      assert.deepEqual(replay.landing, b.landing)
    }
    if (t < f.duration - 0.4) continue
    rig.pose(b)
    rig.root.updateMatrixWorld(true)
    if (b.flight) {
      peak = Math.max(peak, ((b.phase - last) * 60) / (2 * Math.PI))
    } else {
      assert(rig.root.position.distanceTo(f.to.sample(t)) < 1e-8)
      if (b.sinceLanding === 0) {
        assert.equal(b.landingFold, 1)
        assert.equal(shoulder.rotation.z, 1.57)
        grip = b.phase
      }
      if (shoulder.rotation.z < -0.2) reopened = true
    }
    for (const mesh of wings) {
      const v = mesh.geometry.attributes.position
      for (let j = 0; j < v.count; j += 35) {
        p.fromBufferAttribute(v, j).applyMatrix4(mesh.matrixWorld)
        assert(b.habitat.canopy.clearance(p.x, p.y, p.z, t) > 0.005)
      }
    }
  }
  assert(peak > f.rate + 2)
  assert(reopened && b.phase - grip > 2 * Math.PI * 2)
  assert.equal(shoulder.rotation.z, 1.57)
  assert.equal(b.landing, null)
})

test('an overhanging blade arriving during the follow-through vetoes reopening', () => {
  const b = palmArrival()
  const f = b.flight
  const canopy = b.habitat.canopy
  // The branch is clear throughout approach. A leaf blows over the
  // support a tenth of a second after the feet are planted.
  b.habitat.canopy = {
    ...canopy,
    clearance(x, y, z, t, site) {
      return t > f.duration + 0.1 ? 0.12 : canopy.clearance(x, y, z, t, site)
    },
  }
  for (let i = 1; i <= Math.ceil(60 * (f.duration + 0.2)); i++) b.advance(i / 60, far)
  assert.equal(b.site, f.to)
  assert.equal(b.landingFold, 1)
  assert.equal(b.landing, null)
})

test('a neighboring blade moving across the grip in the final flare prompts a go-around', () => {
  const b = palmArrival()
  const f = b.flight
  b.age = f.duration - 0.29
  const t = f.start + b.age
  Object.assign(b.position, positionAt(f, b.age))
  // First establish that the wind-bent palm's own rib allows this approach.
  assert.equal(rethinkGap(b, t), false)
  const palm = b.habitat.canopy
  const grip = f.to.sample(f.start + f.duration)
  const y = grip.y + 0.09
  const blade = canopyIndex([{
    kind: 'leaf',
    a: { x: grip.x - 0.4, y, z: grip.z - 0.4 },
    b: { x: grip.x + 0.4, y, z: grip.z - 0.4 },
    c: { x: grip.x, y, z: grip.z + 0.4 },
    crown: f.to.crown,
    frond: f.to.frond + 1,
  }])
  b.habitat.canopy = {
    clearance(...args) {
      return Math.min(palm.clearance(...args), blade.clearance(...args))
    },
  }
  // Let the existing 90 ms recheck interval expire.
  b.age += 0.1
  Object.assign(b.position, positionAt(f, b.age))
  assert.equal(rethinkGap(b, t + 0.1), true)
})

test('a blocked landing diverts to a free perch without planting or teleporting', () => {
  const target = { x: 0, y: 2, z: 7, type: 'branch', crown: { x: 0, z: 8 }, frond: 1 }
  const refuge = { x: 4, y: 4, z: 10, type: 'palm', crown: { x: 5, z: 11 }, frond: 1 }
  const b = new ShoreBird({ ...flat, perches: [refuge], canopy: canopyIndex([]) }, () => -1)
  b.advance(0, far)
  b.position = { x: 0, y: 0, z: 0 }
  assert(b.launch(target, far))
  const f = b.flight
  const change = Math.ceil((f.duration - 0.31) * 60)
  for (let i = 1; i < 360 && b.flight; i++) {
    if (i === change) {
      b.habitat.canopy = canopyIndex([{
        kind: 'leaf',
        a: { x: -0.35, y: 2.1, z: 6.93 },
        b: { x: 0.35, y: 2.1, z: 6.93 },
        c: { x: 0, y: 2.1, z: 7.4 },
        crown: target.crown,
        frond: 2,
      }])
    }
    const { x, y, z } = b.position
    b.advance(i / 60, far)
    assert(Math.hypot(b.position.x - x, b.position.y - y, b.position.z - z) < 0.24)
  }
  assert.equal(b.events.diversions, 1)
  assert.equal(b.events.landings, 1)
  assert.equal(b.site, refuge)
})
