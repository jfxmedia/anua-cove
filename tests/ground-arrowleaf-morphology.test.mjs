import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import { Vector3 } from 'three'
import { connectedParts } from '../src/fronds.js'
import { aroid } from '../src/trail-plants.js'

function trianglesOf(model, part) {
  const belongs = new Set(part)
  const all = model.index.array
  const triangles = []
  for (let i = 0; i < all.length; i += 3)
    if (belongs.has(all[i])) triangles.push([all[i], all[i + 1], all[i + 2]])
  return triangles
}

test('both basal lobes have their own folded rib and no sheet across the open sinus', () => {
  const shapes = new Set()
  for (let variant = 0; variant < 4; variant++) {
    const model = aroid(false, variant)
    const { position, uv, breeze } = model.attributes
    assert.deepEqual(position.array, aroid(false, variant).attributes.position.array)
    const point = (k) => new Vector3().fromBufferAttribute(position, k)
    for (const blade of connectedParts(model).filter((part) => part.some((k) => uv.getX(k) > 0.1))) {
      const basal = blade.filter((k) => uv.getY(k) < 0.01).sort((a, b) => uv.getX(a) - uv.getX(b))
      assert.equal(basal.length, 6)
      const triangles = trianglesOf(model, blade)
      for (const face of triangles) {
        assert(!face.includes(basal[2]) || !face.includes(basal[3]))
        const [a, b, c] = face.map(point)
        assert(b.sub(a).cross(c.sub(a)).lengthSq() > 1e-14)
      }
      for (const [outer, rib, inner] of [basal.slice(0, 3), basal.slice(3)]) {
        const a = point(outer), line = point(inner).sub(a).normalize()
        const nonplanar = point(rib).sub(a).cross(line).length()
        assert(nonplanar > 0.016, 'rib should bend the lobe out of its flat chord')
        assert(breeze.getX(rib) > 0.4)
      }
      const joint = blade.find((k) => uv.getX(k) === 526 / 1024 && uv.getY(k) === 394 / 1024)
      assert(Math.abs(breeze.getX(joint) - 0.19) < 1e-6)
      assert.equal(triangles.length, 48, 'unchanged triangle budget per blade')
    }
    shapes.add(position.array.slice(0, 75).join(','))
  }
  assert.equal(shapes.size, 4)
})

test('tight arrowleaf strips retain the visible scan without drawing the old full rectangle', async () => {
  const model = aroid(false, 0)
  const uv = model.attributes.uv
  const blade = connectedParts(model).find((part) => part.some((k) => uv.getX(k) > 0.1))
  const { data, info } = await sharp('public/assets/quequeste.webp').ensureAlpha().raw()
    .toBuffer({ resolveWithObject: true })
  const {width, height} = info
  const masks = new Uint8Array(width * height)
  for (const face of trianglesOf(model, blade)) {
    const pts = face.map((k) => [uv.getX(k) * width, uv.getY(k) * height])
    const ymin = Math.min(...pts.map((p) => p[1])), ymax = Math.max(...pts.map((p) => p[1]))
    for (let y = Math.ceil(ymin - 0.5); y + 0.5 < ymax; y++) {
      const xs = []
      for (let i = 0; i < 3; i++) {
        const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % 3]
        if (y + 0.5 >= Math.min(y0, y1) && y + 0.5 < Math.max(y0, y1))
          xs.push(x0 + ((y + 0.5 - y0) * (x1 - x0)) / (y1 - y0))
      }
      if (xs.length !== 2) continue
      const first = Math.ceil(Math.min(...xs) - 0.5)
      const last = Math.floor(Math.max(...xs) - 0.5)
      masks.fill(1, y * width + first, y * width + last + 1)
    }
  }
  let clipped = 0, drawn = 0
  for (let y = 0; y < height; y++) for (let x = 34; x < width; x++) {
    const i = y * width + x // Exclude the separate petiole strip to the left.
    drawn += masks[i]
    if (!masks[i] && data[i * 4 + 3] >= 99) clipped++
  }
  assert.equal(clipped, 0)
  assert(drawn < width * height * 0.75)
})
