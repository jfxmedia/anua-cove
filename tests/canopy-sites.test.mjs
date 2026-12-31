import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { DoubleSide, Group, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { canopySites } from '../src/canopy-sites.js'
import { canopyFlock } from '../src/canopy-flock.js'
import { canopyBirdModel } from '../src/canopy-bird-model.js'
import { poseCanopyBird } from '../src/canopy-bird-pose.js'
import { indexObstacles, trunk } from '../src/collisions.js'
import { land } from '../src/coast.js'
import { figOrchard } from '../src/figs.js'
import { cliffX } from '../src/headland.js'
import { ridgeTrees } from '../src/ridge-trees.js'

// Sampled planted hosts of figs 245, 626 and 650. Rebuild their wood with
// the actual generator so the foot check follows changes in branch shape.
const hosts = [
  { x: 251.08, y: 23.364, z: 107.646, h: 17.731, a: 4.362, sx: 16.117, sz: 14.186 },
  { x: 532.001, y: 70.749, z: 49.717, h: 16.689, a: 1.25, sx: 18.070, sz: 15.368 },
  { x: 512.231, y: 67.554, z: 67.261, h: 16.662, a: 3.541, sx: 19.939, sz: 13.105 },
]
const bark = new MeshBasicMaterial({ side: DoubleSide })
function feet(site, wood) {
  const { x, y, z, yaw, slope } = site
  for (const d of [-0.014, 0.014]) {
    const foot = new Vector3(x + d * Math.cos(yaw), y - d * slope + 0.012, z - d * Math.sin(yaw))
    const ray = new Raycaster(foot, new Vector3(0, -1, 0), 0, 0.024)
    assert(ray.intersectObject(wood).some(hit => Math.abs(hit.distance - 0.012) < 0.005), site.tree)
  }
}

function orchard() {
  const colliders = [], canopy = canopySites(colliders), meshes = []
  const env = {
    colliders, canopy, meshes: {}, floorPatches: [], material() {}, batch() {}, flush() {},
    add(g) {
      const m = new Mesh(g, bark)
      meshes.push(m)
      return m
    },
  }
  const { growth } = figOrchard(env, hosts)
  assert.deepEqual(growth.map(g => g.i), [245, 626, 650])
  ridgeTrees(env)
  indexObstacles(colliders)
  canopy.finish()
  return { canopy, meshes }
}

test('fig twig hops and trumpet tree landings put both feet on real wood', () => {
  const { canopy, meshes } = orchard()
  const wood = meshes.find(m => m.name === 'Strangler figs')
  const pioneer = meshes.find(m => m.name.includes('trumpet tree'))
  for (const species of ['tanager', 'trogon']) {
    const sites = canopy[species]
    assert(sites.every(p => p.species === species && canopy.clear(p.x, p.y, p.z)))
    const a = sites.find(p => p.fig && sites.some(q => q !== p && p.twig === q.twig))
    const b = sites.find(p => p !== a && p.twig === a.twig)
    assert(a.twig && b.tree === a.tree)
    assert(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.36)
    feet(a, wood)
    feet(b, wood)
    feet(sites.find(p => p.tree.startsWith('cecropia-')), pioneer)
  }
})

test('fruit handling and banked insect grabs follow the bill through a change of grip', () => {
  const { canopy } = orchard()
  const flock = canopyFlock(canopy), observer = { x: 261, y: 23, z: 103 }
  const rig = canopyBirdModel(new Group(), bark, { species: 'trogon' })
  const caught = new Set()
  let bite = false, aim = false, changed = false
  // Follow multiple six-minute crop cycles so birds must change grips.
  for (let i = 0; i < 900 * 60; i++) {
    flock.step(i / 60, 1 / 60, observer, 8)
    for (const b of flock.birds) {
      if (b.bite > 0.7) {
        assert(b.carry === 'fig' && !b.air && !b.gulp)
        bite = true
      }
      if (!b.flight?.hunt) continue
      aim ||= b.aim > 0.9 && b.nod < 0 && !b.air
      if (b.carry !== 'insect' || caught.has(b.flight)) continue
      caught.add(b.flight)
      poseCanopyBird(rig, b, i / 60)
      assert(rig.bill.getWorldPosition(new Vector3()).distanceTo(b.flight.prey) < 1e-6)
      assert(!b.insect && Math.abs(b.bank) > 0.2)
      changed ||= b.flight.to !== b.site
    }
  }
  assert(bite && aim && changed && caught.size > 1)
})

test('a scaled and rotated Pachira grip is rejected when a later trunk blocks it', async () => {
  const data = await readFile('public/assets/tree-lo.glb')
  const glb = await new GLTFLoader().parseAsync(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '',
  )
  const g = glb.scene.children[0].geometry
  const { x, y, z, h, sx, sz, a } = hosts[1]
  const tree = new Mesh(g, bark)
  tree.position.set(x, y, z)
  tree.scale.set(sx, h, sz)
  tree.rotation.y = a
  tree.updateMatrixWorld()
  const colliders = [], habitat = canopySites(colliders)
  habitat.pachira(hosts[1], g, true)
  const [site] = habitat.trogon
  feet(site, tree)
  colliders.push(trunk(site.x, site.z, 0, 0, 0.26, site.y + 1, 'tree'))
  indexObstacles(colliders)
  habitat.finish()
  assert.equal(habitat.trogon.length, 0)
})

test('the outer edge of the trogon stand follows the cliff lip', () => {
  const habitat = canopySites([])
  const z = 80, rim = cliffX(z)
  for (const x of [rim - 5, rim + 5]) {
    habitat.cecropia(x, new Vector3(x, 110, z), new Vector3(x + 1, 110, z), 0.05)
  }
  assert.equal(habitat.trogon.length, 1)
  assert(habitat.trogon[0].x < rim)
})

test('a dense crown screens a walker while solid obstacles block both sight and flight', () => {
  const x = 250, z = 108, y = land(x, z) + 9
  const a = { x: x - 4, y, z }, b = { x: x + 4, y, z }
  const habitat = canopySites([])
  assert(habitat.visible(a, b))
  habitat.crown(x, z, y + 2.12, 4)
  assert(!habitat.visible(a, b))
  assert(habitat.clear(x, y, z))
  assert(!habitat.clear(x, land(x, z), z))
  const blocked = canopySites([trunk(x, z, 0, 0, 0.25, y + 2, 'tree')])
  assert(!blocked.visible(a, b))
  assert(!blocked.clear(x, y, z))
  assert(blocked.clear(x, y + 3, z))
})
