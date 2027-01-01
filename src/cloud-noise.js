import { Data3DTexture, LinearFilter, RepeatWrapping } from 'three'

const side = 64, mask = side - 1
const mix = (a, b, t) => a + (b - a) * t
let bytes

// Resample one periodic lattice. Interpolate across a whole row at once so
// neighbouring voxels share the same four lattice reads and Y/Z weights.
function octave(field, cells, gain, random) {
  const grid = new Float32Array(cells ** 3)
  let sum = 0
  for (let i = 0; i < grid.length; i++) {
    grid[i] = random()
    sum += grid[i]
  }
  // A small lattice can otherwise bias a whole cloud layer toward overcast.
  for (let i = 0; i < grid.length; i++) grid[i] -= sum / grid.length
  const lo = new Uint8Array(side), hi = new Uint8Array(side), f = new Float32Array(side)
  for (let i = 0; i < side; i++) {
    const p = (i + .5) * cells / side
    lo[i] = Math.floor(p)
    hi[i] = (lo[i] + 1) % cells
    const t = p - lo[i]
    f[i] = t * t * (3 - 2 * t)
  }
  const row = new Float32Array(cells)
  let k = 0
  for (let z = 0; z < side; z++) {
    const bottom = lo[z] * cells, top = hi[z] * cells
    for (let y = 0; y < side; y++) {
      const a = (bottom + lo[y]) * cells, b = (bottom + hi[y]) * cells
      const c = (top + lo[y]) * cells, d = (top + hi[y]) * cells
      for (let i = 0; i < cells; i++) {
        row[i] = mix(mix(grid[a + i], grid[b + i], f[y]), mix(grid[c + i], grid[d + i], f[y]), f[z])
      }
      for (let x = 0; x < side; x++) field[k++] += gain * mix(row[lo[x]], row[hi[x]], f[x])
    }
  }
}

// Inverse nearest-point distance. Each jittered point only visits the
// voxels within one cell of it, wrapping its contribution at all six faces.
function billows(field, random) {
  const cells = 8, pitch = side / cells
  field.fill(pitch * pitch)
  for (let i = 0; i < cells ** 3; i++) {
    const x = (i % cells + random()) * pitch - .5
    const y = (Math.floor(i / cells) % cells + random()) * pitch - .5
    const z = (Math.floor(i / (cells * cells)) + random()) * pitch - .5
    for (let w = Math.ceil(z - pitch); w < z + pitch; w++) {
      const dz = (w - z) ** 2
      for (let v = Math.ceil(y - pitch); v < y + pitch; v++) {
        const dyz = dz + (v - y) ** 2
        if (dyz >= pitch * pitch) continue
        const start = ((w & mask) * side + (v & mask)) * side
        for (let u = Math.ceil(x - pitch); u < x + pitch; u++) {
          const k = start + (u & mask)
          field[k] = Math.min(field[k], dyz + (u - x) ** 2)
        }
      }
    }
  }
  for (let i = 0; i < field.length; i++) field[i] = 1 - .96 * Math.sqrt(field[i]) / pitch
}

function volume() {
  if (bytes) return bytes
  // The visit seed moves through this fixed tile. The CPU sunlight probe
  // and GPU sky always see the same quantized density, including on a seek.
  let seed = 0x7c6d148b
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const field = new Float32Array(side ** 3)
  bytes = new Uint8Array(4 * field.length)
  function store(channel) {
    for (let i = 0; i < field.length; i++) {
      bytes[4 * i + channel] = Math.round(255 * Math.min(1, Math.max(0, field[i])))
    }
  }
  field.fill(.5)
  octave(field, 6, .78, random)
  octave(field, 13, .39, random)
  store(0)
  billows(field, random)
  store(1)
  field.fill(.5)
  octave(field, 14, .76, random)
  octave(field, 29, .38, random)
  store(2)
  field.fill(.5)
  octave(field, 4, .85, random)
  store(3)
  // Fold the linear parts of the condensation and erosion tests into
  // the existing texture. Linear filtering commutes with these sums.
  // B and A retain fine turbulence and the much broader moist cells.
  for (let k = 0; k < bytes.length; k += 4) {
    const r = bytes[k], g = bytes[k + 1], b = bytes[k + 2], a = bytes[k + 3]
    const mass = .60 * r + .24 * g + .16 * a + .09 * (b - 127.5)
    bytes[k] = Math.min(255, Math.max(0, Math.round(mass)))
    bytes[k + 1] = Math.round((19 * g + 11 * b) / 30)
  }
  return bytes
}

export function cloudNoise() {
  const texture = new Data3DTexture(volume(), side, side, side)
  texture.minFilter = texture.magFilter = LinearFilter
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping
  texture.needsUpdate = true
  return texture
}

// Match normalized, linearly filtered WebGPU sampling at mip zero.
export function sampleCloudNoise(x, y, z, channel) {
  const data = volume()
  const u = x * side - .5, v = y * side - .5, w = z * side - .5
  const i = Math.floor(u), j = Math.floor(v), k = Math.floor(w)
  function row(a, b) {
    const start = 4 * side * ((b & mask) * side + (a & mask)) + channel
    return mix(data[start + 4 * (i & mask)], data[start + 4 * ((i + 1) & mask)], u - i)
  }
  return mix(mix(row(j, k), row(j + 1, k), v - j),
    mix(row(j, k + 1), row(j + 1, k + 1), v - j), w - k) / 255
}
