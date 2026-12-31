import assert from 'node:assert/strict'
import test from 'node:test'
import { DoubleSide, Group, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { pelicanModel } from '../src/pelican-model.js'
import { posePelican } from '../src/pelican-pose.js'
import { pelican } from '../src/seabird-action.js'
import { jetty } from '../src/jetty.js'

const material = new MeshBasicMaterial({ side: DoubleSide })
const position = node => node.getWorldPosition(new Vector3())
function bird() {
  const rig = pelicanModel(new Group(), material)
  rig.root.updateMatrixWorld(true)
  function pose(state, t = 0) {
    posePelican(rig, { x: 0, y: 0, z: 0, yaw: 0, ...state }, t)
    rig.root.updateMatrixWorld(true)
  }
  return { rig, pose }
}

// Reproduce the vertex shader's blend before applying each bone matrix.
function bounds(root, radius = Infinity) {
  const p = new Vector3(), q = new Vector3()
  let min = Infinity, side = 0
  root.traverse(part => {
    if (!part.isMesh || !part.visible) return
    const a = part.geometry.attributes
    for (let i = 0; i < a.position.count; i++) {
      p.fromBufferAttribute(a.position, i)
      if (a.foldedPosition) p.lerp(q.fromBufferAttribute(a.foldedPosition, i), 1 - part.userData.spread)
      p.applyMatrix4(part.matrixWorld)
      side = Math.max(side, Math.abs(p.x))
      if (Math.hypot(p.x, p.z) <= radius) min = Math.min(min, p.y)
    }
  })
  return { min, side }
}

test('adult pelican tucks a two-metre span into two layered flanks', () => {
  const { rig, pose } = bird()
  const meshes = rig.root.getObjectsByProperty('isMesh', true)
  let triangles = 0
  for (const part of meshes) {
    const { attributes: a, index } = part.geometry
    triangles += index.count / 3
    if (!a.foldedPosition) continue
    const open = new Vector3(), folded = new Vector3()
    for (let i = 0; i < a.position.count; i++) {
      open.fromBufferAttribute(a.normal, i)
      folded.set(a.sheen.getY(i), a.sheen.getZ(i), a.sheen.getW(i))
      assert(open.dot(folded) > 0)
      assert(part.geometry.boundingSphere.distanceToPoint(
        folded.fromBufferAttribute(a.foldedPosition, i)) < 1e-7)
    }
  }
  assert(triangles < 12000)
  assert(Math.abs(bounds(rig.root).side - 1.05) < 1e-5)
  pose({})
  assert(bounds(rig.root).side < 0.21)
  assert(position(rig.head).y > 0.69)
  pose({ air: 1, open: 1, glide: 1 })
  assert(position(rig.head).y < 0.46)
  assert(bounds(rig.root).side > 1.04)
  const wrist = position(rig.wings[0].hand)
  pose({ air: 1, open: 1, glide: 1, phase: Math.PI })
  assert(position(rig.wings[0].hand).distanceTo(wrist) < 1e-7)
})

test('both webs rest on the actual timber, including the launch crouch', () => {
  const { rig, pose } = bird()
  const wood = []
  const posts = jetty({
    swash: { flow: { pages: 0 } }, colliders: [], material() {},
    add(g) {
      const mesh = new Mesh(g, material)
      wood.push(mesh)
      return mesh
    },
  })
  const caps = posts.filter(p => !p.broken)
  assert(caps.length >= 2)
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0), 0, 0.09)
  for (const post of caps) {
    for (const crouch of [0, 1]) {
      pose({ x: post.x, y: post.top, z: post.z, yaw: post.yaw, crouch })
      for (const { foot } of rig.legs) {
        const web = foot.children[0], vertices = web.geometry.attributes.position
        let contacts = 0
        for (let i = 0; i < vertices.count; i++) {
          if (vertices.getY(i) > 0.001) continue
          ray.ray.origin.fromBufferAttribute(vertices, i).applyMatrix4(web.matrixWorld)
          assert(Math.abs(ray.ray.origin.y - post.top) < 0.001)
          ray.ray.origin.y += 0.05
          const [hit] = ray.intersectObject(wood[0])
          assert(hit && Math.abs(hit.distance - 0.05) < 0.0011)
          contacts++
        }
        assert(contacts > 9)
      }
    }
  }
})

test('wingbeats clear the post during the flare and reach their lowest point outside it', () => {
  const { rig, pose } = bird()
  assert.equal(pelican.length, 24)
  let low = 1, high = 0
  for (let i = 0; i <= 24; i++) {
    const phase = 2 * Math.PI * i / 24
    pose({ air: 1, open: 1, phase, bank: 0.4 })
    const y = position(rig.wings[0].hand).y
    low = Math.min(low, y)
    high = Math.max(high, y)
    assert(bounds(rig.root).min > -0.55)
    for (const { foot } of rig.legs) assert(position(foot).z < -0.15)
    const air = i / 24
    pose({ air, open: Math.min(1, 2 * air), phase: Math.PI, pitch: -0.25 * air, crouch: 1 - air })
    assert(bounds(rig.body, 0.28).min > 0.033)
    assert(bounds(rig.root, 0.28).min > -1e-6)
  }
  assert(high - low > 0.55)
})

test('a pouch stretch lifts the bill back over the shoulders with both webs on the cap', () => {
  const { rig, pose } = bird()
  pose({})
  const bill = position(rig.bill)
  pose({ stretch: 1, gape: 1 })
  const raised = position(rig.bill)
  assert(raised.y - bill.y > 0.55 && raised.z < 0)
  assert(rig.jaw.rotation.x > 0.3)
  for (const { foot } of rig.legs) assert(Math.abs(position(foot).y) < 1e-6)
})

test('gaping moves the pouch independently and the hook reaches the folded feathers', () => {
  const { rig, pose } = bird()
  pose({})
  const closed = position(rig.bill), y = bounds(rig.jaw).min
  pose({ gape: 1, blink: 1 })
  assert(rig.blink.visible && rig.blink.scale.y === 1)
  assert(position(rig.bill).distanceTo(closed) < 1e-7)
  assert(bounds(rig.jaw).min < y - 0.065)
  const folded = rig.body.getObjectsByProperty('isMesh', true)
    .filter(m => m.geometry.attributes.foldedPosition).map(m => {
      const g = m.geometry.clone()
      g.setAttribute('position', g.attributes.foldedPosition)
      const proxy = new Mesh(g, material)
      return { proxy, m }
    })
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0))
  let touches = 0
  for (let i = 0; i < 18; i++) {
    pose({ preen: 1 }, i / 9)
    const tip = position(rig.bill)
    ray.ray.origin.copy(tip)
    ray.ray.origin.y = 1
    const [hit] = ray.intersectObjects(folded.map(({ proxy, m }) => {
      proxy.matrixWorld.copy(m.matrixWorld)
      return proxy
    }))
    assert(hit && hit.point.y - tip.y < 0.01)
    if (Math.abs(hit.point.y - tip.y) < 0.01) touches++
  }
  assert(touches > 2)
})
