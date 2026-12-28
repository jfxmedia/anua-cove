import { rng } from './coast.js'

// Bounds of the local solve align with both swash grids in tile coordinates.
// The two local solves return to the incident sea at their shared edge.
// Run that edge through the western rocks, clear of the open sand fan.
const west = -11.25, divide = -5.625
export const poolBounds = {
  left: west,
  south: -5.25,
  width: divide - west,
  span: 6.75,
  outer: 0.13,
  feather: 1.06,
}
// x,z extents match the sea-level contour raster and the playable beach.
export const seaGrid = { width: 384, height: 144, dx: 0.125, x: -24, z: -12 }
export const swellBands = [
  // metres, horizontal wave vector at the seaward boundary, rad/s, phase
  [0.029, 0.032, 0.159, 0.554, 3.4],
  [0.014, -0.074, 0.244, 0.879, 5.81],
  [0.012, 0.096, 0.399, 1.386, 1.18],
]
// Integrate JONSWAP over eight frequency bins, concentrating samples near
// the peak. Use the energy centroid of each bin to avoid a common period.
// Directions spread about +Z, with wider angles in the short-wave tail.
function windSea(significantHeight, peakPeriod, depth) {
  const edges = [0.65, 0.84, 0.93, 0.98, 1.04, 1.13, 1.28, 1.53, 1.96]
  const degrees = [-35, 18, -12, 6, 32, -26, 51, -57]
  const random = rng(713572)
  let total = 0
  const bins = degrees.map((angle, i) => {
    const width = (edges[i + 1] - edges[i]) / 16
    let energy = 0,
      moment = 0
    for (let j = 0; j < 16; j++) {
      const q = edges[i] + (j + 0.5) * width
      const sigma = q < 1 ? 0.07 : 0.09
      const peak = Math.exp(-0.5 * ((q - 1) / sigma) ** 2)
      const weight = width * q ** -5 * Math.exp(-1.25 * q ** -4) * 3.3 ** peak
      energy += weight
      moment += q * weight
    }
    total += energy
    const omega = ((2 * Math.PI) / peakPeriod) * (moment / energy)
    // Solve omega² = g k tanh(k d) at the seaward reference depth.
    const target = (omega * omega) / 9.81
    let k = target
    for (let j = 0; j < 5; j++) {
      const a = Math.tanh(k * depth)
      k -= (k * a - target) / (a + k * depth * (1 - a * a))
    }
    const dir = (angle * Math.PI) / 180
    return [energy, k * Math.sin(dir), k * Math.cos(dir), omega, random() * 2 * Math.PI]
  })
  // Hs = 4 sqrt(variance), each sinusoid contributes amplitude² / 2.
  for (const b of bins) b[0] = (significantHeight / 4) * Math.sqrt((2 * b[0]) / total)
  return bins
}
export const shortBands = windSea(0.08, 1.8, 1.2)
// Runtime wave train after the three static coastal maps. The last
// column of each line is also the first sample of the next line.
export const train = {
  rate: 48,
  stride: seaGrid.width - 1,
  period: ((seaGrid.width - 1) * seaGrid.height) / 48,
  seed: 871920,
  advance: 2.05,
}
// Pool B occupies a separate part of the shared texture. Sizes are an
// integer number of swash cells, including the relaxing boundary strip.
export const sandBounds = {
  left: divide,
  south: -4.5,
  width: 2.25 - divide,
  span: 9,
  outer: 0.12,
  feather: 0.84,
  // Additional lateral blend width per square metre up the beach.
  taper: 0.065,
}

// The mobile beach occupies the space above the west rock pool. Cells
// stay anchored to world coordinates, even as the window follows a walk.
export const shoreWindow = { width: 7.5, span: 7.5, outer: 0.15, feather: 1.15, roaming: true }

// Three columns of rock data share their footprint with the roaming
// window. The paths under the spring need the full width of the sand
// grid. Keep these two reservations fixed across both cell spacings so
// the shader can recover the sand resolution from the middle strip.
export const sandStart = 3 * Math.max(poolBounds.width * (32 / 3), shoreWindow.width * 8)
export const pathWidth = sandBounds.width * (32 / 3)
