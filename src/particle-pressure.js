import { binary } from './pressure-binary.js'

// Position Based Fluids (Macklin & Müller), in units of the support radius.
// Each parcel carries volume, so equal and opposite impulses change the
// smaller parcel's speed more. Only compression generates pressure.
export const supportRadius = 0.108
export const poly6 = 315 / (64 * Math.PI * supportRadius ** 3)
const maxNeighbours = 40
const search = supportRadius * 1.08 // include pairs approaching in the first projection
const bin = (x, y, z) => (x & 31) | ((y & 31) << 5) | ((z & 31) << 10)

// Build the graph directly in upload memory. If a readback misses its
// deadline, project that same graph locally without another copy or scan.
let module
function pressureKernel(capacity) {
  let api
  try {
    module ??= new WebAssembly.Module(Uint8Array.from(atob(binary), c => c.charCodeAt(0)))
    api = new WebAssembly.Instance(module).exports
  } catch {
    return null
  }
  const { buffer } = api.memory
  const input = new Float32Array(buffer, api.input.value, capacity * 8)
  const neighbors = new Uint32Array(buffer, api.neighbors.value, capacity * (maxNeighbours + 1) + 2)
  const result = new Float32Array(buffer, api.result.value, capacity * 4)
  function prepare(count, width = 0) {
    if (!Number.isInteger(count) || count < 0 || count > capacity) throw new RangeError('Invalid parcel count')
    api.prepare(count, width)
  }
  function solve() {
    api.solve()
    return result
  }
  return { capacity, input, neighbors, prepare, solve, get count() { return neighbors[0] } }
}

