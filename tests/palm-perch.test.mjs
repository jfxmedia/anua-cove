import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { placements, rng } from '../src/coast.js'
import { palmPerches } from '../src/palm-perch.js'
import { coconut } from '../src/palms.js'
import { birdHabitat } from '../src/shore-bird.js'
import { palms } from '../src/vegetation.js'

test('collecting palm perches preserves the planted geometry and the next planting draw', () => {
  function build(onRib) {
    const g = { P: [], U: [], C: [], B: [], I: [] }
    const random = rng(827)
    coconut(g, -7, 9, 8, 4.3, true, false, random, false, onRib)
    return { g, next: random() }
  }
  const sites = []
  const attached = build(palmPerches(sites, { x: -7, y: 9, z: 8 }))
  assert(sites.length)
  assert.deepEqual(attached, build())
})

// Locate the actual rendered edge by its midpoint, independent of the
// generator's row size, then evaluate the FROND motion at the vertices.
function edgeAt(crowns, site) {
  for (const {
    index,
    attributes: { position, breeze },
  } of crowns) {
    for (let i = 0; i < index.count; i++) {
      const a = index.getX(i)
      const b = index.getX(i % 3 === 2 ? i - 2 : i + 1)
      if (
        (position.getX(a) + position.getX(b)) / 2 !== site.x ||
        (position.getY(a) + position.getY(b)) / 2 !== site.y ||
        (position.getZ(a) + position.getZ(b)) / 2 !== site.z
      )
        continue
      return [a, b]
        .sort((x, y) => x - y)
        .map((j) => ({ p: new Vector3().fromBufferAttribute(position, j), bend: breeze.getX(j) }))
    }
  }
  assert.fail('No coconut edge supports the perch')
}

function displace({ p, bend }, t) {
  const { x, y, z } = p
  const { sin } = Math
  const gust = 0.48 + 0.26 * sin(0.57 * t - 0.21 * z) + 0.18 * sin(0.93 * t + 0.37 * x)
  const wave = sin(0.63 * x + 0.39 * z - 1.52 * t) + 0.47 * sin(2.49 * t + 0.95 * z + y)
  return p
    .clone()
    .addScaledVector(new Vector3(0.138, 0.18, 0.082), wave * gust * bend)
    .addScaledVector(new Vector3(0, 0.056, 0.009), sin(t * 4.6 + x * 3.8 + y) * gust * bend)
}

test('western palm sites stay on the wind-bent rib, including contact under both feet', () => {
  const crowns = []
  const env = {
    colliders: [],
    compact: false,
    material() {},
    swash: { brush() {} },
    add(g) {
      if (g.attributes.breeze) crowns.push(g)
      return {}
    },
  }
  palms(env, placements().palms.slice(0, 9), rng(778), [], [])
  const sites = birdHabitat(env.colliders, env.birdPerches).perches
  assert(new Set(sites.map((p) => p.crown)).size >= 2)
  assert(sites.some((p) => p.y > 11.5))
  for (const crown of new Set(sites.map((p) => p.crown))) {
    const levels = sites.filter((p) => p.crown === crown).map((p) => p.y)
    assert(Math.max(...levels) - Math.min(...levels) > 1.4)
  }
  for (const site of sites) {
    assert.equal(site.type, 'palm')
    assert(site.y > 8 && site.radius > 0.01)
    const edge = edgeAt(crowns, site)
    const ys = []
    for (let frame = 0; frame < 240; frame++) {
      const t = frame / 8
      const [a, b] = edge.map((v) => displace(v, t))
      const q = site.sample(t)
      assert(Math.hypot(q.x + 4.25, q.z - 2.25) < 6.8)
      const span = Math.hypot(b.x - a.x, b.z - a.z)
      for (const dx of [-0.014, 0.014]) {
        const foot = new Vector3(
          q.x + dx * Math.cos(q.yaw),
          q.y - dx * q.slope,
          q.z - dx * Math.sin(q.yaw),
        )
        assert(foot.distanceTo(a.clone().lerp(b, 0.5 - dx / span)) < 1e-6)
      }
      ys.push(q.y)
    }
    assert(Math.max(...ys) - Math.min(...ys) > 0.04)
  }
})
