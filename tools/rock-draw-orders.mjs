// Offline only; embed optional render-index data into the diagnostic JS.
// No source asset writes, generated files, runtime meshopt, or network fetch.
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Matrix4, Vector3 } from 'three'
import { MeshoptEncoder } from 'meshoptimizer'
import { rockOrderInput, rockOrderKeys } from '../src/rock-draw-order.js'

const sha = bytes => createHash('sha256').update(bytes).digest('hex')

const faceKey = (indices, i) => indices[i] + ',' + indices[i + 1] + ',' + indices[i + 2]

export function orientedFaces(indices) {
  const faces = new Map()
  for (let i = 0; i < indices.length; i += 3) {
    const key = faceKey(indices, i)
    faces.set(key, (faces.get(key) ?? 0) + 1)
  }
  return faces
}

export function sameFaces(before, after) {
  if (before.length !== after.length) return false
  const a = orientedFaces(before), b = orientedFaces(after)
  return a.size === b.size && Array.from(a).every(([key, n]) => b.get(key) === n)
}

export function optimizedOrder(index, encoder = MeshoptEncoder) {
  const sequence = new Uint32Array(index)
  const [remap, count] = encoder.reorderMesh(sequence, true, false)
  const inverse = new Uint32Array(count)
  for (let i = 0; i < remap.length; i++) if (remap[i] < count) inverse[remap[i]] = i
  // Undo vertex-fetch remapping: only triangle order changes. All vertex
  // and physical data stays byte-for-byte identical to the authored scan.
  const reordered = new index.constructor(sequence.length)
  for (let i = 0; i < sequence.length; i++) reordered[i] = inverse[sequence[i]]
  if (!sameFaces(index, reordered)) throw Error('Rock draw-order face parity failed')
  return reordered
}

export function trianglePermutation(index, order) {
  if (!sameFaces(index, order)) throw Error('Rock draw-order face parity failed')
  const faces = new Map()
  for (let i = 0; i < index.length; i += 3) {
    const key = faceKey(index, i)
    if (!faces.has(key)) faces.set(key, [])
    faces.get(key).push(i / 3)
  }
  const Type = index.length / 3 <= 65536 ? Uint16Array : Uint32Array
  const ordinals = new Type(index.length / 3)
  for (let i = 0; i < order.length; i += 3)
    ordinals[i / 3] = faces.get(faceKey(order, i)).pop()
  return ordinals
}

// Coincident scan faces can carry different UVs/normals even when every
// position matches. Preserve their original relative order, including
// coincidences after the loader's upright-seat normalization. This does
// not prove parity for near-coplanar surfaces at finite GPU depth, so the
// experiment still requires a frozen color/depth comparison.
export function coincidentGroups(g) {
  g.computeBoundingBox()
  const box = g.boundingBox, center = box.getCenter(new Vector3()), size = box.getSize(new Vector3())
  const k = 1 / Math.max(size.x, size.z)
  const position = g.attributes.position.clone()
    .applyMatrix4(new Matrix4().makeTranslation(-center.x, -box.min.y, -center.z))
    .applyMatrix4(new Matrix4().makeScale(k, k, k))
  const p = position.array, index = g.index.array
  const vertices = Array.from({length: position.count}, (_, i) =>
    p[i * 3] + ',' + p[i * 3 + 1] + ',' + p[i * 3 + 2])
  const faces = new Map()
  for (let i = 0; i < index.length; i += 3) {
    const key = [vertices[index[i]], vertices[index[i + 1]], vertices[index[i + 2]]].sort().join(';')
    if (!faces.has(key)) faces.set(key, [])
    faces.get(key).push(i / 3)
  }
  return Array.from(faces.values()).filter(group => group.length > 1)
}

export function retainCoincidentOrder(g, permutation) {
  const groups = coincidentGroups(g)
  if (!groups.length) return
  const slots = new Uint32Array(permutation.length)
  for (let i = 0; i < permutation.length; i++) slots[permutation[i]] = i
  for (const group of groups) {
    const destinations = group.map(source => slots[source]).sort((a,b) => a - b)
    group.forEach((source, i) => permutation[destinations[i]] = source)
  }
}

export async function buildRockOrders(root = new URL('../public/assets/', import.meta.url), ids = rockOrderKeys) {
  await MeshoptEncoder.ready
  const loader = new GLTFLoader(), table = {}
  for (const key of ids) {
    if (!rockOrderKeys.includes(key)) throw Error('Invalid rock draw-order asset ' + key)
    const raw = await readFile(new URL(key + '.glb', root))
    const gltf = await loader.parseAsync(Uint8Array.from(raw).buffer, '')
    const g = gltf.scene.children[0]?.geometry
    const input = g && rockOrderInput(g)
    if (!input) throw Error('Unsupported rock draw-order asset ' + key)
    const index = g.index.array, order = optimizedOrder(index)
    const permutation = trianglePermutation(index, order)
    retainCoincidentOrder(g, permutation)
    const final = new index.constructor(index.length)
    for (let i = 0; i < permutation.length; i++)
      for (let j = 0; j < 3; j++) final[i * 3 + j] = index[permutation[i] * 3 + j]
    if (!sameFaces(index, final)) throw Error('Rock draw-order face parity failed after tie preservation')
    const bytes = new Uint8Array(permutation.buffer, permutation.byteOffset, permutation.byteLength)
    table[key] = {
      key, assetHash: sha(raw), sourceHash: sha(input), permutationHash: sha(bytes),
      drawHash: sha(new Uint8Array(final.buffer, final.byteOffset, final.byteLength)),
      count: index.length, elementBytes: index.BYTES_PER_ELEMENT, data: Buffer.from(bytes).toString('base64'),
    }
    g.dispose()
  }
  return table
}