export function createPressure(capacity = 3072, native = true) {
  if (native && capacity === 3072) {
    const kernel = pressureKernel(capacity)
    if (kernel) return kernel
  }
  // xyz + volume (m³), velocity + spare. The packed graph and input also
  // go directly to WebGPU. Only solve() needs the CPU projection buffers.
  const input = new Float32Array(capacity * 8)
  // Cell heads live after the parcel links so unlinking a full row also
  // works for the first parcel in a bin.
  const next = new Int32Array(capacity + 32 ** 3)
  const previousCount = new Uint8Array(capacity)
  const degree = new Uint8Array(capacity)
  const Index = capacity <= 65536 ? Uint16Array : Uint32Array
  const links = new Index(capacity * maxNeighbours)
  const neighbors = new Uint32Array(capacity * (maxNeighbours + 1) + 2)
  const constraints = new Float64Array(capacity * 8)
  const offsets = new Float32Array(capacity * 4)
  const result = new Float32Array(capacity * 4)

  function prepare(count, width = 0) {
    if (!Number.isInteger(count) || count < 0 || count > capacity) throw new RangeError('Invalid parcel count')
    next.fill(-1, capacity)
    for (let i = 0; i < count; i++) {
      const x = input[8 * i], y = input[8 * i + 1], z = input[8 * i + 2]
      const a = Math.floor(x / search) & 31, b = Math.floor(y / search) & 31, c = Math.floor(z / search) & 31
      let n = 0
      // Insert both directions in the original cell and parcel order.
      // A saturated row can never take another pair during this pass.
      scan: for (let k = c - 1; k <= c + 1; k++) {
        for (let l = b - 1; l <= b + 1; l++) {
          const row = capacity + bin(0, l, k)
          for (let m = a - 1; m <= a + 1; m++) {
            let prev = row + (m & 31)
            for (let j = next[prev]; j >= 0; j = next[j]) {
              const last = prev
              prev = j
              const r = 8 * j
              const dx = input[r] - x, dy = input[r + 1] - y, dz = input[r + 2] - z
              if (dx * dx + dy * dy + dz * dz >= search * search) continue
              // Sand uses a search radius smaller than one grid cell.
              // Its spare word holds a cell index and four closed corners.
              if (width && (input[8 * i + 7] & 15)) {
                const tag = input[8 * i + 7]
                const d = (input[r + 7] >> 4) - (tag >> 4)
                const corner = d === -width - 1 ? 1 : d === 1 - width ? 2 :
                               d === width - 1 ? 4 : d === width + 1 ? 8 : 0
                if (tag & corner) continue
              }
              links[i * maxNeighbours + n++] = j
              links[j * maxNeighbours + degree[j]++] = i
              if (degree[j] === maxNeighbours) {
                next[last] = next[j]
                prev = last
              }
              if (n === maxNeighbours) break scan
            }
          }
        }
      }
      degree[i] = previousCount[i] = n
      if (n < maxNeighbours) {
        const cell = capacity + bin(a, b, c)
        next[i] = next[cell]
        next[cell] = i
      }
    }
    // Count, count+1 absolute offsets, then the variable-length rows.
    neighbors[0] = count
    let cursor = count + 2
    for (let i = 0; i < count; i++) {
      neighbors[i + 1] = cursor
      const end = i * maxNeighbours + degree[i]
      for (let t = i * maxNeighbours; t < end; t++) neighbors[cursor++] = links[t]
    }
    neighbors[count + 1] = cursor
  }

  // Same Jacobi passes as the GPU. CPU catch-up can accumulate both
  // ends of each pair together. previousCount excludes the reverse links
  // that later rows appended, so each pair is visited only once.
  function solve() {
    const count = neighbors[0]
    const a = constraints
    offsets.fill(0, 0, count * 4)
    for (let step = 0; step < 2; step++) {
      // xyz gradient, squared norm, density, gradient sum, mass, lambda.
      for (let i = 0; i < count; i++) {
        const p = i * 8, u = i * 4
        // Earlier rows cannot have visited i. Keep the current endpoint
        // local while accumulating its contributions in the same order.
        const wi = a[p + 6] = input[p + 3] * poly6
        let gx = 0, gy = 0, gz = 0, norm = 0, density = wi, sum = 0
        const px = input[p], py = input[p + 1], pz = input[p + 2]
        const ox = offsets[u], oy = offsets[u + 1], oz = offsets[u + 2]
        const end = neighbors[i + 1] + previousCount[i]
        for (let e = neighbors[i + 1]; e < end; e++) {
          const j = neighbors[e]
          const r = j * 8, v = j * 4
          const x = (input[r] - px) / supportRadius + offsets[v] - ox
          const y = (input[r + 1] - py) / supportRadius + offsets[v + 1] - oy
          const z = (input[r + 2] - pz) / supportRadius + offsets[v + 2] - oz
          const d2 = x * x + y * y + z * z
          if (d2 >= 1) continue
          const d = Math.sqrt(d2), wj = a[r + 6]
          const g = (64 / 7) * (1 - d) * (1 - d)
          const nx = d > 1e-5 ? x / d : -1
          const ny = d > 1e-5 ? y / d : 0, nz = d > 1e-5 ? z / d : 0
          const gi = g * wi, gj = g * wj
          gx += gj * nx
          gy += gj * ny
          gz += gj * nz
          a[r] -= gi * nx
          a[r + 1] -= gi * ny
          a[r + 2] -= gi * nz
          norm += gi * gj
          a[r + 3] += gi * gj
          const kernel = (1 - d2) * (1 - d2) * (1 - d2)
          density += wj * kernel
          a[r + 4] += wi * kernel
          sum += gj
          a[r + 5] += gi
        }
        a[p] = gx
        a[p + 1] = gy
        a[p + 2] = gz
        a[p + 3] = norm
        a[p + 4] = density
        a[p + 5] = sum
      }
      for (let p = 0; p < count * 8; p += 8) {
        const norm = a[p] ** 2 + a[p + 1] ** 2 + a[p + 2] ** 2 + a[p + 3]
        a[p + 7] = -Math.max(0, a[p + 4] - 1) / (norm + .01)
      }
      const dst = step ? result : offsets
      for (let i = 0; i < count; i++) {
        const p = i * 8, u = i * 4, wi = a[p + 6]
        const px = input[p], py = input[p + 1], pz = input[p + 2]
        const ox = offsets[u], oy = offsets[u + 1], oz = offsets[u + 2]
        if (step) {
          dst[u] = ox * supportRadius * 60
          dst[u + 1] = oy * supportRadius * 60
          dst[u + 2] = oz * supportRadius * 60
        }
        dst[u + 3] = a[p + 4]
        const end = neighbors[i + 1] + previousCount[i]
        for (let e = neighbors[i + 1]; e < end; e++) {
          const j = neighbors[e]
          const r = j * 8, v = j * 4, wj = a[r + 6]
          // Never read the first pass's output while writing to it.
          const x = (input[r] - px) / supportRadius + (step ? offsets[v] - ox : 0)
          const y = (input[r + 1] - py) / supportRadius + (step ? offsets[v + 1] - oy : 0)
          const z = (input[r + 2] - pz) / supportRadius + (step ? offsets[v + 2] - oz : 0)
          const d2 = x * x + y * y + z * z
          if (d2 >= 1) continue
          const d = Math.sqrt(d2)
          const nx = d > 1e-5 ? x / d : -1
          const ny = d > 1e-5 ? y / d : 0, nz = d > 1e-5 ? z / d : 0
          // Limit displacement to 3.5% of h per projection symmetrically.
          const bound = .035 / Math.max(1e-5, a[p + 5], a[r + 5])
          const lambda = a[p + 7] + a[r + 7] - .008 * Math.max(0, 1 - d / .32)
          let push = Math.max(-bound, lambda) * (64 / 7) * (1 - d) * (1 - d)
          let dx, dy, dz
          if (step) {
            const density = Math.max(a[p + 4], a[r + 4])
            const weight = (1 - d2) * (1 - d2) * (1 - d2) / Math.max(1, density)
            const cohesion = .15 * Math.max(0, d - .28) * Math.min(1, Math.max(0, 10 * (1 - density)))
            push = push * supportRadius * 60 + weight * cohesion
            const shear = weight * .055
            dx = push * nx + shear * Math.max(-2, Math.min(2, input[r + 4] - input[p + 4]))
            dy = push * ny + shear * Math.max(-2, Math.min(2, input[r + 5] - input[p + 5]))
            dz = push * nz + shear * Math.max(-2, Math.min(2, input[r + 6] - input[p + 6]))
          } else {
            dx = push * nx
            dy = push * ny
            dz = push * nz
          }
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
