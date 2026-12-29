import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4, Raycaster, Scene, Vector3 } from 'three'
import { grackleRig } from '../src/grackle.js'
import { ShoreBird } from '../src/shore-bird.js'

function bird() {
  const { root, pose } = grackleRig(new Scene(), {})
  const brain = new ShoreBird({ bed: () => 0, surface: () => 0, perches: [] }, () => -1)
  return {
    root,
    update(blink, display = 0, night = false) {
      brain.night = night
      brain.site = night ? { type: 'palm', slope: 0 } : null
      brain.blink = blink
      brain.display = display
      pose(brain)
      root.updateMatrixWorld(true)
    },
  }
}

test('blinks sweep from the bill side and sleeping lids rise from below', () => {
  const { root, update } = bird()
  const head = root.getObjectByName('Head and bill')
  const membranes = root.getObjectsByProperty('name', 'Nictitating membrane')
  const lower = root.getObjectsByProperty('name', 'Lower eyelid')
  for (const side of [-1, 1]) {
    // Probe each side of the cornea in head coordinates even if the bird turns.
    const membrane = membranes.find((o) => Math.sign(o.position.x) === side)
    const lid = lower.find((o) => Math.sign(o.position.x) === side)
    function nearest(z, y = 0) {
      const start = head.localToWorld(new Vector3(side * 0.05, lid.position.y + y, lid.position.z + z))
      const dir = new Vector3(-side, 0, 0).transformDirection(head.matrixWorld)
      const visible = [head, lid, membrane].filter((o) => o.visible)
      const hit = new Raycaster(start, dir).intersectObjects(visible)[0]
      assert.ok(hit)
      if (hit.object === head) assert.ok(head.geometry.attributes.sheen.getX(hit.face.a) < 0)
      return hit.object
    }
    update(0)
    assert.ok(!lid.visible && !membrane.visible && nearest(0) === head)
    update(0.5)
    assert.ok(nearest(0.003) === membrane && nearest(-0.002) === head)
    update(1)
    assert.ok([-0.002, 0, 0.003].every((z) => nearest(z) === membrane))
    update(0.5, 0, true)
    assert.ok(nearest(0, -0.002) === lid && nearest(0, 0.002) === head)
    update(1, 0, true)
    assert.ok(!membrane.visible && [-0.002, 0, 0.002].every((y) => nearest(0, y) === lid))
    update(0)
    assert.ok(!lid.visible && !membrane.visible && nearest(0) === head)
  }
})

test('the display lifts the throat feathers smoothly and settles back to the original contour', () => {
  const { root, update } = bird()
  const throat = root.getObjectByName('Throat')
  const body = root.getObjectByName('Torso')
  function extent(display) {
    update(0, display)
    const local = new Matrix4().copy(body.matrixWorld).invert().multiply(throat.matrixWorld)
    const p = new Vector3(),
      positions = throat.geometry.attributes.position
    let front = -Infinity
    for (let i = 0; i < positions.count; i++)
      front = Math.max(front, p.fromBufferAttribute(positions, i).applyMatrix4(local).z)
    return front
  }
  const rest = extent(0),
    half = extent(0.5),
    full = extent(1)
  assert.ok(rest < half && half < full)
  assert.ok(full - rest > 0.002 && full - rest < 0.008)
  assert.ok(Math.abs(rest - extent(0)) < 1e-7)
})

test('the long central feathers overlap as the tail opens and closes', () => {
  const { root, update } = bird()
  const tail = root.getObjectsByProperty('name', 'Tail')
  const body = root.getObjectByName('Torso')
  for (const display of [0, 0.5, 1, 0]) {
    update(0, display)
    const dir = new Vector3(0, -1, 0).transformDirection(body.matrixWorld)
    for (const z of [-0.08, -0.105, -0.13]) {
      const start = body.localToWorld(new Vector3(0, 0.15, z))
      assert.ok(new Raycaster(start, dir).intersectObjects(tail).length > 0)
    }
  }
})

test('the throat joins the skull through the full hold and thrust of a walking step', () => {
  const { root, pose } = grackleRig(new Scene(), {})
  const brain = new ShoreBird({ bed: () => 0, perches: [] }, () => -1)
  Object.assign(brain, { state: 'walk', speed: 0.62, yaw: 0 })
  const head = root.getObjectByName('Head and bill')
  const throat = root.getObjectByName('Throat')
  const breast = root.getObjectByName('Torso')
  const reach = []
  for (let i = 0; i <= 16; i++) {
    brain.travel = (i * 0.061) / 16
    pose(brain)
    root.updateMatrixWorld(true)
    const skull = head.localToWorld(new Vector3(0, -0.003, -0.003))
    const neck = throat.localToWorld(new Vector3(0, 0.031, 0))
    assert.ok(neck.distanceTo(skull) < 1e-6)
    reach.push(breast.worldToLocal(skull.clone()).z)
    // Sample the actual mesh between the breast and head, on both sides.
    for (const t of [0.2, 0.5, 0.8]) {
      const p = throat.localToWorld(new Vector3(0, 0.031 * t, 0))
      for (const side of [-1, 1]) {
        const ray = new Raycaster(p, new Vector3(side, 0, 0))
        const hit = ray.intersectObject(throat)[0]
        assert.ok(hit && hit.distance > 0.012 && hit.distance < 0.026)
      }
    }
  }
  assert.ok(Math.max(...reach) - Math.min(...reach) > 0.03)
})

