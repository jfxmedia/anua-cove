import * as T from 'three'

// WebGL 2 guarantees only 16 fragment texture units, including shadows.
// A layer has its own complete mip chain and wraps independently. Upload
// straight from the same decoded images, retaining linear data in alpha
// (height and roughness) without a premultiplied canvas round-trip.
function stack(renderer, layers) {
  const first = layers[0]
  const { width, height } = first.image
  for (const layer of layers) {
    if (
      layer.image.width !== width ||
      layer.image.height !== height ||
      layer.flipY ||
      layer.wrapS !== first.wrapS ||
      layer.wrapT !== first.wrapT ||
      layer.colorSpace !== first.colorSpace
    )
      throw Error('Incompatible material layers')
  }
  const texture = new T.DataArrayTexture(null, width, height, layers.length)
  texture.wrapS = first.wrapS
  texture.wrapT = first.wrapT
  texture.magFilter = first.magFilter
  texture.minFilter = first.minFilter
  texture.anisotropy = Math.max(...layers.map((layer) => layer.anisotropy))
  texture.generateMipmaps = true
  texture.mipmapsAutoUpdate = false
  // Allocate immutable storage once. Only generate mipmaps after the last
  // layer has been filled. Context restoration reloads the original assets.
  texture.source.dataReady = false
  texture.needsUpdate = true
  renderer.initTexture(texture)
  layers.forEach((layer, index) => {
    texture.mipmapsAutoUpdate = index === layers.length - 1
    renderer.copyTextureToTexture(layer, texture, null, new T.Vector3(0, 0, index))
  })
  return texture
}

export function materialArrays(renderer, tex) {
  const terrain = stack(renderer, [
    tex.sand,
    tex['sand-n'],
    tex.dune,
    tex['dune-n'],
    tex.earth,
    tex['earth-n'],
  ])
  const sea = stack(renderer, [tex.foam, tex.capillary])
  return {
    terrain,
    sea,
    dispose() {
      terrain.dispose()
      sea.dispose()
    },
  }
}
