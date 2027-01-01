import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash, webcrypto } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { buildRockOrders, sameFaces, trianglePermutation, coincidentGroups } from '../tools/rock-draw-orders.mjs'
import { installRockDrawOrder, requestedRockOrders, rockDrawIndex, rockOrderKeys } from '../src/rock-draw-order.js'
import { geometryBuffers } from '../gpu/buffers.js'

const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const table = await buildRockOrders()
const load = async key => {
  const raw = await readFile(new URL('../public/assets/' + key + '.glb', import.meta.url))
  const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(raw).buffer, '')
  return { raw, geometry: gltf.scene.children[0].geometry }
}
function rocks(g, key) {
  const material = new T.ShaderMaterial({ defines: { STONE: 1, RUNOFF: 1, DOUBLE: 1 } })
  const mesh = new T.InstancedMesh(g, material, 2)
  mesh.name = key
  return mesh
}
function fifo(sequence, capacity) {
  const cache = []
  let misses = 0
  for (const v of sequence) if (!cache.includes(v)) {
    misses++
    cache.push(v)
    if (cache.length > capacity) cache.shift()
  }
  return misses
}
const selected = (mesh, first = 0, count = mesh.geometry.index.count) =>
  rockDrawIndex(mesh, mesh.geometry.index, first, count)

test('locked meshoptimizer produces shared, exact draw-only orders from the actual source scans', async () => {
  assert.deepEqual(Object.keys(table), rockOrderKeys)
  assert.deepEqual(table, await buildRockOrders())
  assert.equal(requestedRockOrders('', table), null)
  assert.equal(requestedRockOrders('?rockIndexOrder=0', table), null)
  assert.equal(requestedRockOrders('?rockIndexOrder=1', table), table)
  let before = 0, after = 0
  for (const key of rockOrderKeys) {
    const { raw, geometry: g } = await load(key)
    const material = rocks(g, key)
    const index = g.index, original = index.array.slice(), position = g.attributes.position.array.slice()
    const normal = g.attributes.normal.array.slice(), uv = g.attributes.uv.array.slice()
    assert.equal(table[key].assetHash, sha(raw))
    assert(await installRockDrawOrder(key, g, table[key], webcrypto))
    const order = selected(material)
    assert.notEqual(order, index)
    assert.equal(selected(rocks(g, key)), order)
    assert.equal(g.index, index)
    assert.deepEqual(index.array, original)
    assert.deepEqual(g.attributes.position.array, position)
    assert.deepEqual(g.attributes.normal.array, normal)
    assert.deepEqual(g.attributes.uv.array, uv)
    assert(sameFaces(original, order.array), key)
    const permutation = new Uint16Array(Uint8Array.from(atob(table[key].data), c=>c.charCodeAt(0)).buffer)
    const slots = new Uint32Array(permutation.length)
    permutation.forEach((source,i)=>slots[source]=i)
    for (const group of coincidentGroups(g))
      for (let i=1;i<group.length;i++) assert(slots[group[i-1]] < slots[group[i]], key)
    before += fifo(original, 32)
    after += fifo(order.array, 32)
  }
  // A cache-model lead, not a device timing or vertex-invocation guarantee.
  assert(after < before * .6)
})

test('the offline permutation retains duplicate oriented triangles and cannot reverse them', () => {
  const source = new Uint16Array([0,1,2, 2,1,0, 0,1,2, 2,3,4])
  const order = new Uint16Array([2,3,4, 0,1,2, 2,1,0, 0,1,2])
  assert.deepEqual(Array.from(trianglePermutation(source, order)).sort((a,b)=>a-b), [0,1,2,3])
  assert.throws(() => trianglePermutation(source, new Uint16Array([0,2,1, 2,1,0, 0,1,2, 2,3,4])))
})

