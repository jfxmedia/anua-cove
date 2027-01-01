// Optional build-time experiment. Physics and every normal draw keep the
// original GLB indices. The extra attribute is owned by the render lane.
import { BufferAttribute } from 'three'

export const rockOrderKeys = ['granite', 'reef', 'tor', 'shard', 'pebble'].flatMap(id => [id, id + '-lo'])
const keys = new Set(rockOrderKeys)
const orders = new WeakMap()
let enabled = false
const compiledOrders = typeof ANUA_ROCK_DRAW_ORDERS === 'undefined' ? null : ANUA_ROCK_DRAW_ORDERS

export function rockOrderInput(geometry) {
  const index = geometry?.index
  const { position, normal, uv } = geometry?.attributes ?? {}
  if (!index || !(index.array instanceof Uint16Array || index.array instanceof Uint32Array) ||
      index.itemSize !== 1 || index.normalized || index.count % 3 ||
      !position || !normal || !uv) return
  const attrs = [index, position, normal, uv]
  if (attrs.some(a => a.isInterleavedBufferAttribute || a.normalized) ||
      [position, normal, uv].some((a, i) => !(a.array instanceof Float32Array) ||
        a.itemSize !== (i === 2 ? 2 : 3) || a.count !== position.count)) return
  // Prefix dimensions and element sizes so different byte layouts cannot
  // accidentally share a fingerprint. Hash the raw scan, before seating
  // or scale changes. No second asset request.
  const header = new Uint32Array(attrs.flatMap(a => [a.count, a.itemSize, a.array.BYTES_PER_ELEMENT]))
  const arrays = [header, ...attrs.map(a => a.array)]
  const bytes = new Uint8Array(arrays.reduce((n, a) => n + a.byteLength, 0))
  let at = 0
  for (const a of arrays) {
    bytes.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), at)
    at += a.byteLength
  }
  return bytes
}

export async function rockOrderHash(bytes, crypto = globalThis.crypto) {
  if (!bytes || !crypto?.subtle) return
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), v => v.toString(16).padStart(2, '0')).join('')
}

export function requestedRockOrders(search = globalThis.location?.search, table = compiledOrders) {
  return table && new URLSearchParams(search).get('rockIndexOrder') === '1' ? table : null
}

export async function installRockDrawOrder(key, geometry, entry, crypto = globalThis.crypto) {
  if (geometry) orders.delete(geometry)
  if (!keys.has(key) || !entry || entry.key !== key ||
      !/^[a-f0-9]{64}$/.test(entry.assetHash ?? '') ||
      !/^[a-f0-9]{64}$/.test(entry.sourceHash ?? '') ||
      !/^[a-f0-9]{64}$/.test(entry.permutationHash ?? '') ||
      !/^[a-f0-9]{64}$/.test(entry.drawHash ?? '')) return false
  const input = rockOrderInput(geometry), source = geometry?.index
  if (!input || source.count !== entry.count || source.array.BYTES_PER_ELEMENT !== entry.elementBytes) return false
  const triangles = source.count / 3, array = source.array, version = source.version
  const Ordinals = triangles <= 65536 ? Uint16Array : Uint32Array
  try {
    if (await rockOrderHash(input, crypto) !== entry.sourceHash) return false
    const raw = Uint8Array.from(atob(entry.data), c => c.charCodeAt(0))
    if (raw.byteLength !== triangles * Ordinals.BYTES_PER_ELEMENT ||
        await rockOrderHash(raw, crypto) !== entry.permutationHash) return false
    if (geometry.index !== source || source.array !== array || source.version !== version) return false
    const permutation = new Ordinals(raw.buffer), seen = new Uint8Array(triangles)
    const reordered = new array.constructor(array.length)
    // A bijection of triangle ordinals proves exact oriented face
    // parity even with duplicates, and ships only one word per face.
    for (let j = 0; j < triangles; j++) {
      const from = permutation[j]
      if (from >= triangles || seen[from]) return false
      seen[from] = 1
      reordered[j * 3] = array[from * 3]
      reordered[j * 3 + 1] = array[from * 3 + 1]
      reordered[j * 3 + 2] = array[from * 3 + 2]
    }
    if (await rockOrderHash(new Uint8Array(reordered.buffer), crypto) !== entry.drawHash ||
        geometry.index !== source || source.array !== array || source.version !== version) return false
    orders.set(geometry, { key, source, array, version, order: new BufferAttribute(reordered, 1) })
    enabled = true
    return true
  } catch {
    // No secure context, malformed bytes, or a stale asset: normal draw.
    return false
  }
}

export function rockDrawIndex(mesh, index, first, count) {
  if (!enabled || !mesh.isInstancedMesh || mesh.isBatchedMesh || mesh.isSkinnedMesh ||
      mesh.userData?.moving || mesh.userData?.movingBranch || first !== 0 || count !== index.count) return index
  const record = orders.get(mesh.geometry)
  if (!record || mesh.name !== record.key || record.source !== index ||
      record.array !== index.array || record.version !== index.version) return index
  const material = mesh.material, flags = material.defines
  if (!flags?.RUNOFF || !(flags.STONE || flags.PEBBLE || flags.STRANDED) ||
      flags.FOLIAGE || flags.FLOOR_PATCH || flags.RANGE_FADE ||
      material.transparent || material.alphaToCoverage || material.alphaTest > 0 ||
      !material.depthWrite || !material.depthTest) return index
  return record.order
}
