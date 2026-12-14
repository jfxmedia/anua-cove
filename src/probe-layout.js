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
