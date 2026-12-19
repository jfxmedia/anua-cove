import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import * as T from 'three'
import { connectedParts, fronds } from '../src/fronds.js'
import { aroid, fernBrake, heliconia, litter } from '../src/trail-plants.js'

async function opacity(name) {
  const { data, info } = await sharp('public/assets/' + name + '.webp')
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return (u, v) => {
    const x = Math.floor(info.width * u)
    const y = Math.floor(info.height * v)
    return data[4 * (info.width * y + x) + 3]
  }
}

test('each petiole reaches solid leaf tissue and shares one contact pivot with its blade', async () => {
  for (const [name, generate] of [
    ['quequeste', (i) => aroid(false, i)],
    ['monstera', (i) => aroid(true, i)],
    ['musa', heliconia],
  ]) {
    const alpha = await opacity(name)
    for (let i = 0; i < 4; i++) {
      const model = generate(i)
      const { position, uv } = model.attributes
      const parts = connectedParts(model).sort((a, b) => Math.min(...a) - Math.min(...b))
      const count = name === 'monstera' ? 1 : name === 'musa' ? 7 : 4 + i
      assert.equal(parts.length, count * 2)
      const copy = model.clone()
      fronds(model, { geometry: copy, count: 1 }, name, {})
      const { hinge } = copy.attributes
      for (let j = 0; j < count; j++) {
        const stalk = parts[2 * j],
          blade = parts[2 * j + 1]
        const ring = stalk.slice(-5)
        const point = (k) => new T.Vector3().fromBufferAttribute(position, k)
        const tip = ring.reduce((p, k) => p.add(point(k)), new T.Vector3()).divideScalar(ring.length)
        const joint = blade.find((k) => tip.distanceTo(point(k)) < 1e-6)
        assert.notEqual(joint, undefined, name)
        assert(alpha(uv.getX(joint), uv.getY(joint)) > 200, name)
        for (const k of [...stalk, ...blade]) assert.equal(hinge.getW(k), j)
        if (name === 'musa') {
          for (const k of ring) assert.equal(uv.getY(k), uv.getY(joint))
          assert(stalk.every((k) => uv.getX(k) > 0.75))
          assert(blade.every((k) => uv.getX(k) < 0.5))
        }
      }
    }
  }
})

test('fern margins stay clear of opaque pinnae all the way around the scanned frond', async () => {
  const alpha = await opacity('fern')
  const scanned = new Set()
  for (let variant = 0; variant < 3; variant++) {
    const model = fernBrake(variant)
    const { uv } = model.attributes
    for (const part of connectedParts(model)) {
      const start = Math.min(...part)
      const base = uv.getY(start)
      if (scanned.has(base)) continue
      scanned.add(base)
      // Follow all four sides, including the short edge over the tip.
      const path = [0, 2, 4, 6, 7, 5, 3, 1, 0]
      for (let i = 1; i < path.length; i++) {
        const a = start + path[i - 1],
          b = start + path[i]
        for (let j = 0; j <= 512; j++) {
          const t = j / 512
          const u = (1 - t) * uv.getX(a) + t * uv.getX(b)
          const v = (1 - t) * uv.getY(a) + t * uv.getY(b)
          assert(alpha(u, v) < 99)
        }
      }
    }
  }
  assert.equal(scanned.size, 5)
})

test('grass blades end in single points to offset the extra span in each fern', () => {
  for (let i = 0; i < 4; i++) {
    const model = litter('grass', i)
    const { breeze } = model.attributes
    for (const blade of connectedParts(model))
      assert.equal(blade.filter((k) => breeze.getX(k) > 0.83).length, 1)
  }
})
