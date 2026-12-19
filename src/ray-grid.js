import * as T from 'three'
import { tileIndex } from './visibility.js'

const blockColumns = 6

// Keep the projector's six-column strips together during visibility grouping.
// Round back to a grid column before dividing, including on non-binary steps.
export function rayTiles(geometry, columns, expand, mesh) {
  const scale = columns / 32
  const column = (x) => Math.floor(Math.round((x + 16) * scale) / blockColumns)
  return tileIndex(geometry, 1, expand, mesh, Infinity, column)
}

// The light projector needs just the surveyed position and bottom slope.
// Preserve the original plane's float32 rounding before the 1 m translation.
// Emit the same two oriented triangles per cell in small neighborhoods so
// the five wave evaluations per ray can be reused by adjacent triangles.
// Only for the additive projector. Depth ties on visible surfaces depend
// on their original triangle order.
export function rayGrid(columns, heightAt) {
  const rows = (columns * 5) / 4
  const stride = columns + 1
  const count = stride * (rows + 1)
  const positions = new Float32Array(count * 3)
  const slopes = new Float32Array(count * 2)
  const indices = new Uint32Array(columns * rows * 6)
  const step = 32 / columns
  for (let row = 0; row <= rows; row++) {
    const z = Math.fround(Math.fround(row * step - 20) - 1)
    for (let col = 0; col <= columns; col++) {
      const x = Math.fround(col * step - 16)
      const i = 3 * (row * stride + col)
      positions[i] = x
      positions[i + 1] = heightAt(x, z)
      positions[i + 2] = z
    }
  }
  for (let row = 1; row < rows; row++) {
    for (let col = 1; col < columns; col++) {
      const i = row * stride + col
      const y = i * 3 + 1
      slopes[2 * i] = ((positions[y + 3] - positions[y - 3]) * columns) / 64
      slopes[2 * i + 1] = ((positions[y + 3 * stride] - positions[y - 3 * stride]) * columns) / 64
    }
  }
  let at = 0
  for (let y = 0; y < rows; y += 16) {
    for (let x = 0; x < columns; x += blockColumns) {
      const right = Math.min(columns, x + blockColumns)
      const end = Math.min(rows, y + 16)
      for (let row = y; row < end; row++) {
        for (let col = x; col < right; col++) {
          const a = row * stride + col
          const b = a + stride
          indices[at++] = a
          indices[at++] = b
          indices[at++] = a + 1
          indices[at++] = b
          indices[at++] = b + 1
          indices[at++] = a + 1
        }
      }
    }
  }
  const mesh = new T.BufferGeometry()
  mesh.setAttribute('position', new T.BufferAttribute(positions, 3))
  mesh.setAttribute('bedSlope', new T.BufferAttribute(slopes, 2))
  mesh.setIndex(new T.BufferAttribute(indices, 1))
  return mesh
}
