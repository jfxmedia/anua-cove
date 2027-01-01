import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import { Vector3 } from 'three'
import { foliageBed } from '../src/botany.js'
import { mats } from '../src/island.js'
import { bananas } from '../src/musa.js'
import { heliconia } from '../src/trail-plants.js'
import { makeSurface } from '../src/surfaces.js'
import { compile } from '../tools/gpu-shaders.mjs'

test('fruit skins sample an opaque green strip without passing light like a banana leaf', async () => {
  let geo
  bananas({
    colliders: [],
    brush: { register: () => 1, sample() {} },
    material() {},
    add(g) { geo = g; return {} },
  })
  const { uv, shade, hinge } = geo.attributes
  const read = id => sharp('public/assets/' + id + '.webp').raw().toBuffer({ resolveWithObject: true })
  const color = await read('musa'), normal = await read('musa-n')
  const { width, height } = color.info
  assert.equal(color.info.channels, 4)
  assert.equal(normal.info.channels, 4)
  let peel = 0, green = 0
  for (let i = 0; i < uv.count; i++) {
    if (hinge.getW(i)) continue
    // All fixed tubes use the solid panel. Identify the peel by its tint,
    // which survives the common longitudinal shading and dark tip.
    const u = uv.getX(i), v = uv.getY(i)
    assert(u > .75 && u < 1)
    if (Math.abs(shade.getX(i) / shade.getY(i) - .57 / 1.06) > .001) continue
    assert(v > .63 && v < .94)
    const k = 4 * (Math.floor(u * width) + Math.floor(v * height) * width)
    assert.equal(color.data[k + 3], 255)
    assert.equal(normal.data[k + 3], 64)
    if (color.data[k + 1] ** 2 * shade.getY(i) > color.data[k] ** 2 * shade.getX(i)) green++
    peel++
  }
  assert.equal(peel, mats.filter(row => row[6]).length * 50 * 36)
  assert(green > .95 * peel)
})

test('the fern and heliconia model their upper surfaces with opposite triangle winding', () => {
  let fern
  const bed = foliageBed({ material() {}, add(g) { fern = g; return { userData: {} } } })
  bed.leaf(new Vector3(), 'mature', 0, .3, .06, 0, 0, [1, 1, 1], { fold: 0 })
  bed.finish('frond', 5, true)
  const frond = fern.attributes
  for (let i = 0; i < frond.normal.count; i++) {
    assert(frond.uv.getX(i) < .25 && frond.uv.getY(i) < .5)
    assert(frond.normal.getY(i) > .99)
  }
  const { uv, normal } = heliconia(0).attributes
  let sum = 0, count = 0
  for (let i = 0; i < normal.count; i++) if (uv.getX(i) < .5) {
    sum += normal.getY(i)
    count++
  }
  assert(sum / count < -.5)
})

test('fern and air plant detail shares a lit pass with one scan and no additional texture reads', () => {
  const m = makeSurface({ multisample: { value: false } }, { 'epiphyte-n': {} },
    'epiphyte', ['FOLIAGE', 'DOUBLE', 'LOCAL_COLOR', 'FLEX'])
  const lit = compile({ defines: m.defines, vert: m.vertexShader, frag: m.fragmentShader })
  for (const name of ['normalTex', 'leafWater', 'albedo']) {
    const sample = new RegExp('textureSample\\w*\\(img_' + name + ',', 'g')
    assert.equal(lit.fragment.match(sample)?.length, 1, name)
  }
  // The fourth aligned block lets fern glints follow the water even
  // when the paused camera inspects a different part of the island.
  assert(lit.slots * 16 <= 1024)
  assert(lit.uniforms.some(u => u.name === 'fallSpray' && u.count === 3))
  assert.match(lit.fragment, /sori/)
  assert.match(lit.fragment, /scales/)
})
