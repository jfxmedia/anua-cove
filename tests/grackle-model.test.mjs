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
