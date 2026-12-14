// Bounds of the local solve align with both swash grids in tile coordinates.
export const poolBounds = {
  left: -11.25,
  south: -5.25,
  width: 7.5,
  span: 6.75,
  outer: 0.13,
  feather: 1.06,
}
// x,z extents match the sea-level contour raster and the playable beach.
export const seaGrid = { width: 384, height: 144, dx: 0.125, x: -24, z: -12 }
export const swellBands = [
  // metres, horizontal wave vector at the seaward boundary, rad/s, phase
  [0.025, 0.032, 0.159, 0.554, 3.4],
  [0.014, -0.074, 0.244, 0.879, 5.81],
  [0.012, 0.096, 0.399, 1.386, 1.18],
]
export const shortBands = [
  [0.007, -0.91, 2.44, 3.18, 2.1],
  [0.004, 1.87, 3.34, 4.66, -0.2],
]
// Temporal data in the last quarter of the wave texture. The last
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
  left: -3.75,
  south: -1.125,
  width: 4.5,
  span: 4.125,
  outer: 0.08,
  feather: 0.6,
}
