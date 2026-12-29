import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { placements, rng } from '../src/coast.js'
import { gust, palmPerches } from '../src/palm-perch.js'
import { coconut } from '../src/palms.js'
import { palms } from '../src/vegetation.js'

test('the bird sees both panel and hanging fronds without changing planting or blade geometry', () => {
  const crown = { x: -7, y: 9, z: 8 }
  const sites = [],
    parts = []
  function build(onFrond) {
    const g = { P: [], U: [], I: [], C: [], B: [] }
    const random = rng(827)
    coconut(g, crown.x, crown.y, crown.z, 4.3, true, false, random, false, onFrond)
    return { g, next: random() }
  }
  const dry = new Set()
  const record = palmPerches(sites, crown, parts)
  const captured = build((g, first, stride, steps, frond, dead, pairs) => {
    if (dead) dry.add(frond)
    record(g, first, stride, steps, frond, dead, pairs)
  })
  assert.deepEqual(captured, build())
  const { P, B } = captured.g
  // Every support, including a dry blade, retains the actual position
  // and bend attribute of a rendered vertex.
  const key = (x, y, z, bend) => [x, y, z, bend].join('/')
  const vertices = new Set()
  for (let i = 0; i < B.length; i++) {
    const id = key(...P.slice(3 * i, 3 * i + 3).map(Math.fround), Math.fround(B[i]))
    vertices.add(id)
  }
  const ribs = parts.filter((p) => p.kind === 'rib')
  const blades = parts.filter((p) => p.kind === 'leaf')
  assert.equal(new Set(ribs.map((p) => p.frond)).size, 23)
  assert.equal(new Set(blades.map((p) => p.frond)).size, 23)
  for (const { a, b, c, crown: owner } of parts) {
    assert.equal(owner, crown)
    for (const v of c ? [a, b, c] : [a, b]) {
      const id = key(v.x, v.y, v.z, v.bend)
      assert(vertices.has(id))
    }
  }
  assert(dry.size > 0 && sites.length > 0)
  for (const id of dry) {
    assert(blades.some((p) => p.frond === id))
    assert(!sites.some((p) => p.frond === id))
  }
  assert(blades.some((p) => Math.max(p.a.bend, p.b.bend, p.c.bend) > 1))
  assert(blades.every((p) => p.a !== p.b && p.b !== p.c && p.c !== p.a))
  const shared = new Set(ribs.flatMap((p) => [p.a, p.b]))
  assert(blades.some((p) => shared.has(p.a)))
})

test('the supporting frond and both perch endpoints follow the same wind at simulation time', () => {
  const env = {
    colliders: [],
    compact: false,
    material() {},
    swash: { brush() {} },
    add() {
      return {}
    },
  }
  palms(env, placements().palms.slice(0, 2), rng(778), [], [])
  assert(env.birdPerches.length > 0)
  const a = new Vector3(),
    b = new Vector3()
  for (const site of env.birdPerches) {
    const rib = env.birdCanopy.find(
      (p) =>
        p.kind === 'rib' &&
        p.crown === site.crown &&
        p.frond === site.frond &&
        (p.a.x + p.b.x) / 2 === site.x &&
        (p.a.z + p.b.z) / 2 === site.z,
    )
    assert(rib)
    assert.equal(rib.radius, site.radius)
    for (const t of [0, 1.23, 5.04, 411.6]) {
      const support = site.sample(t)
      assert.equal(gust(rib.a, t, a), a)
      gust(rib.b, t, b)
      assert(a.lerp(b, 0.5).distanceTo(support) < 1e-6)
    }
  }
})
