// Run only in a Node build process. Enumerate the real materials, including
// auxiliary passes and both shadow layers, from one deterministic island.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { assets } from '../src/geometry.js'
import { Walker } from '../src/physics.js'
import { createView } from '../src/renderer.js'
import { createStudy } from '../water/study.js'
import { shaderKey, definesFor } from '../gpu/layout.js'
import { seaProfileVariants } from '../src/sea-profile.js'

export async function catalogue() {
  const programs = new Map()
  // Shading is independent of the colour pixels. Only the original atlas
  // dimensions and loaded meshes are required to select the shader variants.
  T.TextureLoader.prototype.loadAsync = async (path) => {
    const { width, height } = await sharp(join('public', path)).metadata()
    return new T.Texture({ width, height })
  }
  GLTFLoader.prototype.loadAsync = async function (path) {
    const data = await readFile(join('public', path))
    return this.parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.length), '')
  }
  globalThis.location = { search: '' }
  globalThis.requestAnimationFrame = (callback) => setImmediate(callback)
  globalThis.document = {
    createElement() {
      return {
        getContext() {
          return {
            drawImage() {},
            getImageData(x, y, w, h) {
              return { data: new Uint8ClampedArray(w * h * 4) }
            },
          }
        },
      }
    },
  }
  let target = null
  function record(o, defines) {
    const m = o.material
    const key = shaderKey(o, defines)
    const def = { defines, vert: m.vertexShader, frag: m.fragmentShader }
    const previous = programs.get(key)
    if (
      previous &&
      (previous.vert !== def.vert ||
        previous.frag !== def.frag ||
        JSON.stringify(previous.defines) !== JSON.stringify(def.defines))
    )
      throw Error('Shader ID collision')
    programs.set(key, { ...def, label: m.name || o.name || key })
  }
  function collect(scene) {
    scene.traverse((o) => {
      if (!o.material?.isShaderMaterial) return
      const defines = definesFor(o)
      record(o, defines)
      // Same material and motion arithmetic with an optional one-float
      // global pivot ID on the mobile geometry.
      if (defines.FLEX && !defines.SOFT && !defines.USE_INSTANCING && !defines.USE_SKINNING)
        record(o, { ...defines, PACKED_HINGE: 1 })
      if (o.material.fragmentShader.includes('#ifdef SPATIAL_UPSCALE'))
        record(o, { ...defines, SPATIAL_UPSCALE: 1 })
      if (o.material.fragmentShader.includes('#ifdef SEA_PROFILE_FOAM_TAIL'))
        for (const variant of seaProfileVariants(defines)) record(o, variant)
      if (o.material.fragmentShader.includes('#ifdef SEPARATE_SEA'))
        record(o, { SEPARATE_SEA: 1, ...defines })
    })
  }
  const renderer = {
    info: { reset() {} },
    wind: () => ({ texture: new T.Texture(), update() {} }),
    extensions: { has: () => false },
    capabilities: { maxSamples: 4 },
    domElement: { width: 320, height: 180 },
    getRenderTarget: () => target,
    setRenderTarget(t) {
      target = t
    },
    setClearColor() {},
    getClearColor() {},
    getClearAlpha() {},
    initTexture() {},
    initRenderTarget() {},
    copyTextureToTexture() {},
    compileAsync: collect,
    batch: (draw) => draw(),
    render: collect,
  }
  const data = await assets(() => {})
  data.study = createStudy()
  const view = createView(renderer, data, true)
  await view.prepare(9.7, () => {})
  view.resize(256, 144, 320 / 180, 320, 180)
  const player = new Walker(
    view.colliders,
    () => {},
    () => {},
    (x, z, t) => view.swash.level(x, z, t),
  )
  view.render(player, 1.3, 9.7)
  return Object.fromEntries(programs)
}
