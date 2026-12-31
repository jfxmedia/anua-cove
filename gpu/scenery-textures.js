import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { read, VK_FORMAT_ASTC_8x8_UNORM_BLOCK, KHR_SUPERCOMPRESSION_ZSTD } from 'three/addons/libs/ktx-parse.module.js'
import { ZSTDDecoder } from 'three/addons/libs/zstddec.module.js'
import { CompressedTexture, RGBA_ASTC_4x4_Format, RGBA_ASTC_8x8_Format, RGBA_BPTC_Format, RGB_ETC2_Format } from 'three'
import { sceneryMaps, foliageMaps, foliageBlock } from '../src/scenery-maps.js'

export function compressionLabel(format) {
  return ({
    [RGBA_ASTC_8x8_Format]: 'ASTC8x8',
    [RGBA_ASTC_4x4_Format]: 'ASTC4x4',
    [RGBA_BPTC_Format]: 'BC7',
    [RGB_ETC2_Format]: 'ETC2',
  })[format] ?? 'format-' + format
}

// Use the granted device feature, not the adapter's advertised ceiling.
// ASTC foliage is direct, high-quality linear RGBA including the full
// alpha mip chain; no Basis transcode or resolution reduction on device.
export function scenerySource(id, features, foliage) {
  if (foliage && features?.has('texture-compression-astc') && foliageMaps.has(id))
    return { file: id + '-astc.ktx2', formats: [foliageBlock(id) === 8 ? RGBA_ASTC_8x8_Format : RGBA_ASTC_4x4_Format] }
  if (!sceneryMaps.has(id)) return
  const formats = []
  if (features?.has('texture-compression-bc')) formats.push(RGBA_BPTC_Format)
  if (features?.has('texture-compression-etc2')) formats.push(RGB_ETC2_Format)
  if (formats.length) return { file: id + '.ktx2', formats }
}

// Three's KTX2Loader maps native ASTC 4x4 and 6x6 only. Use its parser and
// Zstd decoder for the other block footprint. Validate before allocating.
async function broadLeaf(buffer, size) {
  const ktx = read(new Uint8Array(buffer))
  if (ktx.vkFormat !== VK_FORMAT_ASTC_8x8_UNORM_BLOCK ||
      ktx.supercompressionScheme !== KHR_SUPERCOMPRESSION_ZSTD ||
      ktx.pixelWidth !== size || ktx.pixelHeight !== size ||
      ktx.levels.length !== Math.log2(size) + 1) return
  const decoder = new ZSTDDecoder()
  await decoder.init()
  const mips = ktx.levels.map(({ levelData, uncompressedByteLength }, i) => {
    const width = size >> i
    const bytes = Math.ceil(width / 8) ** 2 * 16
    if (bytes !== uncompressedByteLength) throw Error('Invalid ASTC mip')
    const data = decoder.decode(levelData, bytes)
    if (data.length !== bytes) throw Error('Incomplete ASTC mip')
    return { data, width, height: width }
  })
  const texture = new CompressedTexture(mips, size, size, RGBA_ASTC_8x8_Format)
  texture.needsUpdate = true
  return texture
}

// Full reference, portable HTML and unsupported GPUs keep original WebP.
export function compressedScenery(features, full, foliage = false) {
  if (full || globalThis.anuaFiles || !features ||
      ![...sceneryMaps, ...foliageMaps].some(id => scenerySource(id, features, foliage))) return
  const loader = new KTX2Loader().setWorkerLimit(2)
  loader.detectSupport({ isWebGPURenderer: true, hasFeature: (name) => features.has(name) })
  return {
    async load(id) {
      const source = scenerySource(id, features, foliage)
      if (!source) return
      try {
        // Give the 4K chain time to arrive on mobile. Cancel stalled
        // transfers before starting the full-size fallback for this map.
        const signal = AbortSignal.timeout(foliageMaps.has(id) ? 30000 : 8000)
        const response = await fetch('./assets/' + source.file, { signal })
        if (!response.ok) return
        const buffer = await response.arrayBuffer()
        if (source.formats[0] === RGBA_ASTC_8x8_Format)
          return await broadLeaf(buffer, id === 'frond' ? 4096 : 2048)
        const t = await new Promise((resolve, reject) => loader.parse(buffer, resolve, reject))
        if (source.formats.includes(t?.format)) return t
        t?.dispose()
      } catch {
        // The original WebP remains available on fetch or decode failure.
      }
    },
    dispose: () => loader.dispose(),
  }
}
