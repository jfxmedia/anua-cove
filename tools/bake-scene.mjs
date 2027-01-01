import { ridgeTrees } from '../src/ridge-trees.js'
import { easternForest } from '../src/eastern-forest.js'
import { wetAssets } from '../src/wet-assets.js'
// Export the actual high-detail, rest-pose cove to the offline Embree tracer.
// Run from the project root. No browser or original source scans required.
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { readFile, open } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { placements, land } from '../src/coast.js'
import { assets, geology, terrain, scenery } from '../src/geometry.js'
import { plant } from '../src/vegetation.js'
import { groundCover } from '../src/understory.js'
import { Swash } from '../src/swash.js'
import { atmosphere } from '../src/atmosphere.js'
import { layout, islandLayout, leafLayout, bounceLayout } from '../src/probe-layout.js'

const dir = process.argv[2]
if (!dir) throw Error('Pass a scratch directory as the first argument')
const shelter = process.argv.includes('--shelter')
const bounce = process.argv.includes('--bounce')
const island = shelter || bounce || process.argv.includes('--island')
const {
  nx,
  nz,
  ny,
  origin,
  pitch,
  keys: directions,
  start,
  step,
} = shelter ? leafLayout : bounce ? bounceLayout : island ? islandLayout : layout
const keys = process.argv.includes('--sky-only') ? 0 : directions
const output = await open(join(dir, 'scene.bin'), 'w')
const put = (a) => output.writeFile(Buffer.from(a.buffer, a.byteOffset, a.byteLength))
const index = (...a) => put(new Uint32Array(a))
const vector = (...a) => put(new Float32Array(a))
await index(nx, nz, ny, keys)
await vector(...origin, pitch)
const { u, clock } = atmosphere(null)
for (let k = 0; k < keys; k++) {
  // At exactly 18:00 the game hands the light over to the rising moon.
  const hour = start + k * step
  clock(bounce ? Math.min(hour, 18 - 1e-6) : hour)
  await vector(...u.sun.value.toArray())
}
const floors = []
for (let z = 0; z < nz; z++)
  for (let x = 0; x < nx; x++) floors.push(land(origin[0] + pitch * x, origin[1] + pitch * z))
await put(new Float32Array(floors))

// Reuse normalization, procedural placement, instancing and UV orientation.
// Skip decoding runtime textures in the browser-only part of the loader.
T.TextureLoader.prototype.loadAsync = async () => new T.Texture()
GLTFLoader.prototype.loadAsync = async function (path) {
  if (path.endsWith('traveler.glb')) return { scene: null }
  const b = await readFile(join('public', path))
  return this.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '')
}
const scene = new T.Scene(),
  tile = placements()
const loaded = await assets(() => {})
const env = scenery(scene, { multisample: { value: true } }, loaded, new Swash(), [], false)
terrain(env)
geology(env, tile.rocks)
plant(env, tile.palms)
groundCover(env)
env.flush()
if (island) easternForest(env)
ridgeTrees(env, null, !island)
scene.updateMatrixWorld()
const byMat = new Map()
scene.traverse((o) => {
  if (!o.isMesh) return
  const f = o.material.defines,
    id = o.material.name
  if (
    f.CANOPY ||
    f.HEADLAND ||
    f.GRASS ||
    f.STALK ||
    f.STRANDED ||
    f.MOSS ||
    id === 'chip' ||
    id === 'stick' ||
    f.BLOOM
  )
    return
  if (!byMat.has(id)) byMat.set(id, { f, objects: [] })
  byMat.get(id).objects.push(o)
})
await index(byMat.size)
for (const [id, { f, objects }] of byMat) {
  const texId = wetAssets[id]?.material || id
  const tex = sharp('public/assets/' + texId + '.webp')
  if (loaded.tex[texId].flipY) tex.flip()
  const image = await tex.resize(256, 256, { fit: 'fill' }).ensureAlpha().raw().toBuffer()
  // The study's cove-only sand estimate predates the rest of the island.
  // For the optional GI bake, reuse the actual soil mask and height to
  // address a palette of diffuse responses, also on the lee beach.
  const palette = bounce && f.GROUND
  if (palette) {
    // Average dry shell sand in linear light, including the pore shading.
    const sand = [0.64, 0.59, 0.5],
      floor = [0.047, 0.106, 0.101],
      soil = [0.105, 0.069, 0.037]
    for (let z = 0; z < 256; z++)
      for (let x = 0; x < 256; x++) {
        const at = 4 * (x + 256 * z)
        for (let c = 0; c < 3; c++) {
          const shore = sand[c] + ((floor[c] - sand[c]) * z) / 255
          image[at + c] = Math.round(255 * Math.sqrt(shore + ((soil[c] - shore) * x) / 255))
        }
        image[at + 3] = 255
      }
  }
  const groups = []
  let nv = 0,
    nt = 0
  for (const o of objects) {
    const { geometry: g } = o
    if (!g.boundingBox) g.computeBoundingBox()
    for (let i = 0; i < (o.isInstancedMesh ? o.count : 1); i++) {
      const m = new T.Matrix4()
      if (o.isInstancedMesh) o.getMatrixAt(i, m)
      m.premultiply(o.matrixWorld)
      const b = g.boundingBox.clone().applyMatrix4(m)
      // Bound the offline tracer to the probe volume and its surrounding canopy.
      if (island && (b.min.x > 85 || b.max.x < -85 || b.max.z < -68 || b.min.z > 108)) continue
      if (!island && (b.min.x > 28 || b.max.x < -28 || b.max.z < -16 || b.min.z > 31)) continue
      groups.push({ g, m })
      nv += g.attributes.position.count
      nt += g.index.count / 3
    }
  }
  await index(nv, nt, palette ? 0 : f.GROUND ? 1 : f.FOLIAGE ? 2 : 0)
  await output.writeFile(image)
  const verts = new Float32Array(nv * 5),
    tri = new Uint32Array(nt * 3)
  const v = new T.Vector3()
  let j = 0,
    l = 0
  for (const { g, m } of groups) {
    const { position: p, uv } = g.attributes
    for (const k of g.index.array) tri[l++] = k + j
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i)
        .applyMatrix4(m)
        .toArray(verts, j * 5)
      if (palette) {
        const encode = (value) => (0.5 + 255 * T.MathUtils.clamp(value, 0, 1)) / 256
        verts[j * 5 + 3] = encode(g.attributes.shade.getX(i))
        verts[j * 5 + 4] = encode(0.6 - v.y * 3.4)
      } else if (uv) {
        verts[j * 5 + 3] = uv.getX(i)
        verts[j * 5 + 4] = uv.getY(i)
      }
      j++
    }
  }
  await put(verts)
  await put(tri)
  console.log(id, nt)
}
await output.close()
