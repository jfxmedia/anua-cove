import * as T from 'three'

// The ocean, spilling lip and stone splash must agree on the layout.
// A single array keeps both full mip chains on the portable path.
export const seaMapsGLSL = `
#ifdef SEPARATE_SEA
uniform sampler2D foamMap,chopMap;
vec4 foamAt(vec2 p){return texture(foamMap,p);}
vec4 foamAt(vec2 p,float level){return textureLod(foamMap,p,level);}
vec4 chopAt(vec2 p){return texture(chopMap,p);}
vec4 chopAt(vec2 p,float level){return textureLod(chopMap,p,level);}
float foamWidth(){return float(textureSize(foamMap,0).x);}
#else
uniform highp sampler2DArray seaMaps;
vec4 foamAt(vec2 p){return texture(seaMaps,vec3(p,0.));}
vec4 foamAt(vec2 p,float level){return textureLod(seaMaps,vec3(p,0.),level);}
vec4 chopAt(vec2 p){return texture(seaMaps,vec3(p,1.));}
vec4 chopAt(vec2 p,float level){return textureLod(seaMaps,vec3(p,1.),level);}
float foamWidth(){return float(textureSize(seaMaps,0).x);}
#endif
`

export function seaDefines(uniforms) {
  return uniforms.foamMap ? { SEPARATE_SEA: 1 } : {}
}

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
  const sea = renderer.capabilities?.separateSea ? null : stack(renderer, [tex.foam, tex.capillary])
  return {
    terrain,
    sea,
    dispose() {
      terrain.dispose()
      sea?.dispose()
    },
  }
}
