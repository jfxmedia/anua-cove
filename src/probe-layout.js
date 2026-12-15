// Cell centers span 40 x 32 x 12 m. A Z row is contiguous after X,
// so the vertical axis is the slice index in the GPU textures.
export const layout = {
  nx: 81,
  nz: 65,
  ny: 25,
  origin: [-20, -10, -1.5],
  pitch: 0.5,
  keys: 9,
  start: 6,
  step: 1.5,
}

// A second, coarser visibility field covers the rest of the forest. The
// original half-metre cove volume retains priority inside its footprint.
export const islandLayout = {
  nx: 101,
  nz: 107,
  ny: 15,
  origin: [-50, -33, -1.5],
  pitch: 1,
  keys: 0,
}

// The opt-in experiment bakes direct-light transport across the entire island.
// Match the day arc, using the same hour keys as the original cove study.
export const bounceLayout = {
  ...islandLayout,
  keys: layout.keys,
  start: layout.start,
  step: layout.step,
}

// A single R8 volume for near-field shelter, at 25 cm spacing. X is
// contiguous. Each horizontal XZ slice follows the previous one in Y.
export const leafLayout = { nx: 256, nz: 192, ny: 24, origin: [-32, 12, 0.5], pitch: 0.25, keys: 0 }
