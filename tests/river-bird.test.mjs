import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, DoubleSide, Group, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { riverBirdModel } from '../src/river-bird-model.js'
import { poseRiverBird } from '../src/river-bird-pose.js'

const v = (...p) => new Vector3(...p)
const species = ['kingfisher', 'kiskadee']
const at = o => o.getWorldPosition(v())
const parts = o => o.getObjectsByProperty('isMesh', true)
function bird(name) {
  const rig = riverBirdModel(new Group(), new MeshBasicMaterial({ side: DoubleSide }), name)
  function pose(changes = {}, time = 0) {
    poseRiverBird(rig, { x: 0, y: 0, z: 0, yaw: 0, ...changes }, time)
    rig.root.updateMatrixWorld(true)
  }
  return { rig, pose }
}

// Reconstruct the same primary and secondary surfaces as the vertex shader.
function wingBounds(rig) {
  const box = new Box3(), p = v(), closed = v()
  for (const wing of rig.wings) {
    for (const mesh of parts(wing.shoulder)) {
      const a = mesh.geometry.attributes
      for (let i = 0; i < a.position.count; i++) {
        closed.fromBufferAttribute(a.foldedPosition, i)
        p.fromBufferAttribute(a.position, i).lerp(closed, 1 - mesh.userData.spread)
        box.expandByPoint(p.applyMatrix4(mesh.matrixWorld))
      }
    }
  }
  return box
}

test('native wing spans, folded width and geometry sharing stay within the flock budget', () => {
  const geometry = new Set()
  let bytes = 0
  for (const name of species) {
    const { rig, pose } = bird(name)
    const other = bird(name).rig
    const rest = new Box3().setFromObject(rig.root, true)
    assert(Math.abs(rest.max.x - rest.min.x - (rig.king ? 0.296 : 0.400)) < 1e-6)
    let triangles = 0
    for (const [i, part] of parts(rig.root).entries()) {
      const g = part.geometry
      assert.equal(g, parts(other.root)[i].geometry)
      triangles += g.index.count / 3
      if (geometry.has(g)) continue
      geometry.add(g)
      const a = g.attributes
      bytes += g.index.array.byteLength
      for (const value of Object.values(a)) bytes += value.array.byteLength
      if (!a.foldedPosition) continue
      assert.equal(a.sheen.itemSize, 4)
      for (let j = 0; j < a.position.count; j++) {
        const normal = v().fromBufferAttribute(a.normal, j)
        const folded = v(a.sheen.getY(j), a.sheen.getZ(j), a.sheen.getW(j))
        assert(Math.abs(folded.length() - 1) < 1e-5 && normal.dot(folded) > 0)
        assert(g.boundingSphere.distanceToPoint(v().fromBufferAttribute(a.foldedPosition, j)) < 1e-7)
      }
    }
    assert(triangles < 6000)
    pose()
    const folded = wingBounds(rig)
    assert(folded.max.x - folded.min.x < (rig.king ? 0.063 : 0.077))
    assert(parts(other.root).every(m => m.userData.spread !== 0))
  }
  assert.equal(geometry.size, 24)
  assert(bytes < 520 * 1024)
})

test('the moving jaw, independent eyelids and throat preserve the upper bill contact frame', () => {
  for (const name of species) {
    const { rig, pose } = bird(name)
    const anchor = rig.king ? v(0, 0.050, 0.100) : v(0, 0.063, 0.094)
    const tip = v(), skull = rig.head.getObjectByName('Head and bill').geometry.attributes.position
    for (let i = 0; i < skull.count; i++)
      if (skull.getZ(i) > tip.z) tip.fromBufferAttribute(skull, i)
    pose({ air: 1 })
    const jaw = rig.jaw.localToWorld(v(0, 0, 0.03))
    for (const w of [1, 0]) {
      pose({ air: 1, blink: w, swallow: w, gape: w, open: w, phase: 0.83 })
      assert(at(rig.bill).distanceTo(anchor) < 1e-8)
      const expected = anchor.clone().add(v(0, 0, rig.king ? 0.008 : 0.006))
      assert(rig.head.localToWorld(tip.clone()).distanceTo(expected) < 1e-8)
      assert.equal(rig.neck.scale.z > 1, Boolean(w))
      assert.equal(jaw.y - rig.jaw.localToWorld(v(0, 0, 0.03)).y > 0.008, Boolean(w))
      for (const side of [-1, 1]) {
        const origin = rig.head.localToWorld(v(0.05 * side, 0.0018, 0.006))
        const ray = new Raycaster(origin, v(-side, 0, 0))
        const hit = ray.intersectObjects(parts(rig.head).filter(m => m.visible))[0]
        if (w) assert.equal(hit.object, rig.blink)
        else assert(hit.object.geometry.attributes.sheen.getX(hit.face.a) < 0)
      }
    }
  }
})

