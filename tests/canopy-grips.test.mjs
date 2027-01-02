import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { canopySites } from '../src/canopy-sites.js'
import { canopyFlock } from '../src/canopy-flock.js'
import { indexObstacles, trunk } from '../src/collisions.js'

const host = { x: 251.08, y: 23.364, z: 107.646, h: 17.731, a: 4.362, sx: 16.117, sz: 14.186 }
const observer = { x: 200, y: 20, z: 98 }
const dt = 1 / 60
async function wood(name) {
  const data = await readFile('public/assets/' + name + '.glb')
  const scene = await new GLTFLoader().parseAsync(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '')
  return scene.scene.children[0].geometry
}

test('both feet rest on bark across the scanned bough and the separate fork after rotation and scaling', async () => {
  for (const name of ['tree', 'tree-lo']) {
    const mesh = new Mesh(await wood(name), new MeshBasicMaterial({ side: DoubleSide }))
    const h = canopySites([]), { x, y, z, a, h: height, sx, sz } = host
    mesh.position.set(x, y, z)
    mesh.scale.set(sx, height, sz)
    mesh.rotation.y = a
    mesh.updateMatrixWorld()
    h.pachira(host, mesh.geometry, true)
    h.finish()
    const [rest] = h.tanager
    const extra = h.grips.tanager
    assert.equal(extra.filter(p => p.twig === rest.twig).length, 2)
    assert(extra.some(p => !p.twig && new Vector3().copy(p).distanceTo(rest) > 0.74))
    for (const grip of extra) {
      assert.equal(grip.tree, rest.tree)
      for (const d of [-0.014, 0.014]) {
        const { x, y, z, yaw, slope } = grip
        const foot = new Vector3(x + d * Math.cos(yaw), y - d * slope + 0.01, z - d * Math.sin(yaw))
        const ray = new Raycaster(foot, new Vector3(0, -1, 0), 0, 0.02)
        assert(ray.intersectObject(mesh).some(hit => Math.abs(hit.distance - 0.01) < 0.0001))
      }
    }
  }
})

test('a later trunk removes only obstructed grips, leaving room on the opposite end', async () => {
  const list = [], h = canopySites(list)
  h.pachira(host, await wood('tree-lo'), true)
  const [blocked, safe] = h.grips.tanager
  list.push(trunk(blocked.x, blocked.z, 0, 0, 0.06, blocked.y + 1, 'tree'))
  indexObstacles(list)
  h.finish()
  assert(!h.grips.tanager.includes(blocked))
  assert(h.grips.tanager.includes(safe))
})

test('a tanager chooses a short inspection hop, changes trees after a warning and respects a reserved grip', async () => {
  const h = canopySites([], [])
  const mesh = await wood('tree-lo')
  for (let i = 0; i < 9; i++) h.western(6 + i % 3 * 6, 0.5, 7 + Math.floor(i / 3) * 3, 9, 0.2, mesh)
  h.finish()
  h.tanager = h.trogon = h.lowland
  const [rest, mate, other, fourth] = h.lowland
  const [a, b] = h.grips.lowland.filter(p => p.twig === rest.twig).sort((p, q) => p.cover - q.cover)
  const flock = canopyFlock(h)
  const [bird, partner, neighbor, last] = flock.birds.slice(4)
  const seed = bird.site, next = bird.next
  function choose(risky, reserved) {
    flock.reset()
    assert.equal(bird.site, seed)
    assert.equal(bird.next, next)
    for (const other of flock.birds) other.active = false
    Object.assign(partner, mate, { site: mate })
    Object.assign(neighbor, other, { site: other, flight: reserved ? { to: a } : null })
    Object.assign(last, fourth, { site: fourth })
    Object.assign(bird, rest, { active: true, site: rest, rand: () => 0.5, next: 0, arrived: 0 })
    bird.visited.clear()
    bird.senses = { crowding: () => 0,
      risk: (x, y, z) => risky ? Math.max(0, 1 - Math.hypot(x - risky.x, y - risky.y, z - risky.z) / 8) : 0 }
    flock.step(0.1, dt, observer, 8)
    if (!risky) assert(bird.flight?.hop)
    return bird.flight.to
  }
  assert.equal(choose(null, false), a)
  assert.notEqual(choose(a, false).tree, rest.tree)
  assert.equal(choose(null, true), b)
  assert.equal(choose(null, false), a)
  for (let i = 7; i < 60 && bird.flight; i++) flock.step(i * dt, dt, observer, 8)
  assert.equal(bird.site, a)
  assert(bird.next - bird.landed < 2.6)
  bird.senses.warning = { x: a.x + Math.cos(a.yaw), y: a.y + 1, z: a.z - Math.sin(a.yaw) }
  flock.step(1, dt, observer, 8)
  assert(bird.look > 0 && bird.nod < 0)
  assert.equal(bird.events.alarms, 0)
})
