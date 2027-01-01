import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene, Vector3 } from 'three'
import { BrushField } from '../src/brush.js'
import { land, rng } from '../src/coast.js'
import { bankSite } from '../src/creek-site.js'
import { crownClosure, crownCover } from '../src/crown-cover.js'
import { matureStands } from '../src/eastern-forest.js'
import { canopySurvey } from '../src/forest-habitat.js'
import { scenery } from '../src/geometry.js'
import { mats } from '../src/island.js'
import { trumpetTrees } from '../src/tree-sites.js'
import { course, upperAt } from '../src/upper-course.js'
import { upperFlora } from '../src/upper-flora.js'
import { upperStones } from '../src/upper-stones.js'

const rocks = []
upperStones({ meshes: {}, colliders: rocks, batch() {}, material() {}, flush() {} })
const trees = []
for (const site of matureStands(rng(70427), rng(79251), [])) {
  const radius = 0.42 * Math.max(site.sx, site.sz)
  const [x, z] = bankSite(site.x, site.z, 0.88, radius, rocks)
  trees.push({ x, z, sx: site.sx, sz: site.sz, radius, height: site.height })
}

test('Pachira shade the cuts but leave more sky above broad scour pools', t => {
  const { stamp, texture } = crownCover()
  for (const { x, z, height, radius } of trees) {
    const bank = upperAt(x, z)
    if (bank) assert(bank.bank >= 0.88)
    stamp(x, z, land(x, z) + height, radius)
  }
  const lightAt = canopySurvey(trees)
  let pioneers = 0
  for (const [x, z, h, angle] of trumpetTrees) {
    const p = upperAt(x, z)
    if (!p) continue
    assert(p.bank > 1 && p.width > 0.75 && lightAt(x, z) > 0.28)
    assert(land(x, z) > p.level && rocks.every(o => o.shape.height(x, z) < land(x, z)))
    stamp(x + 0.12 * h * Math.cos(angle), z + 0.12 * h * Math.sin(angle), land(x, z) + h, h * 0.25)
    pioneers++
  }
  assert(pioneers >= 3)
  const stems = []
  for (const [, x, z, , a] of mats) {
    const p = upperAt(x, z)
    if (!p) continue
    assert(p.bank >= 1.5)
    const u = x + 0.62 * Math.cos(a + 1.3), v = z + 0.62 * Math.sin(a + 1.3)
    const daughter = upperAt(u, v)
    assert(!daughter || daughter.bank > 0.5)
    for (const [X, Z] of [[x, z], [u, v]]) {
      assert(stems.every(([s, t]) => Math.hypot(s - X, t - Z) > 0.5))
      stems.push([X, Z])
    }
  }
  const measured = course.filter(p => p.x > 45)
  const shade = rows => rows.reduce((sum, p) =>
    sum + crownClosure(texture, p.x, p.level, p.z), 0) / rows.length
  const narrow = shade(measured.filter(p => p.width < 0.65))
  const broad = shade(measured.filter(p => p.width > 0.95))
  texture.dispose()
  t.diagnostic(JSON.stringify({ narrow, broad }))
  assert(narrow > 0.55 && broad < narrow - 0.15)
})

test('gaps favour tall colonies, rocks exclude roots and disturbed fronds recover', () => {
  const world = new Scene()
  const env = scenery(world, { multisample: { value: true } }, { meshes: {}, tex: {} }, {}, rocks, false)
  const brush = env.brush = new BrushField()
  function survey(light, compact, bind = false) {
    const plants = []
    const collect = { ...env, compact, batch(...args) {
      const [id, , x, y, z] = args
      plants.push([id, x, y, z])
      if (bind) env.batch(...args)
    } }
    if (!bind) {
      collect.brush = null
      collect.add = () => ({ userData: {} })
    }
    upperFlora(collect, light)
    upperFlora(collect, light, { shrub() {} })
    return plants
  }
  const light = canopySurvey(trees)
  const plants = survey(light, false, true)
  env.flush(26)
  assert.deepEqual(survey(light, true), plants)
  const heliconias = roots => roots.filter(([id]) => id.startsWith('heliconia')).length
  assert(heliconias(plants) > 0 && heliconias(plants) < plants.length)
  assert.equal(heliconias(survey(() => 0, false)), 0)
  assert(heliconias(survey(() => 1, false)) > heliconias(plants))
  for (const [, x, y, z] of plants) {
    const p = upperAt(x, z)
    assert(p.bank >= 0.47 && y > p.level && Math.abs(land(x, z) - y - 0.034) < 1e-6)
    assert(!rocks.some(o => o.shape.height(x, z) > y + 0.034))
  }
  const fern = world.getObjectByName('Upper creek banks').geometry.attributes.hinge
  const slot = Array.from({ length: fern.count }, (_, i) => fern.getW(i)).find(Boolean)
  const contact = [...brush.cells.values()].flat().find(s => s.hinge.id === slot)
  const hand = new Vector3(contact.x + 0.02, contact.y, contact.z)
  brush.step([{ a: hand, b: hand, radius: 0.05 }], 0)
  assert(contact.hinge.angle.length() > 0)
  for (let i = 1; i <= 90; i++) brush.step([], i / 30)
  assert.equal(contact.hinge.angle.length(), 0)
  brush.dispose()
})
