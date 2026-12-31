import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Scene, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { BrushField } from '../src/brush.js'
import { land, rng } from '../src/coast.js'
import { sunlight } from '../src/clearings.js'
import { matureStands } from '../src/eastern-forest.js'
import { forestHabitat } from '../src/forest-habitat.js'
import { moistureAt } from '../src/forest-climate.js'
import { scenery } from '../src/geometry.js'
import { cliffX, exposure } from '../src/headland.js'
import { nearestTrail } from '../src/mountain.js'
import { floorCell } from '../src/trail-floor.js'
import { understorySpecies } from '../src/trail-plants.js'

test('off-trail clumps grow on actual slopes, attach to hosts and react at the drawn blade', async () => {
  const meshes = {}
  for (const name of ['tree-lo', 'fern-lo', 'arum-lo', 'calathea-lo']) {
    const bytes = await readFile('public/assets/' + name + '.glb')
    const glb = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
    meshes[name] = glb.scene.children[0].geometry
  }
  const world = new Scene()
  const env = scenery(world, { multisample: { value: true } }, { meshes, tex: {} }, {}, [], false)
  const brush = env.brush = new BrushField()
  const wild = [], trail = []
  // Both flanks and a clearing, across the old longitude-based species cut.
  for (const tree of matureStands(rng(70427), rng(79251), [])) {
    const { x, z, ground, height, yaw, sx, sz, near } = tree
    if (x < 172 || x > 246) continue
    const host = { x, z, y: ground - 0.059 * height, h: height, a: yaw, sx, sz, model: 'tree-lo' }
    env.colliders.push(host)
    if (near) trail.push(host)
    else wild.push(host)
  }
  const sample = (x, z) => ({
    y: land(x, z),
    slopeX: land(x + 0.5, z) - land(x - 0.5, z),
    slopeZ: land(x, z + 0.5) - land(x, z - 0.5),
  })
  env.floorPatches = [{ sample }]
  const sites = [], shrubs = [], scrub = []
  env.habitatSite = (kind, x, y, z, h) => sites.push({ kind, x, y, z, h })
  const stats = forestHabitat(env, wild, trail, {
    shrub: (x, y, z, width, h) => shrubs.push({ x, y, z, width, h }),
    scrub: (x, y, z, width, h) => scrub.push({ x, y, z, width, h }),
  })
  assert(stats.seedlings > 0 && stats.saplings > 0 && stats.palms > 0)
  assert(stats.monstera > 0 && stats.climbers > 0 && stats.fernMats > 0)
  assert(stats.herbs.heliconia > 0 && stats.herbs.quequeste > 0 && stats.herbs.fern > 0)
  const forest = sites.filter(s => !['icaco', 'uvifera'].includes(s.kind))
  assert.equal(forest.length, stats.seedlings + stats.saplings + stats.palms +
    Object.values(stats.herbs).reduce((n, v) => n + v, 0))
  for (const { kind, x, y, z } of forest) {
    assert.equal(nearestTrail(x, z), null)
    assert(sunlight(x, z) <= 0.68 && Math.abs(land(x, z) - y) < 0.041)
    if (kind === 'heliconia') assert(moistureAt(x, z) > 0.48)
    if (kind === 'quequeste') assert(moistureAt(x, z) > 0.62)
  }
  assert.equal(shrubs.length, forest.filter(s => s.h > 1).length)
  assert(shrubs.every(s => s.width > 0 && s.h > 1 && forest.some(p => p.x === s.x && p.z === s.z)))

  const clump = world.children.find(o => o.name.startsWith('quequeste-'))
  const slot = clump.geometry.attributes.firstBlade.getX(0)
  const hinge = brush.hinges[slot]
  const contact = [...brush.cells.values()].flat().find(b => b.hinge === hinge)
  const finger = new Vector3(contact.x + 0.025, contact.y, contact.z)
  brush.step([{ a: finger, b: finger, radius: 0.065 }], 0)
  assert(hinge.angle.length() > 0)
  for (let i = 1; i <= 90; i++) brush.step([], i / 30)
  assert.equal(hinge.angle.length(), 0)
  brush.dispose()

  assert(stats.shore.colonies > 10 && stats.shore.ipomoea > 0 && scrub.length > 0)
  for (const s of scrub) {
    assert(s.y > 0.9 && s.x < cliffX(s.z))
    if (s.x > 520 && exposure(s.z) === 1) assert(s.h < 1.8)
  }
  const coast = world.getObjectByName('Outer berm and limestone scrub')
  const roots = coast.geometry.attributes.hinge
  for (let i = 0; i < roots.count; i++) assert(roots.getY(i) > 0.9)
})

test('wind and slope thin the close floor without shifting the remaining roots', () => {
  const count = (height, slopeX, ferns) => {
    const patches = [{ sample: () => ({ y: height, slopeX, slopeZ: 0 }) }]
    const roots = new Set()
    for (let i = 0; i < 5; i++) {
      const scale = ferns ? 7 : 3
      for (const { id, matrix } of floorCell(patches, Math.floor(250 / scale) + i, 0, ferns)) {
        const [x, , z] = matrix.elements.slice(12, 15)
        roots.add([id, x, z].join('/'))
      }
    }
    return roots
  }
  for (const ferns of [false, true]) {
    const forest = count(22, 0.1, ferns)
    for (const exposed of [count(117, 0.1, ferns), count(22, 1.3, ferns)]) {
      assert(exposed.size > 0 && exposed.size < forest.size * 0.8)
      assert([...exposed].every(root => forest.has(root)))
    }
  }
})

test('moisture and clearings select understory in patches across the foothills', () => {
  const picks = (x, light) =>
    Array.from({ length: 150 }, (_, z) => understorySpecies(x, z, light, 'calathea'))
  assert(picks(105, 0.4).every(kind => kind === 'calathea'))
  const middle = picks(150, 0.4)
  assert(middle.includes('calathea') && middle.includes('heliconia'))
  assert(!picks(195, 0.4).includes('calathea'))
  const shade = picks(240, 0)
  assert(shade.includes('quequeste') && shade.includes('fern') && !shade.includes('heliconia'))
  for (const [z, kind] of shade.entries()) {
    if (kind === 'quequeste') assert(moistureAt(240, z) > 0.45)
  }
  const windward = 637
  assert.equal(understorySpecies(windward, -36, 0.8, 'arum'), 'fern')
})
