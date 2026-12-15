import { TextureLoader, RepeatWrapping, SRGBColorSpace } from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const models = [
  'tree-lo',
  'leaves-lo',
  'fern-lo',
  'arum-lo',
  'calathea-lo',
  'granite',
  'reef-lo',
  'pebble-lo',
  'roots0',
  'moss1',
  'stick2',
]
const surfaces = [
  'sand',
  'earth',
  'bark',
  'tree',
  'frond',
  'pachira',
  'fern',
  'arum',
  'calathea',
  'granite',
  'reef',
  'pebble',
  'roots',
  'moss',
  'stick',
]
const images = [
  ...surfaces.flatMap((name) => [name, name + '-n']),
  'caustic',
  'sky',
  'capillary',
  'foam',
]
const imageName = (name) => name + (['capillary', 'foam'].includes(name) ? '.png' : '.webp')
export const files = [
  ...models.map((n) => n + '.glb'),
  ...images.map(imageName),
  'cove-creek.ogg',
  'cove-sea.ogg',
  'cove-leaves.ogg',
]
export const source = (name) => globalThis.inletFiles?.[name] || '/assets/' + name
export async function load() {
  const glb = new GLTFLoader(),
    loader = new TextureLoader()
  const meshes = {},
    maps = {}
  const jobs = [
    ...models.map((id) => async () => {
      const file = await glb.loadAsync(source(id + '.glb'))
      meshes[id] = file.scene.children[0].geometry
    }),
    ...images.map((id) => async () => {
      const img = await loader.loadAsync(source(imageName(id)))
      img.flipY = false
      img.wrapS = RepeatWrapping
      if (id !== 'sky') img.wrapT = RepeatWrapping
      if (surfaces.includes(id)) img.colorSpace = SRGBColorSpace
      img.anisotropy = 2
      maps[id] = img
    }),
  ]
  let i = 0
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (i < jobs.length) await jobs[i++]()
    }),
  )
  return { maps, meshes }
}
