// Page boundaries retain every original edge. Split long edges inside a
// patch, sampling the same limestone section at half the survey interval.
import { Box3, Vector3 } from 'three'
import { crown, face } from './falls-rock.js'
import { reduceRocks } from './rock-reduction.js'

const side = 8
export const pageVertices = (side - 1) * side
export const pageIndices = 12 * side * side
const relief = .00125
const inset = .006

// A closed block has a flat bottom and a vertical back. Over a continuous
// range of rows, every wall vertex lies in front of the box and every
// crown vertex above it. Linear triangles preserve these inequalities.
// Leave space for page relief, end caps and floating point rounding.
function innerBox(block, start, end, outer) {
  const low = new Vector3(-Infinity, block.base, Infinity)
  const high = new Vector3(Infinity, Infinity, -Infinity)
  for (let j = start; j <= end; j++) {
    const s = block.sections[j]
    const z = block.center + block.width * (2*j/block.count - 1)
    low.z = Math.min(low.z, z)
    high.z = Math.max(high.z, z)
    high.x = Math.min(high.x, s.back)
    for (const p of s.wall) low.x = Math.max(low.x, p.x)
    for (let k = 0; k <= 18; k++) {
      const x = s.x + (s.back - s.x) * (k / 18) ** 1.35
      high.y = Math.min(high.y, crown(s, x))
    }
  }
  const box = new Box3(low, high).expandByScalar(-inset)
  if (!box.isEmpty()) return { box, outer }
}

// Measure the actual residual of each prospective split. Flat shelves
// should not compete with sharp ribs for the last resident slot.
function splitError(p, a, c, page, j) {
  const s = page.block.sections[page.row+j]
  const x = (p.getX(a)+p.getX(c))*.5, y = (p.getY(a)+p.getY(c))*.5
  const shift = page.wall ? face(page.block, s, y) - x : crown(s, x) - y
  return Math.max(-relief, Math.min(relief, shift))
}

export function rockHierarchy({ source, attributes, strips }) {
  if (attributes.position.count > 65536) throw Error('Spring survey exceeds 16-bit indices')
  const clusters = [], cores = [], indices = new Uint16Array(source.length)
  const point = new Vector3()
  let next = 0, cursor = 0
  function append(start, page = null) {
    const box = new Box3()
    for (let k = start; k < next; k++)
      box.expandByPoint(point.fromBufferAttribute(attributes.position, indices[k]))
    let error = 0
    if (page) {
      for (let j = 1; j < page.h; j++) {
        for (let i = 0; i < page.w; i++) {
          const k = start + (j*page.w + i)*6
          const shift = splitError(attributes.position, indices[k], indices[k+2], page, j)
          error = Math.max(error, Math.abs(shift))
        }
      }
    }
    box.expandByScalar(error + .00005)
    clusters.push({ box, start, count: next - start, page, error })
    return box
  }
  function caps(end) {
    // End faces on either side of a fracture can be a long way apart.
    while (cursor < end) {
      const first = next
      const stop = Math.min(cursor + 3 * 40, end)
      while (cursor < stop) indices[next++] = source[cursor++]
      append(first)
    }
  }
  for (const { block, start, rows, cols } of strips) {
    caps(start)
    const outer = new Box3()
    // Separate the long floor and back triangles from the tight face bounds.
    const wall = block ? block.sections[0].wall.length : 0
    const cuts = block ? [0, 1, wall, cols-1, cols] : [0, 1, cols]
    for (let i = 1; i < cuts.length; i++) {
      for (let row = 0; row < rows; row += side) {
        for (let col = cuts[i-1]; col < cuts[i]; col += side) {
          const h = Math.min(rows-row, side), w = Math.min(cuts[i]-col, side)
          const first = next
          for (let j = row; j < row+h; j++) {
            const k = start + (j * cols + col) * 6
            indices.set(source.subarray(k, k + w*6), next)
            next += w*6
          }
          const refine = block && h > 1 && (i === 2 || i === 3)
          outer.union(append(first, refine ? { block, row, w, h, wall: i === 2 } : null))
        }
      }
    }
    cursor = start + rows*cols*6
    if (block) {
      const middle = rows >> 1
      for (const [a,b] of [[0,rows], [0,middle], [middle,rows]]) {
        const core = innerBox(block, a, b, outer)
        if (core) cores.push(core)
      }
    }
  }
  caps(source.length)
  if (next !== source.length) throw Error('Incomplete spring rock hierarchy')
  const coarse = reduceRocks(attributes, indices, clusters)
  const distant = reduceRocks(attributes, indices, clusters, 'distant', .004)
  return { clusters, cores, indices, attributes, coarse, distant }
}

// Reuse staging memory. The only new vertices are shared by the two
// incident triangles. No averaging across a fracture or a patch boundary.
export function rockPageWriter({ attributes, indices }) {
  const fields = Object.entries(attributes).map(([name, attribute]) => ({
    name, attribute, data: new Float32Array(pageVertices * attribute.itemSize),
  }))
  const position = fields.find(f => f.name === 'position').data
  const out = new Uint16Array(pageIndices)
  return ({ page, start }, slot) => {
    const { w, h, wall } = page
    const offset = attributes.position.count + slot * pageVertices
    let count = 0
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const k = start + (j*w + i)*6
        const a = indices[k], b = indices[k+1], c = indices[k+2], d = indices[k+4]
        const n = j*w + i
        if (j) {
          for (const { attribute: { itemSize, array }, data } of fields) {
            for (let f = 0; f < itemSize; f++)
              data[(n-w)*itemSize+f] = (array[a*itemSize+f] + array[c*itemSize+f]) * .5
          }
          position[(n-w)*3 + (wall ? 0 : 1)] += splitError(attributes.position, a, c, page, j)
          out[count++] = a
          out[count++] = b
          out[count++] = offset+n-w
        }
        out[count++] = j ? offset+n-w : a
        out[count++] = b
        out[count++] = c
        out[count++] = b
        out[count++] = j+1 < h ? offset+n : d
        out[count++] = c
        if (j+1 < h) {
          out[count++] = offset+n
          out[count++] = d
          out[count++] = c
        }
      }
    }
    return { fields, offset, vertices: (h-1)*w, indices: out, count }
  }
}
