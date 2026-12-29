import test from 'node:test'
import assert from 'node:assert/strict'
import { Raycaster, Scene, Triangle, Vector3 } from 'three'
import { grackleRig } from '../src/grackle.js'
import { ShoreBird } from '../src/shore-bird.js'

function perched() {
  const { root, pose } = grackleRig(new Scene(), {})
  const bird = new ShoreBird({ bed: () => 0, surface: () => 0, perches: [] }, () => -1)
  Object.assign(bird, {
    state: 'perch',
    site: { type: 'palm', slope: 0.08, yaw: 0, radius: 0.018 },
    position: { x: 0, y: 0, z: 0 },
    yaw: 0,
  })
  const body = root.getObjectByName('Torso')
  const head = root.getObjectByName('Head and bill')
  const throat = root.getObjectByName('Throat')
  const jaw = root.getObjectByName('Lower bill').parent
  const wings = root.getObjectsByProperty('name', 'Wing shoulder')
  const toes = root.getObjectsByProperty('name', 'Fore toes')
  function update() {
    pose(bird)
    root.updateMatrixWorld(true)
    const skull = head.localToWorld(new Vector3(0, -0.003, -0.003))
    const neck = throat.localToWorld(new Vector3(0, 0.031, 0))
    assert.ok(skull.distanceTo(neck) < 1e-6)
    return head.localToWorld(new Vector3(0, -0.006, 0.05))
  }
  return { bird, body, head, throat, jaw, wings, toes, update }
}

function distanceToWing(tip, wing) {
  const local = wing.worldToLocal(tip.clone())
  const { index, attributes } = wing.geometry
  const tri = new Triangle(),
    point = new Vector3()
  let d = Infinity
  for (let i = 0; i < index.count; i += 3) {
    tri.setFromAttributeAndIndices(
      attributes.position,
      index.getX(i),
      index.getX(i + 1),
      index.getX(i + 2),
    )
    tri.closestPointToPoint(local, point)
    d = Math.min(d, point.distanceTo(local))
  }
  return d
}

test('the bill draws down either moving shoulder, then lifts and opens for another stroke', () => {
  const { bird, body, head, throat, jaw, wings, update } = perched()
  for (const side of [-1, 1]) {
    bird.preen = side
    const wing = wings.find((w) => Math.sign(w.parent.position.x) === side)
    const path = []
    for (let i = 0; i <= 18; i++) {
      bird.age = i * 0.01
      const tip = update()
      assert.ok(jaw.rotation.x < 0.03)
      assert.ok(distanceToWing(tip, wing) < 1e-6)
      // The last millimetre may enter the vanes. The bill base stays clear.
      const base = head.localToWorld(new Vector3(0, -0.005, 0.025))
      const ray = new Raycaster(base, tip.clone().sub(base).normalize(), 0, 0.024)
      assert.equal(ray.intersectObjects([body, throat, ...wings]).length, 0)
      path.push(body.worldToLocal(tip).z)
    }
    assert.ok(path[0] - path.at(-1) > 0.018)
    bird.age = 0.3
    assert.ok(distanceToWing(update(), wing) > 0.001)
    assert.ok(jaw.rotation.x > 0.12)
  }
})

test('settling into the scapulars and waking keeps both feet planted and the neck connected', () => {
  const { bird, body, head, jaw, wings, toes, update } = perched()
  const start = update()
  const grip = toes.map((t) => t.matrixWorld.clone())
  const height = body.getWorldPosition(new Vector3()).y
  let last = start
  for (let i = 1; i <= 160; i++) {
    bird.sleep = 1 - Math.abs(80 - i) / 80
    const tip = update()
    assert.ok(tip.distanceTo(last) < 0.004)
    toes.forEach((toe, j) =>
      toe.matrixWorld.elements.forEach((e, k) => assert.ok(Math.abs(e - grip[j].elements[k]) < 1e-7)),
    )
    if (i === 80) {
      assert.ok(body.getWorldPosition(new Vector3()).y < height - 0.014)
      assert.ok(body.worldToLocal(tip.clone()).z < 0)
      assert.ok(jaw.rotation.x < 1e-6)
      const dir = new Vector3(0, 1, 0).transformDirection(body.matrixWorld)
      const cover = new Raycaster(tip, dir, 0, 0.003).intersectObjects(wings)
      assert.ok(cover.length > 0)
      const crown = head.localToWorld(new Vector3(0, 0.018, 0))
      assert.ok(crown.y > tip.y + 0.03)
    }
    last = tip
  }
  assert.ok(last.distanceTo(start) < 1e-7)
})
