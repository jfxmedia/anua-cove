// Offline conversion only. Inputs are the 1k glTF downloads and separate
// opacity maps from Poly Haven in the directories listed in public/credits.txt.
import { readFileSync as read, writeFileSync as save, existsSync, mkdirSync } from 'node:fs'
import { MeshoptSimplifier as opt } from 'meshoptimizer'
import sharp from 'sharp'
import { sourceMap } from './leaf-materials.mjs'
export const src = process.argv[2] || 'originals',
  out = 'public/assets/'
mkdirSync(out, { recursive: true })
await opt.ready
export async function map(file, target, size = 1024, alpha = null, quality = 86) {
  let t = sharp(file).resize({ width: size, withoutEnlargement: true })
  if (alpha) {
    const a = await sharp(alpha).greyscale().resize(size).raw().toBuffer()
    t = t.joinChannel(a, { raw: { width: size, height: size, channels: 1 } })
  }
  await t.webp({ quality, effort: 4, alphaQuality: 90 }).toFile(sourceMap(target))
}
export function mesh(folder, id, num, budget) {
  const d = JSON.parse(read(folder + '/model.gltf')),
    raw = read(folder + '/' + d.buffers[0].uri)
  const p = d.meshes[num].primitives[0]
  function acc(i, n = 1) {
    const a = d.accessors[i],
      v = d.bufferViews[a.bufferView],
      type = { 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType]
    return new type(raw.buffer, raw.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0), a.count * n)
  }
  const pos = acc(p.attributes.POSITION, 3),
    normal = acc(p.attributes.NORMAL, 3),
    uv = acc(p.attributes.TEXCOORD_0, 2)
  let ix = new Uint32Array(acc(p.indices))
  if (ix.length > budget * 3) [ix] = opt.simplify(ix, pos, 3, budget * 3, 0.045, ['RegularizeLight'])
  const [remap, count] = opt.compactMesh(ix)
  const buffers = [],
    views = [],
    accessors = []
  function add(a, n) {
    views.push({
      buffer: 0,
      byteOffset: buffers.reduce((sum, t) => sum + t.length, 0),
      byteLength: a.byteLength,
    })
    const info = {
      bufferView: views.length - 1,
      componentType: n === 1 ? 5123 : 5126,
      count: a.length / n,
      type: n === 1 ? 'SCALAR' : 'VEC' + n,
    }
    if (!accessors.length) {
      info.min = [Infinity, Infinity, Infinity]
      info.max = info.min.map(() => -Infinity)
      a.forEach((v, j) => {
        info.min[j % 3] = Math.min(info.min[j % 3], v)
        info.max[j % 3] = Math.max(info.max[j % 3], v)
      })
    }
    accessors.push(info)
    buffers.push(Buffer.from(a.buffer), Buffer.alloc((4 - (a.byteLength % 4)) % 4))
  }
  for (const [arr, n] of [
    [pos, 3],
    [normal, 3],
    [uv, 2],
  ]) {
    const dest = new Float32Array(count * n)
    for (let i = 0; i < remap.length; i++)
      if (remap[i] < count) for (let c = 0; c < n; c++) dest[remap[i] * n + c] = arr[i * n + c]
    add(dest, n)
  }
  if (count > 65535) throw Error('index range')
  add(new Uint16Array(ix), 1)
  const data = Buffer.concat(buffers)
  const doc = {
    asset: {
      version: '2.0',
      generator: 'Anua / meshoptimizer',
      copyright: 'CC0 Poly Haven ' + folder.split('/').pop(),
    },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: id }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3 }] }],
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: data.length }],
  }
  const json = JSON.stringify(doc),
    bytes = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4))
  const words = (...a) => Buffer.from(new Uint32Array(a).buffer)
  save(
    out + id + '.glb',
    Buffer.concat([
      words(0x46546c67, 2, 28 + bytes.length + data.length, bytes.length, 0x4e4f534a),
      bytes,
      words(data.length, 0x004e4942),
      data,
    ]),
  )
  console.log(id, count, ix.length / 3)
  return d
}
