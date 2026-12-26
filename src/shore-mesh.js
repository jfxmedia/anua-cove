import * as T from 'three'
import { outerRadius, outerShore } from './outer-shore.js'
import { land } from './coast.js'
import { changedItems } from './dynamic-attributes.js'
import { shoreWindow } from './wave-layout.js'
import { patchCorners } from './water-layers.js'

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
  const beach = [],
    tiles = [],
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
  let source, count, end, lookup, edges, ids, ready, label
  function register(box, indices, start, length) {
    const { min, max } = box
    source = indices
    const tile = { box, start, stop: start + length, x: (min.x + max.x) / 2, z: (min.z + max.z) / 2 }
    if (min.x >= -17 && max.x <= 17 && min.z >= -25 && max.z <= 19) {
      if (min.z < 6 && max.z > -12) beach.push(tile)
      return
    }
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
  // Keep the cut fixed in world space until the lens changes cells.
  // Both triangles test the same midpoint so even an irregular strip
  // around a stone keeps matching edges.
  let close = false, wire
  function mark(a, b) {
    if (!lookup[a]) lookup[a] = ++count
    const fine = Math.abs(points.getX(a) - points.getX(b)) < 0.13 &&
      Math.abs(points.getZ(a) - points.getZ(b)) < 0.13
    if (fine) {
      if (!close) return
      const x = (points.getX(a) + points.getX(b)) * 0.5 - left
      const z = (points.getZ(a) + points.getZ(b)) * 0.5 - south
      const y = (profile.getY(a) + profile.getY(b)) * 0.5
      if (x * x + z * z > 1.48 ** 2 || y < -0.14 || y > 0.26) return
    }
    if (!lookup[b]) lookup[b] = ++count
    edges[edge(a, b)]++
  }
  // All samples have integer barycentric weights over three. Share edge
  // vertices and interpolate the continuous bed slope.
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
    let y = profile.getY(a)
    if (a !== c) {
      // Integrate the original slopes instead of resurveying thousands
      // of points on a walking frame. Exact for a quadratic bed.
      y = close && Math.abs(x) < 17
        ? (bedAt(a, x, z) + bedAt(b, x, z) + bedAt(c, x, z)) / 3
        : land(x, z)
    }
    geometry.attributes.bedProfile.setXYZ(k, dx, y, dz)
    return k
  }
  function bedAt(i, x, z) {
    const dx = (x - points.getX(i)) * profile.getX(i)
    const dz = (z - points.getZ(i)) * profile.getZ(i)
    return profile.getY(i) + 0.5 * (dx + dz)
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
        geometry.setAttribute(name, new T.BufferAttribute(new Float32Array(capacity * 3 * 3), 3))
      label = patchCorners(capacity)
      geometry.setIndex(new T.BufferAttribute(new Uint16Array(capacity * 6), 1))
    }
    lookup.fill(0)
    bounds.makeEmpty()
    for (const tile of selected) bounds.union(tile.box)
    if (outer) {
      const result = outer.build(geometry, source, selected, lookup, profile, capacity)
      if (!result) return false
      count = result.count
      end = result.end
    } else if (!subdivide()) return false
    if (wire) count = label(geometry, count, end)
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
    if (close && !edges.includes(2)) return false
    count = 0
    for (const tile of selected) {
      tile.first = end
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
      tile.end = end
    }
    return true
  }
  // Subdivision stays inside each source triangle in XZ, and wire labels
  // duplicate vertices without reordering indices. Leave extra vertical
  // room for wakes and raised foam and a horizontal margin for rounding.
  const testBox = new T.Box3()
  const pad = new T.Vector3(.001, .3, .001)
  function inView(tile) {
    return eye.intersectsBox(testBox.copy(tile.box).expandByVector(pad))
  }
  function trim() {
    // A single contiguous range keeps the index buffer resident across
    // turns. Retain interior gaps and the original order for depth ties.
    let first = 0, last = selected.length - 1
    while (first <= last && !inView(selected[first])) first++
    if (first > last) return false
    while (last > first && !inView(selected[last])) last--
    const start = selected[first].first
    geometry.setDrawRange(start, selected[last].end - start)
    return true
  }
  let left, south, eye, far
  const outside = { intersectsBox: (box) => !box.refined && eye.intersectsBox(box) }
  let windowX, windowZ
  function nearTile({ min, max }, x, z) {
    return min.x < x + 1.5 && max.x > x - 1.5 && min.z < z + 1.5 && max.z > z - 1.5
  }
  function select(view, origin, camera, meshLines = true) {
    const near = !!camera && Math.abs(camera.y) < 3.5 && Math.abs(camera.x) < 15 &&
      camera.z > -10 && camera.z < 4
    if (near || origin) {
      const outer = !near && (
        origin.x < -54 ||
        origin.x + shoreWindow.width > 54 ||
        origin.y < -45 ||
        origin.y + shoreWindow.span > 78)
      const x = near ? Math.round(camera.x * 2) / 2 : outer ? Math.round(origin.x + shoreWindow.width / 2) : origin.x
      const z = near ? Math.round(camera.z * 2) / 2 : outer ? Math.round(origin.y + shoreWindow.span / 2) : origin.y
      // At a headland the moving window can straddle both resolutions.
      // Keep its coarse tiles and the nearby sand in the same edge map.
      const overlap = near && origin && (origin.x < -17 || origin.x + shoreWindow.width > 17 ||
        origin.y < -25 || origin.y + shoreWindow.span > 19)
      const wx = overlap ? origin.x : undefined
      const wz = overlap ? origin.y : undefined
      if (meshLines !== wire || near !== close || far !== outer || x !== left || z !== south ||
          wx !== windowX || wz !== windowZ) {
        windowX = wx
        windowZ = wz
        left = x
        south = z
        const patch = outer && outerShore(points, columns, x, z)
        let changed = near || close || outer || far !== outer || meshLines !== wire
        wire = meshLines
        close = near
        far = outer
        for (const tile of selected) tile.box.refined = false
        let next = 0
        function include(tile) {
          if (tile !== selected[next]) changed = true
          tile.box.refined = true
          selected[next++] = tile
        }
        if (near) {
          for (const tile of beach) if (nearTile(tile.box, x, z)) include(tile)
        }
        if (!near || overlap) {
          const candidates = outer ? distant.get(band(x)) || [] : tiles
          for (const tile of candidates) {
            const inside = outer ? patch.touches(tile.box) :
              tile.x > origin.x && tile.x < origin.x + shoreWindow.width &&
              tile.z > origin.y && tile.z < origin.y + shoreWindow.span
            if (inside) include(tile)
          }
        }
        if (next !== selected.length) changed = true
        selected.length = next
        if (changed) ready = rebuild(patch)
      }
    }
    eye = view
    // The outer builder stitches fans across tiles and owns its full range.
    mesh.visible = (near || !!origin) && !!ready && view.intersectsBox(bounds) && (far || trim())
    return mesh.visible ? outside : view
  }
  return { mesh, register, select }
}
