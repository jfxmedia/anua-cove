import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { RGBA_ASTC_4x4_Format, RGBA_BPTC_Format, RGB_ETC2_Format } from 'three'
import { sceneryMaps, foliageMaps } from '../src/scenery-maps.js'

export function compressionLabel(format) {
  return ({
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
    return { file: id + '-astc.ktx2', formats: [RGBA_ASTC_4x4_Format] }
  if (!sceneryMaps.has(id)) return
  const formats = []
  if (features?.has('texture-compression-bc')) formats.push(RGBA_BPTC_Format)
  if (features?.has('texture-compression-etc2')) formats.push(RGB_ETC2_Format)
  if (formats.length) return { file: id + '.ktx2', formats }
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
      let deadline
      try {
        const t = await Promise.race([
          loader.loadAsync('./assets/' + source.file),
          new Promise((resolve) => { deadline = setTimeout(resolve, 8000) }),
        ])
        if (source.formats.includes(t?.format)) return t
        t?.dispose()
      } catch {
        // The original WebP remains available on fetch or decode failure.
      } finally {
        clearTimeout(deadline)
      }
    },
    dispose: () => loader.dispose(),
  }
}
