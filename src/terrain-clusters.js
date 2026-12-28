// The original survey remains the collision and shading source. Every node
// references it by index, including each knot along all four outside edges.
// Thus a parent can meet any combination of adjacent descendants directly.
import * as T from 'three'
import { surveyFaceError } from './terrain-detail.js'

export const maxClusterStep = 8
const leaf = 8, lastLevel = 2

// A 4x4 interior grid. Triangulate cells touching a boundary as a fan so
// their outside edges have unit spacing, even for nonuniform sample axes.
function template(stride, columns) {
  const out = [], span = 4 * stride
  function edge(a, b, step, middle) {
    if (!step) out.push(a, b, middle)
    else for (let i = a; i !== b; i += step) out.push(i, i + step, middle)
  }
  for (let z = 0; z < span; z += stride)
    for (let x = 0; x < span; x += stride) {
      const a = z * columns + x, b = a + stride * columns
      const c = b + stride, d = a + stride
      if (x && z && x + stride < span && z + stride < span) out.push(a, b, d, b, c, d)
      else {
        const middle = a + (columns + 1) * stride / 2
        edge(a, b, x === 0 && columns, middle)
        edge(b, c, z + stride === span && 1, middle)
        edge(c, d, x + stride === span && -columns, middle)
        edge(d, a, z === 0 && -1, middle)
      }
    }
  return out
}

// Upper bound on the length in pixels of a vertical displacement divided
// by its world height / minimum view depth. Include perspective enlargement
// at the sides of the frustum for a pitched eye or a mirrored lens.
export function terrainLens(camera, height, lens) {
  lens.scale = Infinity
  if (!camera.isPerspectiveCamera || !(height > 0)) return lens
  const v = camera.matrixWorldInverse.elements, p = camera.projectionMatrix.elements
  lens.view = v
  lens.scale = 0.5 * height * Math.hypot(
    (p[5] / p[0]) * (Math.abs(p[0] * v[4]) + (1 + Math.abs(p[8])) * Math.abs(v[6])),
    Math.abs(p[5] * v[5]) + (1 + Math.abs(p[9])) * Math.abs(v[6]),
  )
  return lens
}

function simplify(node, lens, anchor, bit) {
  if (!node.coarse || !Number.isFinite(lens.scale)) return false
  const v = lens.view, { min, max } = node.box
  const depth = -v[14] - v[2] * (v[2] > 0 ? max.x : min.x) -
    v[6] * (v[6] > 0 ? max.y : min.y) - v[10] * (v[10] > 0 ? max.z : min.z)
  // Enter below 0.75 pixel and refine before a one-pixel deviation.
  // The full near field follows both the player and the actual lens.
  const keep = node.history & bit, range = keep ? 20 : 24
  return depth > range && node.error * lens.scale < depth * (keep ? 1 : 0.75) &&
    node.box.distanceToPoint(anchor) > range
}

export function terrainClusters(mesh, [columns, rows]) {
  const { geometry } = mesh, full = geometry.index.array
  const p = geometry.attributes.position, point = new T.Vector3()
  const templates = [template(2, columns), template(4, columns), template(maxClusterStep, columns)]
  const levels = [[], [], [], []]
  function build(x, z, level) {
    const size = leaf << level, right = Math.min(x + size, columns - 1), end = Math.min(z + size, rows - 1)
    const box = new T.Box3(), node = { box, history: 0, error: 0, x, z, right, end }
    if (level) {
      node.children = []
      for (let j = z; j < end; j += size / 2)
        for (let i = x; i < right; i += size / 2) {
          const child = build(i, j, level - 1)
          node.children.push(child)
          box.union(child.box)
        }
    } else {
      for (let j = z; j <= end; j++)
        for (let i = x; i <= right; i++) box.expandByPoint(point.fromBufferAttribute(p, j * columns + i))
      levels[0].push(node)
    }
    // Keep irregular edge strips and the entire tidal band at full detail.
    if (right - x === size && end - z === size && (box.min.y > 1.5 || box.max.y < -1.5)) {
      node.coarse = templates[level]
      levels[level + 1].push(node)
    }
    return node
  }
  const roots = [], span = 4 * maxClusterStep
  for (let z = 0; z < rows - 1; z += span)
    for (let x = 0; x < columns - 1; x += span) roots.push(build(x, z, lastLevel))

  // Store each level consecutively. The existing WebGPU gather reuses
  // matching sorted index spans between frames, including across turns.
  const fineCount = full.length
  let count = fineCount
  for (let i = 1; i < levels.length; i++) count += levels[i].length * templates[i - 1].length
  const src = new full.constructor(count)
  let cursor = 0
  for (const node of levels[0]) {
    node.fineStart = cursor
    for (let j = node.z; j < node.end; j++) {
      const start = (j * (columns - 1) + node.x) * 6
      const len = 6 * (node.right - node.x)
      src.set(full.subarray(start, start + len), cursor)
      cursor += len
    }
    node.fineEnd = cursor
  }
  for (let i = 1; i < levels.length; i++)
    for (const node of levels[i]) {
      node.start = cursor
      const offset = node.z * columns + node.x
      for (const k of node.coarse) src[cursor++] = offset + k
      for (let j = node.start; j < cursor; j += 3)
        node.error = Math.max(node.error, surveyFaceError(p, columns, src[j], src[j + 1], src[j + 2]))
    }

  const capacity = levels[0].length
  const offsets = new Int32Array(capacity), counts = new Int32Array(capacity)
  geometry.setIndex(new T.BufferAttribute(src, 1))
  Object.assign(mesh, {
    isBatchedMesh: true, frustumCulled: false,
    _multiDrawStarts: offsets, _multiDrawCounts: counts, _multiDrawCount: 0,
    _colorsTexture: null, _matricesTexture: null, _indirectTexture: null,
  })
  let runs, total, last
  function emit(start, count) {
    if (start === last) counts[runs - 1] += count
    else {
      offsets[runs] = start * src.BYTES_PER_ELEMENT
      counts[runs++] = count
    }
    total += count
    last = start + count
  }
  // Reusable queues preserve source order without sorting or allocation.
  const selected = levels.map(() => [])
  function visit(node, level, view, lens, anchor, bit) {
    if ((bit === 4 && node.box.max.y < -0.046) || !view.intersectsBox(node.box)) return
    if (simplify(node, lens, anchor, bit)) {
      node.history |= bit
      selected[level + 1].push(node)
    } else {
      node.history &= ~bit
      if (!level) emit(node.fineStart, node.fineEnd - node.fineStart)
      else for (const child of node.children) visit(child, level - 1, view, lens, anchor, bit)
    }
  }
  return (view, layer, lens, anchor) => {
    runs = total = 0
    last = -1
    if (!view) emit(0, fineCount)
    else {
      for (const root of roots) visit(root, lastLevel, view, lens, anchor, 1 << layer)
      for (let i = 1; i < selected.length; i++) {
        for (const node of selected[i]) emit(node.start, node.coarse.length)
        selected[i].length = 0
      }
    }
    mesh._multiDrawCount = runs
    geometry.setDrawRange(0, total)
    mesh.visible = total > 0
  }
}
