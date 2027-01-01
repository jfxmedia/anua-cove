import * as T from 'three'

// Scale factor at the onset of mature growth and remaining expansion.
// The source clumps stand 0.50 m (Anthurium), 0.42 m (Goeppertia)
// and 0.43 m (fern). The taller arrowleaf and heliconia grow in gaps.
const growth = {
  arum: [1.03, 0.23],
  calathea: [1.44, 0.34],
  fern: [1.58, 0.41],
  quequeste: [1.68, 0.53],
  heliconia: [1.6, 0.48],
}

// Keep the scanned roots and every independent blade pivot. Different
// amounts of light and lateral space produce taller or spreading clumps.
// The same instance transform feeds contact samples and rendered normals.
export function plantSize(id, x, z, h) {
  const spread = Math.sin(x * 4.66 + z * 1.92)
  const width = Math.sin(z * 7.18 - x * 0.372)
  const [mature, extra] = growth[id] ?? growth.fern
  const size = h <= mature ? h : mature + extra * Math.tanh((h - mature) / extra)
  return [
    size * (1 + 0.145 * spread),
    size * (1 - 0.116 * spread + 0.07 * width),
    size * (1 + 0.13 * width),
  ]
}

// Label connected triangles once per scan. The simplified models retain
// their frond boundaries. In the calathea each blade is a separate shell
// from the petiole, so pair them at their closest seam before labeling.
export function connectedParts(geo) {
  const all = Array.from({ length: geo.attributes.position.count }, (_, i) => i)
  const parent = all.slice()
  function root(i) {
    while (parent[i] !== i) i = parent[i]
    return i
  }
  const a = geo.index.array
  for (let i = 0; i < a.length; i += 3) {
    parent[root(a[i + 1])] = root(a[i])
    parent[root(a[i + 2])] = root(a[i])
  }
  return Object.values(Object.groupBy(all, root))
}
function groups(geo, points, id) {
  if (id === 'bloom') return [points.map((_, i) => i)]
  // Authored stalks and blades use separate texture panels but share a pivot.
  const starts = geo.userData.frondStarts
  if (starts)
    return starts.map((first, i) => {
      const stop = starts[i + 1] ?? points.length
      return Array.from({ length: stop - first }, (_, j) => first + j)
    })
  const parts = connectedParts(geo)
  if (id !== 'calathea') return parts
  const bases = parts.filter((part) => part.some((i) => points[i].y < 0.025))
  const pairs = []
  for (const leaf of parts) {
    if (bases.includes(leaf)) continue
    for (const base of bases) {
      let d = Infinity
      for (const i of base) for (const j of leaf) d = Math.min(d, points[i].distanceToSquared(points[j]))
      pairs.push({ base, leaf, d })
    }
  }
  const assigned = new Set()
  for (const { base, leaf } of pairs.sort((a, b) => a.d - b.d)) {
    if (assigned.has(base) || assigned.has(leaf)) continue
    base.push(...leaf)
    assigned.add(leaf)
    assigned.add(base)
  }
  return parts.filter((part) => bases.includes(part) || !assigned.has(part))
}

// Farthest-point sampling covers both the stem and the blade edges.
// Retain at most seven contact sites per frond, independent of LOD.
function sites(indices, points, pivot) {
  const sample = [pivot]
  while (sample.length < 8) {
    let furthest,
      best = 0.045 ** 2
    for (const i of indices) {
      const pos = points[i]
      let d = Infinity
      for (const q of sample) d = Math.min(d, q.distanceToSquared(pos))
      if (d > best) {
        best = d
        furthest = pos
      }
    }
    if (!furthest) break
    sample.push(furthest)
  }
  return sample.slice(1)
}

const scans = new WeakMap()
function scan(geometry, id) {
  if (scans.has(geometry)) return scans.get(geometry)
  const p = geometry.attributes.position
  const points = Array.from({ length: p.count }, (_, i) => new T.Vector3().fromBufferAttribute(p, i))
  const hinge = new T.Float32BufferAttribute(new Float32Array(p.count * 4), 4)
  const blades = groups(geometry, points, id).map((indices, slot) => {
    const low = Math.min(...indices.map((i) => points[i].y))
    const base = indices.filter((i) => points[i].y <= low + 0.012)
    const pivot = new T.Vector3()
    for (const i of base) pivot.add(points[i])
    pivot.divideScalar(base.length)
    for (const i of indices) hinge.setXYZW(i, pivot.x, pivot.y, pivot.z, slot)
    return { pivot, samples: sites(indices, points, pivot) }
  })
  const data = { hinge, blades }
  scans.set(geometry, data)
  return data
}

export function fronds(source, mesh, id, brush) {
  const { hinge, blades } = scan(source, id)
  const first = new T.InstancedBufferAttribute(new Float32Array(mesh.count), 1)
  first.setUsage(T.DynamicDrawUsage)
  mesh.geometry.setAttribute('firstBlade', first)
  mesh.geometry.setAttribute('hinge', hinge)
  const p = new T.Vector3()
  return (matrix, i) => {
    first.setX(i, brush.hinges.length)
    const r = Math.min(0.085, 0.026 + 0.026 * matrix.getMaxScaleOnAxis())
    for (const { pivot, samples } of blades) {
      p.copy(pivot).applyMatrix4(matrix)
      const slot = brush.register(p.x, p.y, p.z, id === 'bloom' ? 1.1 : 0.86)
      for (const sample of samples) {
        p.copy(sample).applyMatrix4(matrix)
        brush.sample(slot, p.x, p.y, p.z, r)
        brush.spray?.sample(slot, p.x, p.y, p.z, r)
      }
    }
  }
}

import { Vector3 } from 'three'
export function frondVariant(meshes, species, variant) {
  const source = species + '-lo'
  if (!variant) return source
  const name = species + '-growth-' + variant
  if (meshes[name]) return name
  const original = meshes[source],
    model = original.clone(),
    position = model.attributes.position,
    { hinge: hinge } = scan(original, species),
    offset = new Vector3(),
    pivot = new Vector3()
  for (let P = 0; P < position.count; P++) {
    pivot.fromBufferAttribute(hinge, P)
    offset.fromBufferAttribute(position, P).sub(pivot)
    const c = hinge.getW(P) * 2.39996 + variant * 4.71,
      l = Math.sin(c),
      U = variant === 1 ? 0.72 : variant === 2 ? 1.19 : 1,
      h = Math.min(1, offset.length() * 1.64),
      g = 0.43 * l * h,
      f = offset.x * Math.cos(g) - offset.z * Math.sin(g),
      u = offset.z * Math.cos(g) + offset.x * Math.sin(g),
      w = 1 + 0.21 * Math.cos(c * 1.7),
      d = 0.14 * l + (variant === 2 ? 0.15 : -0.04)
    position.setXYZ(P, pivot.x + f * U * w, pivot.y + offset.y * w - d * h * h, pivot.z + u * U * w)
  }
  model.computeVertexNormals()
  model.computeBoundingBox()
  model.computeBoundingSphere()
  meshes[name] = model
  return name
}
