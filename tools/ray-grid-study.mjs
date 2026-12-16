// Run with node tools/ray-grid-study.mjs. These are modeled vertex counts.
// Actual device reuse, fill, shader cost and frame time require hardware.
import * as T from 'three'
import { rayGrid } from '../src/ray-grid.js'
import { tileIndex } from '../src/visibility.js'

const columns = 640
const original = new T.PlaneGeometry(32, 40, columns, 800)
original.rotateX(-Math.PI / 2).translate(0, 0, -1)
// The survey Y component does not enter the XZ grouping. Compare full grids
// after the same clustering used for rendering, including seam vertices.
const candidate = rayGrid(columns, () => 0)
const before = tileIndex(original, 1.6).select(null).index.array
const after = tileIndex(candidate, 1.6).select(null).index.array
const last = new Int32Array(candidate.attributes.position.count)

function fifo(indices, capacity) {
  last.fill(-capacity)
  let count = 0
  for (const i of indices) {
    if (count - last[i] >= capacity) last[i] = count++
  }
  return count
}

function batches(indices, triangles) {
  last.fill(-1)
  let count = 0
  for (let i = 0; i < indices.length; i++) {
    const vertex = indices[i]
    const batch = Math.floor(i / (3 * triangles))
    if (last[vertex] === batch) continue
    last[vertex] = batch
    count++
  }
  return count
}

const rows = []
for (const [model, run, sizes] of [
  ['FIFO vertices', fifo, [16, 24, 32, 64, 128]],
  ['Triangles per batch', batches, [32, 64, 128, 256]],
]) {
  for (const size of sizes) {
    const baseline = run(before, size)
    const blocked = run(after, size)
    rows.push({
      model,
      size,
      baseline,
      blocked,
      change: (100 * (blocked / baseline - 1)).toFixed(1) + '%',
    })
  }
}
console.table(rows)
