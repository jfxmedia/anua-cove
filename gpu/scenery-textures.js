import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { RGBA_BPTC_Format, RGB_ETC2_Format } from 'three'
import { sceneryMaps } from '../src/scenery-maps.js'

// Use the device actually granted to this view. No extra network or worker
// dependencies for the full reference, portable HTML or unsupported GPUs.
export function compressedScenery(features, full) {
  if (
    full ||
    globalThis.anuaFiles ||
    !features ||
    (!features.has('texture-compression-bc') && !features.has('texture-compression-etc2'))
  )
    return
  const loader = new KTX2Loader().setWorkerLimit(2)
  loader.detectSupport({ isWebGPURenderer: true, hasFeature: (name) => features.has(name) })
  return {
    async load(id) {
      if (!sceneryMaps.has(id)) return
      let deadline
      try {
        const t = await Promise.race([
          loader.loadAsync('./assets/' + id + '.ktx2'),
          new Promise((resolve) => {
            deadline = setTimeout(resolve, 8000)
          }),
        ])
        if (t?.format === RGBA_BPTC_Format || t?.format === RGB_ETC2_Format) return t
      } catch {
        // The original WebP remains available on fetch or transcode failure.
      } finally {
        clearTimeout(deadline)
      }
    },
    dispose: () => loader.dispose(),
  }
}
