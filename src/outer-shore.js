import { land } from './coast.js'
import { shoreWindow } from './wave-layout.js'

// The horizon grid has spans of up to 32 m. Keep the original coordinates
// and step from 12.5 cm to 37.5 cm before joining the original faces.
// A single long fan right at the wet edge would cut across an inlet.
// Snap to metres and leave a half metre on either side for substeps.
export const outerRadius = 9
function axis(size, at, centre, span, radius) {
  const low = centre - span / 2 - 0.5
  const high = centre + span / 2 + 0.5
  let first = 0
  while (first + 1 < size && at(first + 1) <= centre - radius) first++
  const values = [at(first)]
  const offsets = [0]
  for (let i = first; i + 1 < size && at(i) < centre + radius; i++) {
    const start = at(i)
    const end = at(i + 1)
    const n = Math.ceil((end - start) * 8)
    const step = (end - start) / n
    for (let j = 1; j < n; j++) {
      const value = start + step * j
      if (value < low - step || value > high + step) {
        if (Math.abs(value - centre) > radius + 3 * step || j % 3) continue
      }
      values.push(Math.fround(value))
    }
    offsets.push(values.length)
    values.push(end)
  }
  return { first, last: first + offsets.length - 1, offsets, values }
}

// Use only on the untrimmed outer sea. Replace whole grid squares and
// fan their immediate neighbours onto the same edge vertices. The rest
// of each selected tile (including its original diagonal) stays intact.
export function outerShore(points, columns, x, z) {
  // Where one axis is already fine, reserve space for the unchanged
  // neighbours in the same fixed buffer by narrowing only the apron.
  let u, v
  for (const radius of [outerRadius, 7, 6, 5, 4.25]) {
    u = axis(columns, (i) => points.getX(i), x, shoreWindow.width, radius)
    v = axis(points.count / columns, (j) => points.getZ(j * columns), z, shoreWindow.span, radius)
    if (u.values.length * v.values.length <= 12500) break
  }
  const xs = u.values,
    zs = v.values
  const w = xs.length,
    h = zs.length
  function touches({ min, max }) {
    return min.x <= xs[w - 1] && max.x >= xs[0] && min.z <= zs[h - 1] && max.z >= zs[0]
  }
  function build(geometry, source, selected, lookup, profile, capacity = geometry.attributes.position.count) {
    const pos = geometry.attributes.position,
      bed = geometry.attributes.bedProfile
    if (w < 2 || h < 2 || w * h >= capacity) return null
    let count = 0,
      end = 0
    const index = geometry.index.array
    for (const z of zs)
      for (const x of xs) {
        pos.setXYZ(count, x, 0, z)
        bed.setXYZ(count++, 0, land(x, z), 0)
      }
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const k = i + j * w
        const l = i ? k - 1 : k,
          r = i + 1 < w ? k + 1 : k
        const b = j ? k - w : k,
          t = j + 1 < h ? k + w : k
        bed.setX(k, (bed.getY(r) - bed.getY(l)) / (pos.getX(r) - pos.getX(l)))
        bed.setZ(k, (bed.getY(t) - bed.getY(b)) / (pos.getZ(t) - pos.getZ(b)))
        if (i && j) {
          triangle(k - w - 1, k - 1, k - w)
          triangle(k - 1, k, k - w)
        }
      }
    }
    for (let j = v.first; j <= v.last; j++)
      for (let i = u.first; i <= u.last; i++)
        lookup[i + j * columns] = 1 + u.offsets[i - u.first] + w * v.offsets[j - v.first]
    function triangle(a, b, c) {
      index[end++] = a
      index[end++] = b
      index[end++] = c
    }
    function copy(a) {
      if (lookup[a]) return lookup[a] - 1
      pos.copyAt(count, points, a)
      bed.copyAt(count, profile, a)
      lookup[a] = count + 1
      return count++
    }
    function join(a, b, c) {
      const step = Math.sign(b - a) * (Math.abs(b - a) < w ? 1 : w)
      for (let i = a; i !== b; i += step) triangle(i, i + step, c)
    }
    const inside = (id) => id < w * h
    for (const tile of selected) {
      for (let j = tile.start; j < tile.stop; j += 3) {
        if (count + 3 > capacity) return null
        const a = copy(source[j]),
          b = copy(source[j + 1]),
          c = copy(source[j + 2])
        if (inside(a) && inside(b) && inside(c)) continue
        if (inside(a) && inside(b)) join(a, b, c)
        else if (inside(b) && inside(c)) join(b, c, a)
        else if (inside(c) && inside(a)) join(c, a, b)
        else triangle(a, b, c)
        if (end > index.length) return null
      }
    }
    return { count, end }
  }
  return { touches, build }
}
