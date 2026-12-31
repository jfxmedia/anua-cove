import test from 'node:test'
import assert from 'node:assert/strict'
import { Mesh, Raycaster, Scene, Vector3 } from 'three'
import { indexObstacles } from '../src/collisions.js'
import { geometryContacts } from '../src/geometry-contacts.js'
import { jetty } from '../src/jetty.js'
import { resolve } from '../src/physics.js'
import { RockFlow } from '../src/rock-flow.js'
import { pages } from '../src/shore-pages.js'
import { WakeInput } from '../src/wake-input.js'
import { sectionLines } from '../src/water-section.js'

function build() {
  const flow = new RockFlow(512, 768, 2), meshes = [], colliders = []
  const posts = jetty({
    colliders, swash: { flow },
    material(id, flags) {
      assert.equal(id, 'ficus')
      assert(flags.includes('WOOD') && flags.includes('LOCAL_COLOR'))
      return { defines: Object.fromEntries(flags.map(flag => [flag, 1])) }
    },
    add(g, material) {
      const mesh = new Mesh(g, material)
      meshes.push(mesh)
      return mesh
    },
  })
  const [shafts, fittings] = meshes
  return { posts, flow, shafts, fittings, colliders }
}

test('an intact cap supports both webbed feet while the broken posts lose their centres', () => {
  const { shafts, posts } = build()
  const down = new Vector3(0, -1, 0)
  for (const p of posts) {
    const probe = (x, z) => {
      const ray = new Raycaster(new Vector3(p.x + x, p.top + 0.1, p.z + z), down, 0, 1)
      const [hit] = ray.intersectObject(shafts)
      assert(hit)
      return p.top - hit.point.y
    }
    if (p.broken) {
      assert(probe(0, 0) > 0.13)
      continue
    }
    assert(Math.abs(probe(0, 0)) < 1e-5)
    for (let i = 0; i < 24; i++) {
      const a = i * Math.PI / 12
      assert(Math.abs(probe(0.20 * Math.cos(a), 0.20 * Math.sin(a))) < 1e-5)
    }
  }
})

test('only solid timbers enter the contact survey and the wet outline reaches both charts', () => {
  const { shafts, fittings, posts, flow } = build()
  assert.notEqual(shafts.userData.waterContact, false)
  assert.equal(fittings.userData.waterContact, false)
  const wet = sectionLines(shafts.geometry, 0.16, 'y', 'x', 'z')
    .filter(({ a, b }) => a.y > 0 !== b.y > 0)
    .map(({ a, b }) => a.clone().lerp(b, a.y / (a.y - b.y)))
  const traced = pages.map(({ left, south, span }, k) => {
    const points = []
    const size = flow.distance.length / flow.pages
    for (let i = 0; i < size; i++) {
      if (flow.distance[k * size + i]) continue
      const x = left + ((i % flow.w) + 0.5) * span / flow.w
      const z = south + (Math.floor(i / flow.w) + 0.5) * span / flow.w
      points.push({ x, z })
    }
    return points
  })
  for (const post of posts) {
    const { x, z, radius } = post
    const near = p => Math.hypot(x - p.x, z - p.z) < 2 * radius
    assert(wet.filter(near).length >= 3)
    for (const [i, page] of pages.entries()) {
      if (z - radius >= page.south) assert(traced[i].some(near))
    }
  }
})

test('a rising wave leaves temporary bubbles at each piling on both shore charts', () => {
  const { posts, flow, shafts, fittings } = build()
  const scene = new Scene().add(shafts, fittings), wake = new WakeInput(), foam = []
  let level = 0
  const shore = {
    flow, w: flow.w, pages: flow.pages, level: () => level,
    velocityX: new Float32Array(flow.w * flow.h),
    velocityZ: new Float32Array(flow.w * flow.h),
    bubbles: (x, z) => foam.push({ x, z }),
  }
  const contacts = geometryContacts(shore, scene)
  const step = i => contacts.step(i / 30, posts[0], wake)
  step(0)
  step(1)
  assert.equal(foam.length, 0)
  level = 0.022
  shore.velocityZ.fill(0.85)
  step(2)
  for (const p of posts) {
    assert(foam.some(f => f.z < p.z && Math.hypot(f.x - p.x, f.z - p.z) < p.radius + 0.2))
  }
  shore.velocityZ.fill(0)
  for (let i = 3; i <= 90; i++) step(i)
  foam.length = 0
  step(91)
  assert.equal(foam.length, 0)
  contacts.dispose()
})

test('the player cannot pass through any of the five timbers at sea level', () => {
  const { posts, colliders } = build()
  assert.equal(posts.length, 5)
  indexObstacles(colliders)
  for (const p of posts) {
    const x = p.x - p.dx * p.top / (p.top - p.base)
    const z = p.z - p.dz * p.top / (p.top - p.base)
    const swimmer = { x, y: 0.1, z: z + p.radius, swimming: true }
    resolve(swimmer, colliders)
    assert(swimmer.z > z + p.radius + 0.15)
  }
})

test('weathering is fixed to the timber and survives rebuilding the scene', () => {
  const a = build(), b = build()
  for (const id of ['shafts', 'fittings']) {
    const mesh = a[id].geometry, other = b[id].geometry
    for (const key of ['position', 'normal', 'shade', 'uv']) {
      const data = mesh.attributes[key].array
      assert(data.every(Number.isFinite))
      assert.deepEqual(data, other.attributes[key].array)
    }
    const normal = new Vector3()
    for (let i = 0; i < mesh.attributes.normal.count; i++)
      assert(normal.fromBufferAttribute(mesh.attributes.normal, i).length() > 0.99)
  }
  const { position, shade } = a.shafts.geometry.attributes
  const stained = [], exposed = []
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i)
    if (Math.abs(y) < 0.12) stained.push(shade.getX(i))
    if (y > 0.95) exposed.push(shade.getX(i))
  }
  const mean = values => values.reduce((s, x) => s + x, 0) / values.length
  assert(mean(stained) < 0.65 * mean(exposed))
})
