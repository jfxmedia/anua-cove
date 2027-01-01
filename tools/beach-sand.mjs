// Run after the legacy terrain pack. Both 4K-JPG archives are CC0
// photogrammetry from ambientCG. See docs/FLORA.md for source links.
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import sharp from 'sharp'

const root = process.argv[2]
if (!root) throw Error('Pass the directory containing the two ambientCG archives')
const size = 1024, count = size * size
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const byte = v => Math.round(clamp(v, 0, 255))
const raw = { width: size, height: size, channels: 4 }

// Filter before changing the scan's contrast. Height, normal, colour and
// roughness must land at identical texel centres for parallax and pores.
async function plate(id, channel, mono = false) {
  const stem = id + '_4K-JPG'
  const jpg = execFileSync('unzip', ['-p', join(root, stem + '.zip'), stem + '_' + channel + '.jpg'],
    { maxBuffer: 64 * 1024 * 1024 })
  const image = sharp(jpg).resize(size, size, { kernel: 'lanczos3', fastShrinkOnLoad: false })
  return (mono ? image.greyscale() : image).raw().toBuffer()
}
function moments(data, start = 0, stride = 1) {
  let sum = 0, total = 0
  for (let i = start; i < data.length; i += stride) {
    sum += data[i]
    total += data[i] * data[i]
  }
  const mean = sum / count
  return { mean, sigma: Math.max(1, Math.sqrt(total / count - mean * mean)) }
}

for (const [id, name] of [['Ground057', 'sand'], ['Ground060', 'dune']]) {
  const color = await plate(id, 'Color')
  // Use the smooth scan's extra grain detail. Derive shell normals from
  // the filtered displacement so a shell ridge stays under its highlight.
  const normal = name === 'sand' ? await plate(id, 'NormalGL') : null
  const height = await plate(id, 'Displacement', true)
  const rough = await plate(id, 'Roughness', true)
  const rgb = [0, 1, 2].map(c => moments(color, c, 3))
  const palette = [214, 205, 190]
  const h = moments(height), r = moments(rough)
  const albedo = Buffer.alloc(count * 4), relief = Buffer.alloc(count * 4)
  // A common dry reference avoids visible patches where the two scans
  // meet. Leave darkening and the thin reflective film to the solver.
  const gain = clamp(10 / rgb[1].sigma, .46, 1.5)
  const z = j => height[j] * 24 / h.sigma
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < 3; c++) {
      const delta = (color[i * 3 + c] - rgb[c].mean) * gain
      albedo[i * 4 + c] = byte(palette[c] + clamp(delta, -78, 39))
    }
    // A short ladder of matte values keeps full-resolution roughness
    // cheap in WebP's separate lossless alpha stream.
    albedo[i * 4 + 3] = byte(227 + 6 * Math.round(clamp((rough[i] - r.mean) * 1.45 / r.sigma, -7, 4)))
    relief[i * 4 + 3] = byte(133 + 4 * Math.round(clamp((height[i] - h.mean) * 6 / h.sigma, -25, 25)))
  }
  for (let i = 0; i < count; i++) {
    const x = i % size, row = i - x
    const dx = z(row + (x + size - 1) % size) - z(row + (x + 1) % size)
    const dy = z((i + size) % count) - z((i + count - size) % count)
    // Positive GL green points toward the preceding row. Use unquantized
    // heights and wrap both axes before WebP encoding.
    const nx = normal ? .004 * dx + .0045 * (normal[i * 3] - 127.5) : .006 * dx
    const ny = normal ? .004 * dy + .0045 * (normal[i * 3 + 1] - 127.5) : .006 * dy
    const scale = 127.5 / Math.sqrt(1 + nx * nx + ny * ny)
    relief[i * 4] = byte(127.5 + scale * nx)
    relief[i * 4 + 1] = byte(127.5 + scale * ny)
    relief[i * 4 + 2] = byte(127.5 + scale)
  }
  for (const [suffix, map, quality] of [['', albedo, 84], ['-n', relief, 89]]) {
    const path = 'public/assets/' + name + suffix + '.webp'
    const output = await sharp(map, { raw }).webp({ quality, effort: 5 }).toFile(path)
    console.log(path, output.size)
  }
}
