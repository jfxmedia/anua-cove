import { clamp, land, smooth } from './coast.js'
import { creekAt } from './jungle-creek.js'

// A travel-time field steers the existing wave train, including its irregular
// larger sets. Fit one more square below the cove spectrum in the same sampler.
// Compute it once per island, independent of the view or active swash cells.
export const fieldWidth = 384
const n = fieldWidth,
  step = 1 / 3
let atlas, shoreline
export function islandWaves() {
  if (atlas) return atlas
  const crossings = []
  const bed = new Float32Array(n * n)
  const distance = new Float32Array(n * n).fill(1000)
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = i + n * j
      bed[k] = land((i + 0.5) * step - 64, (j + 0.5) * step - 44)
      // Sub-cell intersections give a continuous zero contour even on the
      // steep points where using bed elevation as phase would compress crests.
      for (const q of [i ? k - 1 : k, j ? k - n : k]) {
        if (bed[k] > 0 === bed[q] > 0) continue
        const f = bed[k] / (bed[k] - bed[q])
        const x = (i + 0.5 - (q === k - 1 ? f : 0)) * step - 64
        const z = (j + 0.5 - (q === k - n ? f : 0)) * step - 44
        // The plunge pool cuts below sea level. Its submerged contour
        // must neither bend the swell nor wake the moving surf grid.
        if (z > 16.4 && creekAt(x, z)?.bank < 0) continue
        crossings.push(x, z)
        distance[k] = Math.min(distance[k], f)
        distance[q] = Math.min(distance[q], 1 - f)
      }
    }
  }
  for (const dir of [1, -1]) {
    for (let i = n + 1; i < n * n - n - 1; i++) {
      const k = dir > 0 ? i : n * n - 1 - i
      distance[k] = Math.min(
        distance[k],
        distance[k - dir] + 1,
        distance[k - dir * n] + 1,
        distance[k - dir * (n - 1)] + Math.SQRT2,
        distance[k - dir * (n + 1)] + Math.SQRT2,
      )
    }
  }
  shoreline = new Float32Array(crossings)
  let d = distance,
    temp = new Float32Array(n * n)
  for (let k = 0; k < d.length; k++) d[k] = Math.min(20, d[k] * step) * (bed[k] > 0 ? 1 : -1)
  // Smooth refraction around spits. Wind ripples still have their own phases.
  for (let pass = 0; pass < 3; pass++)
    for (const stride of [1, n]) {
      for (let k = 0; k < d.length; k++) {
        const x = stride === 1 ? k % n : Math.floor(k / n)
        if (x < 3 || x >= n - 3) {
          temp[k] = d[k]
          continue
        }
        let sum = d[k]
        for (let r = 1; r <= 3; r++) sum += d[k - r * stride] + d[k + r * stride]
        temp[k] = sum / 7
      }
      const swap = d
      d = temp
      temp = swap
    }
  atlas = new Uint8Array(n * n * 4)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i,
        x = (i + 0.5) * step - 64,
        z = (j + 0.5) * step - 44
      const depth = -bed[k]
      // Wave group speed falls in shallow water. A small alongshore delay
      // separates the windward and sheltered coasts without a seam at corners.
      const shore = 3.76 + 0.048 * z + 0.018 * x + 0.31 * Math.sin(0.126 * x + 0.118 * z)
      const local = shore + d[k] * 0.326 + 0.82 * Math.tanh(d[k] / 3.6)
      const edge = Math.min(64 - Math.abs(x), z + 44, 84 - z)
      // The cove chart starts fading at z = 4.3. Carry the island's
      // shallow-water response all the way through that overlap.
      const shelf =
        (1 - smooth(11, 20, Math.abs(d[k]))) *
        smooth(0, 4, Math.max(Math.abs(x) - 13, -z - 9, z))
      // The new headland approaches the east edge of the survey. A
      // broad phase blend still turns incoming crests smoothly, but the
      // shallow bed shoals right up to the last metre of valid samples.
      const weight = smooth(1, 9, edge) * shelf
      const shoal = x > 55 && z < 20 ? smooth(1, 2, edge) * shelf : weight
      const delay = (z + 12) / 3.15 + 0.037 * x
      const time = delay + (local - delay) * weight
      const word = Math.round(clamp((time + 16) / 64) * 65535)
      atlas[k * 4] = word >> 8
      atlas[k * 4 + 1] = word & 255
      atlas[k * 4 + 2] = Math.round(255 * shoal * (1 - smooth(0.025, 0.97, depth)) * 0.95)
      atlas[k * 4 + 3] = Math.round(255 * clamp((bed[k] + 6) / 7))
    }
  return atlas
}

// Reuse the unsmoothed sea-level crossings for the moving shallow-water
// solve. The smoothed arrival field deliberately rounds off small bays.
export function shoreCrossings() {
  islandWaves()
  return shoreline
}

export function outerWave(x, z, out) {
  const along = (z + 12) / 3.15 + 0.037 * x
  out[10] = along
  out[11] = 0
  out[16] = -1
  out[17] = 0
  if (Math.abs(x) >= 63 || z <= -43 || z >= 83) return
  const a = (x + 64) * 3 - 0.5,
    b = (z + 44) * 3 - 0.5
  const i = 4 * (Math.floor(a) + n * Math.floor(b)),
    j = i + 4 * n
  const u = a % 1,
    v = b % 1
  const f = islandWaves()
  const lo = 256 * f[i] + f[i + 1],
    right = 256 * f[i + 4] + f[i + 5]
  const hi = 256 * f[j] + f[j + 1],
    last = 256 * f[j + 4] + f[j + 5]
  out[10] = (((lo + (right - lo) * u) * (1 - v) + (hi + (last - hi) * u) * v) * 64) / 65535 - 16
  out[11] =
    ((f[i + 2] * (1 - u) + f[i + 6] * u) * (1 - v) + (f[j + 2] * (1 - u) + f[j + 6] * u) * v) / 255
  // Elsewhere on the island use the chart's bed and a representative
  // run-up slope. Never assume a fixed compass direction on a headland.
  out[16] =
    ((f[i + 3] * (1 - u) + f[i + 7] * u) * (1 - v) + (f[j + 3] * (1 - u) + f[j + 7] * u) * v) *
      (7 / 255) -
    6
  out[17] = Math.max(0, 6 * (out[16] + 0.055))
}

export const islandOffset = '3.*(p+vec2(64.,44.))'
export const islandWaveGLSL = (prepared = false) => `
vec4 ${prepared ? 'islandPathAt(vec2 offset)' : 'islandPath(vec2 p)'}{
 vec2 size=vec2(textureSize(waveMap,0));
 return textureLod(waveMap,(vec2(0.,size.y-size.x)+${prepared ? 'offset' : islandOffset})/size,0.);
}
`
