import { DataTexture, RGBAFormat, LinearFilter } from 'three'
import { land, smooth } from './coast.js'
import { moistureAt } from './forest-climate.js'

// Two metres per texel. Leave an empty border around the eastern tree
// population so clamped reads over the open ocean always see clear sky.
export const ridge = { x: -64, z: -248, pitch: 2, width: 592, height: 328 }

// The shadow, leaf and atmospheric passes all use these same coordinates.
export const climateGLSL = `
uniform sampler2D ridgeCover;
vec4 forestClimate(vec2 p){
 vec2 st=(p-vec2(${ridge.x}.,${ridge.z}.))/vec2(${ridge.width * ridge.pitch}.,${ridge.height * ridge.pitch}.);
 return textureLod(ridgeCover,st,0.)*vec4(1.,255.,127.5,1.);
}
`
// R is crown closure, G is the top in metres, B is floor in half metres
// and A is retained moisture. Draw selection never changes this field.
export function crownCover() {
  const { width, height, pitch } = ridge
  const data = new Uint8Array(width * height * 4)
  const texture = new DataTexture(data, width, height, RGBAFormat)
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
        const k = 4 * (j * width + i)
        const cover = 0.86 * w * w * (3 - 2 * w)
        data[k] += Math.round((255 - data[k]) * cover)
        data[k + 1] = Math.max(data[k + 1], Math.min(255, Math.round(top)))
      }
    }
  }
  // Sample each sheltered cell and its immediate neighbours only once.
  // Keeping one ring of floor data outside the last crown prevents filtered
  // lookups from dropping to sea level at a forest edge.
  function finish() {
    const beds = new Float32Array(width * height).fill(NaN)
    function bed(i, j) {
      const n = j * width + i
      if (Number.isNaN(beds[n])) {
        const h = land(ridge.x + (i + 0.5) * pitch, ridge.z + (j + 0.5) * pitch)
        beds[n] = h
        data[n * 4 + 2] = Math.max(0, Math.min(255, Math.round(2 * h)))
      }
      return beds[n]
    }
    for (let j = 1; j < height - 1; j++) for (let i = 1; i < width - 1; i++) {
      const k = 4 * (j * width + i)
      if (!data[k]) continue
      const h = bed(i, j)
      const basin = (bed(i - 1, j) + bed(i + 1, j) + bed(i, j - 1) + bed(i, j + 1)) / 4 - h
      const moisture = moistureAt(ridge.x + (i + 0.5) * pitch, ridge.z + (j + 0.5) * pitch, h, basin)
      data[k + 3] = Math.round(255 * moisture)
    }
    texture.needsUpdate = true
  }
  return { texture, stamp, finish }
}

// CPU equivalent of the filtered crown sample in the rain vertex shader.
// No GPU readback. R is fractional cover, G is the top in metres.
export function crownClosure(texture, x, y, z) {
  const data = texture?.image?.data
  if (!data) return 0
  const u = (x - ridge.x) / ridge.pitch - .5
  const v = (z - ridge.z) / ridge.pitch - .5
  const i = Math.floor(u), j = Math.floor(v)
  if (i < 0 || j < 0 || i >= ridge.width - 1 || j >= ridge.height - 1) return 0
  const k = 4 * (j * ridge.width + i), stride = 4 * ridge.width
  const fx = u - i, fz = v - j
  function sample(a) {
    const b = a + stride
    return (data[a] + fx * (data[a + 4] - data[a])) * (1 - fz) +
      (data[b] + fx * (data[b + 4] - data[b])) * fz
  }
  return sample(k) / 255 * smooth(0, 1.5, sample(k + 1) - y)
}