test('stale assets, invalid permutations, missing secure hashing and unsafe draw paths fail open', async () => {
  const key = 'tor'
  const { geometry: g } = await load(key)
  const entry = table[key], mesh = rocks(g, key), index = g.index
  assert(!await installRockDrawOrder('reef', g, entry, webcrypto))
  assert(!await installRockDrawOrder(key, g, {...entry, key:'reef'}, webcrypto))
  assert(!await installRockDrawOrder(key, g, entry, {}))
  assert(!await installRockDrawOrder(key, g, {...entry, sourceHash:'0'.repeat(64)}, webcrypto))
  const p = g.attributes.position.array, saved = p[0]
  p[0] += .01
  assert(!await installRockDrawOrder(key, g, entry, webcrypto))
  p[0] = saved
  const corrupt = Uint8Array.from(atob(entry.data), x=>x.charCodeAt(0))
  corrupt[0] ^= 1
  assert(!await installRockDrawOrder(key, g, {...entry, data:Buffer.from(corrupt).toString('base64')}, webcrypto))
  // Even a matching permutation hash must not admit duplicate triangle IDs.
  const duplicate = new Uint16Array(index.count / 3)
  const bytes = new Uint8Array(duplicate.buffer)
  assert(!await installRockDrawOrder(key, g, {...entry, permutationHash:sha(bytes),
    data:Buffer.from(bytes).toString('base64')}, webcrypto))
  assert(!await installRockDrawOrder(key, g, {...entry, drawHash:'0'.repeat(64)}, webcrypto))
  assert.equal(selected(mesh),index)
  assert(await installRockDrawOrder(key,g,entry,webcrypto))
  const alt = selected(mesh)
  assert.notEqual(alt,index)
  for (const [obj, k, value] of [
    [mesh,'name','reef'], [mesh,'isBatchedMesh',true], [mesh,'isSkinnedMesh',true],
    [mesh,'isInstancedMesh',false], [mesh.userData,'moving',true], [mesh.userData,'movingBranch',true],
    [mesh.material,'transparent',true], [mesh.material,'alphaToCoverage',true], [mesh.material,'alphaTest',.1],
    [mesh.material,'depthWrite',false], [mesh.material,'depthTest',false],
    [mesh.material.defines,'FOLIAGE',1], [mesh.material.defines,'RANGE_FADE',1],
    [mesh.material.defines,'FLOOR_PATCH',1], [mesh.material.defines,'RUNOFF',0],
  ]) {
    const old = obj[k]
    obj[k] = value
    assert.equal(selected(mesh),index,k)
    obj[k] = old
  }
  assert.equal(selected(mesh,3,index.count-3),index)
  assert.equal(selected(mesh,0,index.count-3),index)
  // The same order is eligible for the opaque depth caster, but never
  // a changing source attribute or a partial/multi-range index draw.
  mesh.material.defines.SUN_PASS = 1
  assert.equal(selected(mesh),alt)
  // A stale reinstallation must not leave an older alternate enabled.
  assert(!await installRockDrawOrder(key,g,{...entry,sourceHash:'0'.repeat(64)},webcrypto))
  assert.equal(selected(mesh),index)
  assert(await installRockDrawOrder(key,g,entry,webcrypto))
  index.needsUpdate = true
  assert.equal(selected(mesh),index)
})

test('the actual WebGPU buffer path uploads one shared render index, with original fallback', async (t) => {
  const key = 'granite', { geometry:g } = await load(key)
  assert(await installRockDrawOrder(key,g,table[key],webcrypto))
  const index = g.index, mesh1 = rocks(g,key), mesh2 = rocks(g,key)
  const order = selected(mesh1), writes=[], binding=[], drawn=[]
  for (const name of ['GPUBufferUsage','GPUShaderStage']) if (!globalThis[name]) {
    globalThis[name] = { VERTEX:1, INDEX:2, COPY_DST:4, STORAGE:8, COMPUTE:16 }
    t.after(()=>delete globalThis[name])
  }
  const device = {
    limits:{ minStorageBufferOffsetAlignment:256 },
    createBindGroupLayout(){},createPipelineLayout(){},createShaderModule(){},createComputePipeline(){},
    createBuffer(opts){return {opts}},
    queue:{ writeBuffer(buffer,offset,data,start=0,count=data.length){
      writes.push({buffer,offset,array:Array.from(data.subarray(start,start+count))})
    } },
  }
  const buffers=geometryBuffers(device)
  const pass={setIndexBuffer: (buf,type)=>binding.push([buf,type]),drawIndexed:(...a)=>drawn.push(a)}
  const stats={calls:0,triangles:0}
  buffers.draw(pass,mesh1,[],stats)
  buffers.draw(pass,mesh2,[],stats)
  assert.equal(writes.length,1)
  assert.deepEqual(writes[0].array,Array.from(order.array))
  assert.equal(binding[0][0],binding[1][0])
  assert.equal(stats.triangles,index.count/3*4)
  assert.equal(stats.rockIndexDraws,2)
  assert.deepEqual(drawn,[[index.count,2,0],[index.count,2,0]])
  g.setDrawRange(3,index.count-3)
  buffers.draw(pass,mesh1,[],stats)
  assert.equal(writes.length,2)
  assert.deepEqual(writes[1].array,Array.from(index.array))
  assert.notEqual(binding[0][0],binding[2][0])
  assert.equal(stats.rockIndexDraws,2)
  assert.equal(g.index,index)
})