test('the stream fork holds both toe pads through a turn, crouch, prey knock and shake', () => {
  const { rig, pose } = bird('kingfisher')
  const site = { radius: 0.015, yaw: 0, tx: 1 }
  for (const yaw of [-1.7, -0.5, 0, 0.3, 1.15, 3]) {
    pose({ yaw, site })
    const feet = rig.legs.map(({ foot }) => at(foot))
    for (const p of feet) {
      const wood = -Math.abs(p.x) / Math.sqrt(3) - p.z * site.radius / 0.95
      assert(Math.abs(p.y - wood) < 1e-7)
    }
    pose({ yaw, site, crouch: 1, strike: 1, nod: 0.52 }, 0.8)
    assert(Math.abs(at(rig.bill).y - 0.005) < 0.001)
    pose({ yaw, site, shake: 1, wet: 1, open: 0.22 }, 1.2)
    rig.legs.forEach(({ foot }, i) => assert(at(foot).distanceTo(feet[i]) < 1e-7))
  }
})

test('low flycatcher plucks keep both wings and feet clear as the bill crosses the water', () => {
  const { rig, pose } = bird('kiskadee')
  const heights = []
  for (let i = 0; i <= 24; i++) {
    const phase = i * Math.PI / 12
    pose({ y: 0.04, pitch: 1.15, air: 1, open: 0.45, phase })
    assert(wingBounds(rig).min.y > 0.03)
    assert(at(rig.bill).y < -0.018)
    assert(rig.legs.every(({ foot }) => at(foot).y > 0.08))
    pose({ open: 1, air: 1, phase })
    heights.push(at(rig.wings[0].hand).y)
  }
  assert(Math.max(...heights) - Math.min(...heights) > 0.1)
  assert(Math.abs(heights[0] - heights.at(-1)) < 1e-7)
})

test('head and tail jerks and wings-up replies preserve both grips through the blend', () => {
  const king = bird('kingfisher'), caller = bird('kiskadee')
  king.pose()
  const bill = at(king.rig.bill), tip = king.rig.tail.localToWorld(v(0, 0, -0.05))
  king.pose({ flick: 1 })
  assert(at(king.rig.bill).y > bill.y + 0.02)
  assert(king.rig.tail.localToWorld(v(0, 0, -0.05)).y > tip.y + 0.015)
  caller.pose()
  const feet = caller.rig.legs.map(({ foot }) => at(foot))
  for (let i = 0; i <= 20; i++) {
    const display = i / 20
    caller.pose({ display, gape: 0.6 })
    const bounds = wingBounds(caller.rig)
    assert(bounds.min.y > 0)
    caller.rig.legs.forEach(({ foot }, i) => assert(at(foot).distanceTo(feet[i]) < 1e-7))
    if (display === 1) assert(bounds.max.y > at(caller.rig.head).y)
  }
})

test('the long kiskadee tail rides clear of the twig on landing and during a turn', () => {
  const { rig, pose } = bird('kiskadee')
  const perch = { yaw: 0, radius: 0.012, tx: 1 }
  const tail = rig.tail.getObjectByName('Tail')
  const points = tail.geometry.attributes.position
  const p = v()
  for (const action of [{}, { crouch: 1 }, { pitch: -0.25 }, { shake: 1, open: 0.22 }]) {
    for (let i = 0; i < 48; i++) {
      pose({ ...action, yaw: i * Math.PI / 24, perch }, i / 48)
      for (let j = 0; j < points.count; j++) {
        p.fromBufferAttribute(points, j).applyMatrix4(tail.matrixWorld)
        const radius = perch.radius * (1 - p.z / 0.95)
        assert(Math.hypot(p.x, p.y + perch.radius) > radius - 0.001)
      }
    }
  }
})
