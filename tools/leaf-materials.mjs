// Bake leaf cuticle detail from the registered CC0 and authored plates.
// Keep the input normals outside public so each run starts from the originals.
// The albedo (including cutouts and droplet masks) is never re-encoded.
import sharp from 'sharp'

// Dry perceptual roughness. Art-directed estimates, varying further below
// with the condition of each blade, the vein network and its atlas region.
export const leafFinishes = {
  blade: .46, musa: .45, epiphyte: .54, parlor: .44, frond: .49,
  pachira: .46, ramon: .48, ridge: .47, monstera: .40, quequeste: .42,
  arum: .42, fern: .55, calathea: .46, bloom: .50,
}

export function sourceMap(name) {
  const leaf = name.endsWith('-n') && Object.hasOwn(leafFinishes, name.slice(0, -2))
  return (leaf ? 'tools/leaf-sources/' : 'public/assets/') + name + '.webp'
}

function finish(id, u, v) {
  if (id === 'blade' && u >= .5 && v >= .5) return .78 // litter
  if (id === 'musa' && u >= .5) return u < .75 ? .80 : .62 // dry blade, sheath
  if (id === 'epiphyte' && v >= .5) {
    if (u >= .75) return .78 // fallen
    if (u >= .5) return v < .75 ? .46 : .70 // round leaves, moss
    return u >= .125 && u < .25 ? .64 : .43 // air plant scales, tank and bract
  }
  if (id === 'ridge' && v < .5) return u < .5 ? .52 : .41 // trumpet, sea grape
  return leafFinishes[id]
}

const clamp = x => Math.max(0, Math.min(1, x))

// Preserve the source tangent convention. Blade uses increasing image Y,
// the other plates are GL normals. Reconstruct Z in the shader, leaving B
// for roughness and A for the existing transmission convention (64..244).
export function packLeaf(id, width, height, color, normal, hasTissue) {
  if (!Object.hasOwn(leafFinishes, id) || color.length !== width * height * 4 ||
      normal.length !== color.length) throw Error('Invalid leaf input: ' + id)
  const out = Buffer.alloc(color.length)
  const relief = new Float32Array(width * height)
  const ySign = id === 'blade' ? 1 : -1
  // Relative green brightness carries fine striations. Use the tissue
  // signal to raise opaque veins, including ones without a pigment change.
  for (let i = 0; i < relief.length; i++) {
    const k = 4 * i
    relief[i] = (.25 * color[k] + .75 * color[k + 1]) / 180 -
      (hasTissue ? .52 * (normal[k + 3] - 64) / 180 : 0)
  }
  // Never differentiate a leaf against empty background or wrap a row.
  const sample = (i, j) => color[4 * j + 3] >= 100 ? relief[j] : relief[i]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x, k = i * 4
      const dry = finish(id, x / width, y / height)
      if (color[k + 3] < 100) {
        out[k] = out[k + 1] = 128
        out[k + 2] = Math.round(255 * dry)
        out[k + 3] = hasTissue ? normal[k + 3] : 174
        continue
      }
      const l = x ? sample(i, i - 1) : relief[i]
      const r = x + 1 < width ? sample(i, i + 1) : relief[i]
      const t = y ? sample(i, i - width) : relief[i]
      const b = y + 1 < height ? sample(i, i + width) : relief[i]
      const vein = clamp(5 * (relief[i] - (l + r + t + b) * .25))
      const worn = clamp((color[k] - color[k + 1] + 10) / 45)
      const nx = (normal[k] - 128) * 1.06 + 127 * Math.tanh(.55 * (l - r))
      const ny = (normal[k + 1] - 128) * 1.06 + ySign * 127 * Math.tanh(.55 * (t - b))
      const nz = Math.max(10, normal[k + 2] - 128)
      const inverse = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz)
      const slope = 1 - nz * inverse
      // Four scans lack a thickness map. Give thin green lamina higher
      // transmission than the vascular ribs and senescent margins.
      const through = hasTissue ? (normal[k + 3] - 64) / 180 :
        clamp(.60 + .11 * (color[k + 1] - 95) / 80 - .28 * vein - .32 * worn - .34 * slope)
      const rough = dry + .18 * worn + .10 * vein + .12 * slope + .13 * (.55 - through)
      out[k] = Math.round(128 + 127 * nx * inverse)
      out[k + 1] = Math.round(128 + 127 * ny * inverse)
      out[k + 2] = Math.round(255 * Math.max(.32, Math.min(.90, rough)))
      out[k + 3] = hasTissue ? normal[k + 3] : 64 + 10 * Math.round(18 * through)
    }
  }
  return out
}

async function bake(id) {
  const rgba = file => sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const { data: color, info: { width, height } } = await rgba(sourceMap(id))
  const name = id + '-n'
  const source = sourceMap(name)
  const { hasAlpha } = await sharp(source).metadata()
  const { data: normal, info } = await rgba(source)
  if (info.width !== width || info.height !== height) throw Error('Mismatched atlas: ' + id)
  const data = packLeaf(id, width, height, color, normal, hasAlpha)
  const saved = await sharp(data, { raw: { width, height, channels: 4 } })
    .webp({ quality: 94, alphaQuality: 100, effort: 5 })
    .toFile('public/assets/' + name + '.webp')
  console.log(id, width, height, saved.size)
}

if (import.meta.main) {
  for (const id of Object.keys(leafFinishes)) await bake(id)
}
