import { DataTexture, RGFormat, LinearFilter } from 'three'

// Two metres per texel. Leave an empty border around the eastern tree
// population so clamped reads over the open ocean always see clear sky.
export const ridge = { x: -64, z: -248, pitch: 2, width: 592, height: 328 }

// Build once from the very same crowns as the distant cards. R is the
// fraction of sky covered, G the top of the crown in metres. This is
// diffuse shelter, independent of which trees the current view submits.
export function crownCover() {
  const { width, height, pitch } = ridge
  const data = new Uint8Array(width * height * 2)
  const texture = new DataTexture(data, width, height, RGFormat)
  texture.minFilter = texture.magFilter = LinearFilter
  texture.needsUpdate = true

  function stamp(x, z, top, radius) {
    const u = (x - ridge.x) / pitch - 0.5
    const v = (z - ridge.z) / pitch - 0.5
    const r = radius / pitch
    for (let j = Math.max(0, Math.ceil(v - r)); j <= Math.min(height - 1, v + r); j++) {
      for (let i = Math.max(0, Math.ceil(u - r)); i <= Math.min(width - 1, u + r); i++) {
        const w = 1 - ((i - u) ** 2 + (j - v) ** 2) / (r * r)
        if (w <= 0) continue
        const k = 2 * (j * width + i)
        const cover = 0.86 * w * w * (3 - 2 * w)
        data[k] += Math.round((255 - data[k]) * cover)
        data[k + 1] = Math.max(data[k + 1], Math.min(255, Math.round(top)))
      }
    }
  }
  return { texture, stamp }
}
