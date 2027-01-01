import assert from 'node:assert/strict'
import test from 'node:test'
import { Raycaster, Scene, Vector3 } from 'three'
import { BrushField } from '../src/brush.js'
import { land } from '../src/coast.js'
import { grid, scenery, series } from '../src/geometry.js'
import { springThicket } from '../src/spring-thicket.js'
import { floorSample } from '../src/trail-floor.js'
import { course, stationAt, upperAt } from '../src/upper-course.js'
import { upperStones } from '../src/upper-stones.js'

const source = course.at(-1)
// The spring's part of the valley grid, including its diagonal seams.
const x = series(240.6, 248.6, 40), z = series(26, 71, 252).filter(v => v > 50 && v < 58)
const floorPatches = [{ x, z, points: grid(x, z, land).attributes.position }]
const rocks = []
upperStones({ floorPatches, meshes: {}, colliders: rocks, material() {}, batch() {}, flush() {} })

function survey(compact, brush) {
  const scene = new Scene()
  const env = scenery(scene, { multisample: { value: true } }, { meshes: {}, tex: {} }, {}, [...rocks], compact)
  springThicket({ ...env, floorPatches, brush }, () => 0, rocks)
  assert.deepEqual(env.colliders, rocks, 'soft shoots add no barriers to the channel')
  return scene.children
}

test('spring plants root on dry soil, clear the rock roof and yield across the body', () => {
  const brush = new BrushField()
  const meshes = survey(false, brush), compact = survey(true)
  const sites = [...brush.cells.values()].flat()
  const ledges = rocks.filter(o => Math.hypot(o.x - source.x, o.z - source.z) < 5)
  for (const { pivot } of brush.hinges.slice(1)) {
    const { x, y, z } = pivot
    const p = upperAt(x, z)
    assert(p.bank > 0 && y > p.level && p.s >= source.s - 3.048)
    assert(Math.abs(floorSample(floorPatches, x, z).y - y - .026) < 1e-6)
    assert(!ledges.some(o => o.shape.height(x, z) > y))
  }
  for (const [i, mesh] of meshes.entries()) {
    const { position, hinge } = mesh.geometry.attributes
    assert.deepEqual(position.array, compact[i].geometry.attributes.position.array)
    const slots = new Set()
    for (let j = 0; j < position.count; j++) {
      const x = position.getX(j), y = position.getY(j), z = position.getZ(j)
      assert(!ledges.some(o => o.shape.height(x, z) > y))
      slots.add(hinge.getW(j))
    }
    if (mesh.material.defines.STALK) continue
    assert(mesh.layers.isEnabled(1) && mesh.layers.isEnabled(2))
    const hit = sites.find(s => slots.has(s.hinge.id) &&
      Math.abs(upperAt(s.x, s.z).side) < .17 && s.y - source.level < 1.54)
    assert(hit, mesh.name)
    const hand = new Vector3(hit.x + .02, hit.y, hit.z)
    brush.step([{ a: hand, b: hand, radius: .05 }], 0)
    assert(hit.hinge.angle.length() > 0)
    for (let j = 1; j <= 90; j++) brush.step([], j / 30)
    assert.equal(hit.hinge.angle.length(), 0)
    brush.reset()
  }
  brush.dispose()
})

test('interlocking leaves break up the light while the spring remains visible beneath', t => {
  const meshes = survey(false).filter(m => !m.material.defines.STALK)
  const ray = new Raycaster()
  const up = new Vector3(0, 1, 0)
  const cover = [0, 0, 0]
  for (let i = 0; i < 18; i++) {
    const p = stationAt(source.s - 3.048 * (i + .5) / 18)
    for (let j = -3; j <= 3; j++) {
      const d = j * .28 * p.width
      ray.set(new Vector3(p.x - d * p.tz, p.level, p.z + d * p.tx), up)
      if (ray.intersectObjects(meshes).length) cover[Math.floor(i / 6)]++
    }
  }
  t.diagnostic('Overhead foliage intersections per 42 samples, starting at spring ' + cover)
  assert(cover.every(n => n > 16 && n < 42))
  assert(cover.reduce((sum, n) => sum + n) > 75)
  const p = stationAt(source.s - 3.048)
  const eye = new Vector3(p.x, p.level + 1.45, p.z)
  const toSpring = new Vector3(source.x, source.level + .07, source.z).sub(eye)
  ray.far = toSpring.length()
  ray.set(eye, toSpring.normalize())
  assert.equal(ray.intersectObjects(meshes).length, 0)
})
