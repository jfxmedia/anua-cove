import assert from 'node:assert/strict'
import test from 'node:test'
import { Float32BufferAttribute, Quaternion, Vector3 } from 'three'
import { rosettes } from '../src/understory.js'
import { bananas } from '../src/musa.js'
import { flutter } from '../src/leaf-wind.js'
import { bindLeaves, intersectLeaf, leafTear, poseLeaf, sampleLeaf } from '../src/leaf-surface.js'

const dry = { x: 0, y: 0 }
const brush = {
  hinges: [null],
  register(x, y, z) {
    return this.hinges.push({ pivot: new Vector3(x, y, z), rotation: new Quaternion() }) - 1
  },
  sample() {},
}
const indices = new Map()
const env = {
  brush, colliders: [], material() {}, swash: { brush() {} },
  add(g) {
    indices.set(g.attributes.position, g.index.array)
    return {}
  },
}
const tips = []
bananas(env)
rosettes(env, tips)
const { leaves } = env
const small = leaves.find(l => l.type === 0 && l.length < .15)
const large = leaves.find(l => l.type === 1 && l.steps === 20)
const banana = leaves.find(l => l.type === 4 && l.rows[l.steps - 1] >= l.steps)

test('garden surfaces keep their hinge, measured size and mesh indices', () => {
  assert.equal(leaves.length, new Set(leaves.map(l => l.id)).size)
  assert(small && large && banana)
  for (const l of leaves) {
    assert(l.id > 0 && l.width > 0 && l.length > 0 && l.radius > 0)
    assert(Number.isFinite(l.floor))
  }
  for (const tip of tips) {
    const l = leaves.find(l => l.id === tip.id)
    const k = l.begin + l.steps * (l.spans + 1) + l.spans / 2
    const p = new Vector3().fromBufferAttribute(l.position, k)
    assert(p.distanceTo(tip) < .00001)
  }
  for (const l of [small, large, banana]) {
    const index = indices.get(l.position)
    const start = index.indexOf(l.begin)
    assert(start >= 0)
    const t = .742
    poseLeaf(l, brush, t, dry)
    // Sample both sides of the actual indexed diagonal, including each bank of a tear.
    for (let j = 0; j < l.steps; j++) {
      for (const triangle of [0, 1]) {
        const p = new Vector3()
        for (let i = 0; i < 3; i++) {
          const k = index[start + 6 * (j * l.spans + 1) + 3 * triangle + i]
          const v = new Vector3().fromBufferAttribute(l.position, k)
          let pulse = l.breeze.getX(k) * flutter(l.id, v.x, v.z, t)
          if (l.rows) pulse *= 1.8 + .65 * Math.sin(6 * l.uv.getY(k) - 4.2 * t + l.id)
          p.addScaledVector(v, 1 / 3).addScaledVector(new Vector3(.76, .63, .27), pulse / 3)
        }
        const x = (1 + triangle) / 3
        const y = l.rows ? x : 1 - x
        const sampled = sampleLeaf(l, (1 + x) / l.spans, (j + y) / l.steps, new Vector3())
        assert(p.distanceTo(sampled) < 1e-7)
      }
    }
  }
})

test('a swept segment hits the posed triangle and recovers its UV across blade sizes', () => {
  const p = new Vector3(), du = new Vector3(), dv = new Vector3(), normal = new Vector3()
  for (const l of [small, large, banana]) {
    const hinge = brush.hinges[l.id]
    hinge.rotation.setFromAxisAngle(new Vector3(0, 0, 1), .52)
    poseLeaf(l, brush, 3, dry)
    const u = .613, v = .724
    sampleLeaf(l, u, v, p, du, dv)
    assert.equal(l.pose.points.filter(p => p.stamp === l.pose.stamp).length, 3)
    normal.crossVectors(du, dv).normalize()
    const from = p.clone().addScaledVector(normal, .003)
    const to = p.clone().addScaledVector(normal, -.007)
    const hit = {}
    assert(intersectLeaf(l, from, to, hit))
    assert(Math.abs(hit.fraction - .3) < 1e-7)
    assert(Math.abs(hit.u - u) < 1e-7 && Math.abs(hit.v - v) < 1e-7)
    assert(!intersectLeaf(l, from, from, hit))
    assert(!intersectLeaf(l, from, p.clone().addScaledVector(normal, .001), hit))
    assert(intersectLeaf(l, to, from, hit))
    assert(Math.abs(hit.fraction - .7) < 1e-7)
    hinge.rotation.identity()
    poseLeaf(l, brush, 3, dry)
    assert(sampleLeaf(l, u, v, new Vector3()).distanceTo(p) > .01)
  }
})

test('beads shed at a split banana margin and stay attached over the intact rib', () => {
  poseLeaf(banana, brush, .5, dry)
  assert(!leafTear(banana, .5, 0, 1))
  assert(!leafTear(large, 0, .1, .9))
  const split = banana.rows.findIndex((r, i) => i && r > banana.rows[i - 1] + 1)
  const v = split / banana.steps, near = v - .0001, far = v + .0001
  const edge = leafTear(banana, 0, near, far) ? 0 : 1
  assert.equal(leafTear(banana, 1 - edge, near, far), 0)
  assert(leafTear(banana, edge, near, far) < v && leafTear(banana, edge, near, far) > near)
  assert(leafTear(banana, edge, far, near) > v && leafTear(banana, edge, far, near) < far)
})

test('a long fall hits the first fold even when the mesh stores the lower fold first', () => {
  const leaf = { id: 0, begin: 0, steps: 2, spans: 2 }
  const position = []
  for (const [y, z] of [[0, 0], [0, 1], [1, 0]]) {
    for (const x of [0, .5, 1]) position.push(x, y, z)
  }
  bindLeaves({}, { attributes: {
    position: new Float32BufferAttribute(position, 3),
    breeze: new Float32BufferAttribute(new Float32Array(9), 1),
  } }, [leaf])
  poseLeaf(leaf, brush, 0, dry)
  const from = new Vector3(.5, 1, .5), to = new Vector3(.5, -1, .5), hit = {}
  assert(intersectLeaf(leaf, from, to, hit))
  assert.equal(hit.fraction, .25)
  assert.equal(hit.v, .75)
  from.x = to.x = 1.001
  assert(!intersectLeaf(leaf, from, to, hit))
})

test('a changing water load invalidates cached points even at the same time', () => {
  const l = small, rain = { x: 1, y: 1 }
  const wet = { ...brush, leafRain: {
    version: 0, live: () => true, bend(id, wind) { return this.version * wind * .01 },
  } }
  function tip() {
    poseLeaf(l, wet, .8, rain)
    return sampleLeaf(l, .5, 1, new Vector3())
  }
  const rest = tip()
  wet.leafRain.version++
  const loaded = tip()
  assert(Math.abs(rest.y - loaded.y - .01) < 1e-7)
  assert(loaded.equals(tip()))
  wet.leafRain.version--
  assert(rest.equals(tip()))
})
