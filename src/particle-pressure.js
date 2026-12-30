// Position Based Fluids (Macklin & Müller), in units of the support radius.
// Each parcel carries volume, so equal and opposite impulses change the
// smaller parcel's speed more. Only compression generates pressure.
export const supportRadius = 0.108
export const poly6 = 315 / (64 * Math.PI * supportRadius ** 3)
const maxNeighbours = 40
const search = supportRadius * 1.08 // include pairs approaching in the first projection
const bin = (x, y, z) => (x & 31) | ((y & 31) << 5) | ((z & 31) << 10)

export function createPressure(capacity = 3072) {
  // xyz + volume (m³), velocity + spare. The packed graph and input also
  // go directly to WebGPU. Only solve() needs the CPU projection buffers.
  const input = new Float32Array(capacity * 8)
  const heads = new Int32Array(32 ** 3)
  const next = new Int32Array(capacity)
  const degree = new Uint8Array(capacity)
  const links = new Uint32Array(capacity * maxNeighbours)
  const neighbors = new Uint32Array(capacity * (maxNeighbours + 1) + 2)
  const constraints = new Float64Array(capacity * 8)
  const offsets = new Float32Array(capacity * 4)
  const result = new Float32Array(capacity * 4)

  function prepare(count) {
    if (!Number.isInteger(count) || count < 0 || count > capacity) throw new RangeError('Invalid parcel count')
    heads.fill(-1)
    degree.fill(0, 0, count)
    for (let i = 0; i < count; i++) {
      const x = input[8 * i], y = input[8 * i + 1], z = input[8 * i + 2]
      const a = Math.floor(x / search), b = Math.floor(y / search), c = Math.floor(z / search)
      // Insert both directions together, including when a dense bin fills.
      scan: for (let k = c - 1; k <= c + 1; k++) {
        for (let l = b - 1; l <= b + 1; l++) {
          for (let m = a - 1; m <= a + 1; m++) {
            for (let j = heads[bin(m, l, k)]; j >= 0; j = next[j]) {
              if (degree[j] === maxNeighbours) continue
              const dx = input[8 * j] - x, dy = input[8 * j + 1] - y, dz = input[8 * j + 2] - z
              if (dx * dx + dy * dy + dz * dz >= search * search) continue
              links[i * maxNeighbours + degree[i]++] = j
              links[j * maxNeighbours + degree[j]++] = i
              if (degree[i] === maxNeighbours) break scan
            }
          }
        }
      }
      const cell = bin(a, b, c)
      next[i] = heads[cell]
      heads[cell] = i
    }
    // Count, count+1 absolute offsets, then the variable-length rows.
    neighbors[0] = count
    let cursor = count + 2
    for (let i = 0; i < count; i++) {
      neighbors[i + 1] = cursor
      for (let t = 0; t < degree[i]; t++) neighbors[cursor++] = links[i * maxNeighbours + t]
    }
    neighbors[count + 1] = cursor
  }

  // Same Jacobi passes as the GPU. CPU catch-up can accumulate both
  // ends of each pair together. In each row all previously inserted
  // parcels precede the ones added later, so stop at the first j > i.
  function solve() {
    const count = neighbors[0]
    const a = constraints
    offsets.fill(0, 0, count * 4)
    for (let step = 0; step < 2; step++) {
      // xyz gradient, squared norm, density, gradient sum, mass, lambda.
      a.fill(0, 0, count * 8)
      for (let i = 0; i < count; i++) {
        const p = i * 8, u = i * 4
        const wi = a[p + 4] = a[p + 6] = input[p + 3] * poly6
        for (let e = neighbors[i + 1]; e < neighbors[i + 2]; e++) {
          const j = neighbors[e]
          if (j > i) break
          const r = j * 8, v = j * 4
          const x = (input[r] - input[p]) / supportRadius + offsets[v] - offsets[u]
          const y = (input[r + 1] - input[p + 1]) / supportRadius + offsets[v + 1] - offsets[u + 1]
          const z = (input[r + 2] - input[p + 2]) / supportRadius + offsets[v + 2] - offsets[u + 2]
          const d2 = x * x + y * y + z * z
          if (d2 >= 1) continue
          const d = Math.sqrt(d2), wj = a[r + 6]
          const g = (64 / 7) * (1 - d) * (1 - d)
          const nx = d > 1e-5 ? x / d : -1
          const ny = d > 1e-5 ? y / d : 0, nz = d > 1e-5 ? z / d : 0
          const gi = g * wi, gj = g * wj
          a[p] += gj * nx
          a[p + 1] += gj * ny
          a[p + 2] += gj * nz
          a[r] -= gi * nx
          a[r + 1] -= gi * ny
          a[r + 2] -= gi * nz
          a[p + 3] += gi * gj
          a[r + 3] += gi * gj
          const kernel = (1 - d2) * (1 - d2) * (1 - d2)
          a[p + 4] += wj * kernel
          a[r + 4] += wi * kernel
          a[p + 5] += gj
          a[r + 5] += gi
        }
      }
      for (let p = 0; p < count * 8; p += 8) {
        const norm = a[p] ** 2 + a[p + 1] ** 2 + a[p + 2] ** 2 + a[p + 3]
        a[p + 7] = -Math.max(0, a[p + 4] - 1) / (norm + .01)
      }
      const dst = step ? result : offsets
      if (step) for (let j = 0; j < count * 4; j++) result[j] = offsets[j] * supportRadius * 60
      for (let i = 0; i < count; i++) {
        const p = i * 8, u = i * 4, wi = a[p + 6]
        dst[u + 3] = a[p + 4]
        for (let e = neighbors[i + 1]; e < neighbors[i + 2]; e++) {
          const j = neighbors[e]
          if (j > i) break
          const r = j * 8, v = j * 4, wj = a[r + 6]
          // Never read the first pass's output while writing to it.
          const x = (input[r] - input[p]) / supportRadius + (step ? offsets[v] - offsets[u] : 0)
          const y = (input[r + 1] - input[p + 1]) / supportRadius + (step ? offsets[v + 1] - offsets[u + 1] : 0)
          const z = (input[r + 2] - input[p + 2]) / supportRadius + (step ? offsets[v + 2] - offsets[u + 2] : 0)
          const d2 = x * x + y * y + z * z
          if (d2 >= 1) continue
          const d = Math.sqrt(d2)
          const nx = d > 1e-5 ? x / d : -1
          const ny = d > 1e-5 ? y / d : 0, nz = d > 1e-5 ? z / d : 0
          // Limit displacement to 3.5% of h per projection symmetrically.
          const bound = .035 / Math.max(1e-5, a[p + 5], a[r + 5])
          const lambda = a[p + 7] + a[r + 7] - .008 * Math.max(0, 1 - d / .32)
          let push = Math.max(-bound, lambda) * (64 / 7) * (1 - d) * (1 - d)
          let shear = 0
          if (step) {
            const density = Math.max(a[p + 4], a[r + 4])
            const weight = (1 - d2) * (1 - d2) * (1 - d2) / Math.max(1, density)
            const cohesion = .15 * Math.max(0, d - .28) * Math.min(1, Math.max(0, 10 * (1 - density)))
            push = push * supportRadius * 60 + weight * cohesion
            shear = weight * .055
          }
          const dx = push * nx + shear * Math.max(-2, Math.min(2, input[r + 4] - input[p + 4]))
          const dy = push * ny + shear * Math.max(-2, Math.min(2, input[r + 5] - input[p + 5]))
          const dz = push * nz + shear * Math.max(-2, Math.min(2, input[r + 6] - input[p + 6]))
          dst[u] += wj * dx
          dst[u + 1] += wj * dy
          dst[u + 2] += wj * dz
          dst[v] -= wi * dx
          dst[v + 1] -= wi * dy
          dst[v + 2] -= wi * dz
        }
      }
    }
    return result
  }

  return { capacity, input, neighbors, prepare, solve, get count() { return neighbors[0] } }
}
