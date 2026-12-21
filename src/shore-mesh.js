import * as T from 'three'
import { outerRadius, outerShore } from './outer-shore.js'
import { land } from './coast.js'
import { changedItems } from './dynamic-attributes.js'
import { shoreWindow } from './wave-layout.js'

// Keep the sparse sea mesh in the distance. Near the moving solver, split
// 34–37 cm edges into thirds. Leave the fine axis of a mixed grid alone.
// These oriented triangles index A,B,C, AB,BA, BC,CB, CA,AC and the centre.
// AB is one third of the way from A to B. Rotate so split edges come first.
const capacity = 16384
const patterns = [
  [0, 1, 2],
  [0, 3, 2, 3, 4, 2, 4, 1, 2],
  [4, 1, 5, 3, 4, 5, 3, 5, 6, 0, 3, 6, 0, 6, 2],
  [0, 3, 8, 4, 1, 5, 7, 6, 2, 3, 4, 9, 4, 5, 9, 5, 6, 9, 6, 7, 9, 7, 8, 9, 8, 3, 9],
]

export function shoreMesh(base, material, columns) {
  const points = base.attributes.position
  const profile = base.attributes.bedProfile
  const geometry = new T.BufferGeometry()
  const mesh = new T.Mesh(geometry, material)
  mesh.visible = mesh.frustumCulled = false
  const tiles = [],
    distant = new Map(),
    selected = []
  // Index horizon tiles by the observer's possible eastings. Include one
  // original grid cell beyond the snapped window for the transition fans.
  const band = (x) => Math.floor(x / 32)
  let reach = 0
  for (let i = 1; i < columns; i++)
    reach = Math.max(reach, Math.abs(points.getX(i) - points.getX(i - 1)))
  reach += outerRadius
  const bounds = new T.Box3()
  let source, count, end, lookup, edges, ids, ready
  function register(box, indices, start, length) {
    const { min, max } = box
    if (min.x >= -17 && max.x <= 17 && min.z >= -25 && max.z <= 19) return
    source = indices
    const tile = { box, start, stop: start + length, x: (min.x + max.x) / 2, z: (min.z + max.z) / 2 }
    if (max.x >= -54 && min.x <= 54 && max.z >= -45 && min.z <= 78) tiles.push(tile)
    const margin = outerRadius + Math.ceil(shoreWindow.width / 2) + 1
    if (min.x < -54 + margin || max.x > 54 - margin || min.z < -45 + margin || max.z > 78 - margin) {
      for (let i = band(min.x - reach); i <= band(max.x + reach); i++) {
        if (!distant.has(i)) distant.set(i, [])
        distant.get(i).push(tile)
      }
    }
  }
  // Map only touched grid corners into compact scratch storage. Three
  // outgoing edges per corner (row, column, diagonal), two thirds each.
  function edge(a, b) {
    const step = Math.abs(a - b)
    return 3 * lookup[Math.min(a, b)] + (step === 1 ? 0 : step === columns ? 1 : 2)
  }
  function mark(a, b) {
    if (!lookup[a]) lookup[a] = ++count
    if (
      Math.abs(points.getX(a) - points.getX(b)) < 0.13 &&
      Math.abs(points.getZ(a) - points.getZ(b)) < 0.13
    )
      return
    if (!lookup[b]) lookup[b] = ++count
    edges[edge(a, b)]++
  }
  // All samples have integer barycentric weights over three. Share edge
  // vertices, sample the true bed and interpolate its continuous slope.
  function sample(a, b, c) {
    const id = a === c ? lookup[a] : capacity + 2 * edge(a, c) + (a > c ? 1 : 0)
    if (a === b && ids[id]) return ids[id] - 1
    const k = count++
    if (a === b) ids[id] = k + 1
    const x = Math.fround((points.getX(a) + points.getX(b) + points.getX(c)) / 3)
    const z = Math.fround((points.getZ(a) + points.getZ(b) + points.getZ(c)) / 3)
    const dx = (profile.getX(a) + profile.getX(b) + profile.getX(c)) / 3
    const dz = (profile.getZ(a) + profile.getZ(b) + profile.getZ(c)) / 3
    geometry.attributes.position.setXYZ(k, x, 0, z)
    geometry.attributes.bedProfile.setXYZ(k, dx, a === c ? profile.getY(a) : land(x, z), dz)
    return k
  }
  const face = new Uint16Array(10)
  function divide(a, b, c, n) {
    face[0] = sample(a, a, a)
    face[1] = sample(b, b, b)
    face[2] = sample(c, c, c)
    if (n > 0) {
      face[3] = sample(a, a, b)
      face[4] = sample(b, b, a)
    }
    if (n > 1) {
      face[5] = sample(b, b, c)
      face[6] = sample(c, c, b)
    }
    if (n === 3) {
      face[7] = sample(c, c, a)
      face[8] = sample(a, a, c)
      face[9] = sample(a, b, c)
    }
    for (const index of patterns[n]) geometry.index.array[end++] = face[index]
  }
  function rebuild(outer) {
    if (!selected.length) return false
    if (!geometry.index) {
      lookup = new Uint16Array(points.count)
      edges = new Uint8Array(3 * capacity)
      ids = new Uint16Array(7 * capacity)
      for (const name of ['position', 'bedProfile'])
        geometry.setAttribute(name, new T.BufferAttribute(new Float32Array(capacity * 3), 3))
      geometry.setIndex(new T.BufferAttribute(new Uint16Array(capacity * 6), 1))
    }
    lookup.fill(0)
    bounds.makeEmpty()
    for (const tile of selected) bounds.union(tile.box)
    if (outer) {
      const result = outer.build(geometry, source, selected, lookup, profile)
      if (!result) return false
      count = result.count
      end = result.end
    } else if (!subdivide()) return false
    geometry.setDrawRange(0, end)
    geometry.index.needsUpdate = true
    changedItems(geometry.attributes.position, count)
    changedItems(geometry.attributes.bedProfile, count)
    return true
  }
  function subdivide() {
    edges.fill(0)
    ids.fill(0)
    count = end = 0
    // Only an edge visited twice is internal. Keep the exact unsplit
    // endpoints along the entire irregular boundary, including dry cuts.
    for (const tile of selected) {
      for (let j = tile.start; j < tile.stop; j += 3) {
        const a = source[j],
          b = source[j + 1],
          c = source[j + 2]
        mark(a, b)
        mark(b, c)
        mark(c, a)
        if (count >= capacity) return false
      }
    }
    count = 0
    for (const tile of selected) {
      for (let j = tile.start; j < tile.stop; j += 3) {
        const a = source[j],
          b = source[j + 1],
          c = source[j + 2]
        const ab = edges[edge(a, b)] === 2,
          bc = edges[edge(b, c)] === 2,
          ca = edges[edge(c, a)] === 2
        const n = +ab + +bc + +ca
        // If a denser base grid ever exceeds the budget, draw its
        // original tiles in full until the next patch fits.
        if (count + face.length > capacity || end + patterns[n].length > geometry.index.count)
          return false
        if (bc && !ab) divide(b, c, a, n)
        else if (ca && !bc) divide(c, a, b, n)
        else divide(a, b, c, n)
      }
    }
    return true
  }
  let left, south, eye, far
  const outside = { intersectsBox: (box) => !box.refined && eye.intersectsBox(box) }
  function select(view, origin) {
    if (origin) {
      const outer =
        origin.x < -54 ||
        origin.x + shoreWindow.width > 54 ||
        origin.y < -45 ||
        origin.y + shoreWindow.span > 78
      const x = outer ? Math.round(origin.x + shoreWindow.width / 2) : origin.x
      const z = outer ? Math.round(origin.y + shoreWindow.span / 2) : origin.y
      if (far !== outer || x !== left || z !== south) {
        left = x
        south = z
        const patch = outer && outerShore(points, columns, x, z)
        let changed = outer || far !== outer
        far = outer
        for (const tile of selected) tile.box.refined = false
        let next = 0
        const candidates = outer ? distant.get(band(x)) || [] : tiles
        for (const tile of candidates) {
          const inside = outer
            ? patch.touches(tile.box)
            : tile.x > left &&
              tile.x < left + shoreWindow.width &&
              tile.z > south &&
              tile.z < south + shoreWindow.span
          if (!inside) continue
          if (tile !== selected[next]) changed = true
          tile.box.refined = true
          selected[next++] = tile
        }
        if (next !== selected.length) changed = true
        selected.length = next
        if (changed) ready = rebuild(patch)
      }
    }
    eye = view
    mesh.visible = !!origin && !!ready && view.intersectsBox(bounds)
    return mesh.visible ? outside : view
  }
  return { mesh, register, select }
}
