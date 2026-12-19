// Run with node tools/ray-grid-study.mjs. These are modeled vertex counts.
// Actual device reuse, fill, shader cost and frame time require hardware.
import { rayGrid, rayTiles } from '../src/ray-grid.js'
import { tileIndex } from '../src/visibility.js'

const columns = Number(process.argv[2] || 512)
// The survey Y component does not enter the XZ grouping. Compare full grids
// after the same clustering used for rendering, including seam vertices.
const candidate = rayGrid(columns, () => 0)
const before = tileIndex(candidate.clone(), 0.8).select(null).index.array
const after = rayTiles(candidate, columns).select(null).index.array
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
    const aligned = run(after, size)
    rows.push({
      model,
      size,
      baseline,
      aligned,
      change: (100 * (aligned / baseline - 1)).toFixed(1) + '%',
    })
  }
}
console.table(rows)
