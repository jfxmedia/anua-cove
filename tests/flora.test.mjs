import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import sharp from 'sharp'
import { coconut } from '../src/palms.js'
import { pachira } from '../src/pachira.js'
import { rng } from '../src/coast.js'

async function mesh(id) {
  const data = await readFile('public/assets/' + id + '.glb')
  return (
    await new GLTFLoader().parseAsync(
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
      '',
    )
  ).scene.children[0].geometry
}

test('Coconut crown wind is anchored and triangles stay on their material panel', () => {
  const g = { P: [], U: [], B: [], I: [], C: [] }
  coconut(g, 4, 7, -1, 3.7, true, false, rng(827), false)
  assert.equal(g.P.length, g.C.length)
  assert.equal(g.U.length, 2 * g.B.length)
  assert.equal(g.P.length, 3 * g.B.length)
  assert(g.P.every(Number.isFinite))
  const panel = (j) => {
    const u = g.U[j * 2]
    return u < 0.75 ? Math.floor(u / 0.375) : u < 0.875 ? 2 + Math.floor((u - 0.75) * 16) : 4
  }
  const types = new Set()
  for (let i = 0; i < g.I.length; i += 3) {
    const k = g.I[i],
      id = panel(k)
    types.add(id)
    assert.equal(id, panel(g.I[i + 1]))
    assert.equal(id, panel(g.I[i + 2]))
    // The husk panel also wraps moving ribs. Only their base is fixed.
    if ((id === 4 && g.U[2 * k + 1] <= 0.04) || g.U[2 * k + 1] < 0.002) assert.equal(g.B[k], 0)
  }
  assert.equal(types.size, 5)
  assert(g.B.some((v) => v > 0.95))
  assert(g.I.length / 3 < 7000)
})

test('New shoots are fixed to real wood vertices at both tree detail levels', async () => {
  const guide = await mesh('leaves-lo')
  for (const suffix of ['', '-lo']) {
    const wood = await mesh('tree' + suffix),
      g = pachira(guide, wood, !suffix)
    const { position: p, breeze: b, uv } = g.attributes
    const key = (v, i) => [v.getX(i), v.getY(i), v.getZ(i)].join(',')
    const v = wood.attributes.position
    const bark = new Set(Array.from({ length: v.count }, (_, i) => key(v, i)))
    const panels = new Set()
    let anchors = 0
    assert(g.index.count / 3 <= (suffix ? 790 : 3661))
    for (let i = 0; i < p.count; i++) {
      const x = uv.getX(i) * 2,
        y = uv.getY(i) * 2
      panels.add(Math.floor(x) + 2 * Math.floor(y))
      if (b.getX(i) === 0 && Math.abs((x % 1) - 0.5) < 1e-5) {
        assert(bark.has(key(p, i)))
        anchors++
      }
    }
    assert(anchors >= 70)
    assert.equal(panels.size, 4)
  }
})

test('Parlor and coconut fronds resolve distinct pinnae on each atlas half', async () => {
  for (const [id, columns, lo, hi] of [
    ['frond', [300, 1800], 20, 75],
    ['parlor', [240, 1800], 5, 14],
  ]) {
    const { data, info } = await sharp('public/assets/' + id + '.webp')
      .raw()
      .toBuffer({ resolveWithObject: true })
    for (const column of columns) {
      let hits = 0,
        inside = false
      for (let y = 0; y < info.height; y++) {
        const cover = data[4 * (column + info.width * y) + 3] > 110
        if (cover && !inside) hits++
        inside = cover
      }
      assert(hits >= lo && hits <= hi, id + ' coverage runs ' + hits)
    }
  }
})