test('hooked fore toes and rear claws finish on the same ground plane', () => {
  const { root, update } = bird()
  update(0)
  for (const name of ['Fore toes', 'Hallux']) {
    for (const foot of root.getObjectsByProperty('name', name)) {
      const { position } = foot.geometry.attributes
      const p = new Vector3()
      const contacts = []
      for (let i = 0; i < position.count; i++) {
        p.fromBufferAttribute(position, i).applyMatrix4(foot.matrixWorld)
        assert.ok(p.y > -0.0001)
        if (p.y < 0.00012) contacts.push(i)
      }
      assert.equal(contacts.length, name === 'Fore toes' ? 3 : 1)
    }
  }
})

test('the folded shoulders slope away from the spine and the long primaries lie against the tail', () => {
  const { root, update } = bird()
  update(0)
  const torso = root.getObjectByName('Torso')
  const shoulders = root.getObjectsByProperty('name', 'Wing shoulder')
  const down = new Vector3(0, -1, 0).transformDirection(torso.matrixWorld)
  for (const side of [-1, 1]) {
    for (const z of [-0.018, -0.008, 0, 0.008, 0.018]) {
      let last = 0
      for (let i = 0; i <= 25; i++) {
        const p = torso.localToWorld(new Vector3(side * i * 0.001, 0.1, z))
        const hit = new Raycaster(p, down).intersectObjects([torso, ...shoulders])[0]
        // Allow individual feather ridges, but no second peak at the elbow.
        assert.ok(hit && hit.distance >= last - 0.002)
        last = Math.max(last, hit.distance)
      }
    }
  }
  const p = new Vector3()
  for (const wing of root.getObjectsByProperty('name', 'Primary feathers')) {
    const local = new Matrix4().copy(torso.matrixWorld).invert().multiply(wing.matrixWorld)
    const { position } = wing.geometry.attributes
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(local)
      if (p.z < -0.09) assert.ok(Math.abs(p.x) < 0.014 && p.y < 0)
    }
  }
})

test('the longest rectrices are central and each successive pair steps back', () => {
  const { root, update } = bird()
  update(0)
  for (const tail of root.getObjectsByProperty('name', 'Tail')) {
    const { position, uv } = tail.geometry.attributes
    const tips = []
    for (let i = 0; i < position.count; i++) {
      if (i + 1 === position.count || uv.getY(i + 1) === 1)
        tips.push({ x: Math.abs(position.getX(i)), length: -position.getZ(i) })
    }
    tips.sort((a, b) => a.x - b.x)
    assert.equal(tips.length, 6)
    assert.ok(tips[0].length > 0.108 && tips[0].length < 0.112)
    assert.ok(tips[5].length > 0.085 && tips[5].length < 0.095)
    for (let i = 1; i < tips.length; i++) assert.ok(tips[i].length < tips[i - 1].length)
  }
})

test('wing shapes follow the opening stroke, retain culling bounds and stop uploading at rest', () => {
  const { root, pose } = grackleRig(new Scene(), {})
  const b = new ShoreBird({ bed: () => 0, perches: [] }, () => -1)
  const wings = ['Wing shoulder', 'Secondary feathers', 'Primary feathers'].map(
    (name) => root.getObjectByName(name).geometry,
  )
  const p = new Vector3()
  pose(b)
  const folded = wings.map((g) => g.attributes.position.array.slice())
  const versions = wings.map(({ attributes: a }) => ({
    position: a.position.version,
    normal: a.normal.version,
  }))
  pose(b)
  for (const [i, g] of wings.entries()) assert.equal(g.attributes.position.version, versions[i].position)
  for (let step = 0; step <= 20; step++) {
    b.sinceLanding = (0.146 * step) / 20
    pose(b)
    for (const [i, g] of wings.entries()) {
      const { position, normal } = g.attributes
      assert.equal(position.version - versions[i].position, normal.version - versions[i].normal)
      for (let j = 0; j < position.count; j++) {
        p.fromBufferAttribute(position, j)
        assert.ok(p.distanceTo(g.boundingSphere.center) < g.boundingSphere.radius + 1e-7)
        assert.ok(p.fromBufferAttribute(normal, j).length() > 0.1)
      }
      if (step === 0) assert.notDeepEqual(position.array, folded[i])
      if (step === 20) assert.deepEqual(position.array, folded[i])
    }
  }
})
