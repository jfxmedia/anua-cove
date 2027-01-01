import { test } from 'node:test'
import assert from 'node:assert/strict'
import { translate } from 'naga-wasm'
import * as T from 'three'
import { receiverProbe, receiverWGSL } from '../gpu/receivers.js'
import { mirrorVisibility } from '../src/reflection.js'

test('receiver tile shader validates and preserves the original depth predicate', () => {
  assert.equal(translate({ from: 'wgsl', source: receiverWGSL, to: 'spirv' })[0], 0x07230203)
  assert.match(receiverWGSL, /let first = id\.xy\*2u;/)
  assert.match(receiverWGSL, /for \(var dy=0u; dy<2u; dy\+\+\)/)
  assert.match(receiverWGSL, /for \(var dx=0u; dx<2u; dx\+\+\)/)
  assert.match(receiverWGSL, /if \(all\(pixel < size\)\)/)
  assert.match(receiverWGSL, /dot\(limit,vec4f\(xy,z,1\.0\)\) <= 0\.0/)
  assert.match(receiverWGSL, /atomicStore\(&possible,1u\);\s+return;/)
})

function scan(width, height, possible, tile = 1) {
  let loads = 0, stores = 0
  for (let top = 0; top < height; top += tile)
    for (let left = 0; left < width; left += tile) {
      tilePixels:
      for (let dy = 0; dy < tile && top + dy < height; dy++)
        for (let dx = 0; dx < tile && left + dx < width; dx++) {
          loads++
          if (possible(left + dx, top + dy)) {
            stores++
            break tilePixels
          }
        }
    }
  return { possible: stores !== 0, loads, stores }
}

test('exact tile OR retains lone edge pixels and never reads outside an odd depth target', () => {
  // Exhaust all masks of a 3x3 image (including all possible tiny holes).
  for (let mask = 0; mask < 512; mask++) {
    const predicate = (x, y) => !!(mask & (1 << (3 * y + x)))
    const a = scan(3, 3, predicate), b = scan(3, 3, predicate, 2)
    assert.equal(a.possible, b.possible, 'mask ' + mask)
    assert(b.loads <= a.loads)
    assert(b.stores <= a.stores)
  }
  // Exercise the actual projective depth criterion on synthetic resolved
  // depths and a range of lens orientations instead of only bit masks.
  for (const [width, height] of [[1, 1], [1, 11], [16, 17], [27, 18]]) {
    const check = (x, y) => {
      assert(x >= 0 && x < width && y >= 0 && y < height)
    }
    for (const limit of [[1, 2, 3, -1], [-2, 1, -1, .3], [0, 0, 1, 1]]) {
      for (const salt of [2, 5, 19]) {
        const predicate = (x, y) => {
          check(x, y)
          const depth = ((x * 7 + y * 13 + salt * 19) % 97) / 96
          return limit[0] * ((x + .5) * 2 / width - 1) +
            limit[1] * ((y + .5) * 2 / height - 1) + limit[2] * (depth * 2 - 1) + limit[3] <= 0
        }
        const a = scan(width, height, predicate), b = scan(width, height, predicate, 2)
        assert.equal(a.possible, b.possible)
        assert(b.loads <= a.loads)
        assert(b.stores <= a.stores)
      }
    }
    const lone = (x, y) => { check(x, y); return x === width - 1 && y === height - 1 }
    assert.equal(scan(width, height, lone, 2).stores, 1)
  }
})

test('depth query reduces operation counts without losing coverage on mobile and full targets', () => {
  for (const [width, height] of [[723, 1309], [809, 1465], [1079, 1953]]) {
    const all = scan(width, height, () => true, 2)
    assert.deepEqual(all, { possible: true, loads: Math.ceil(width / 2) * Math.ceil(height / 2),
      stores: Math.ceil(width / 2) * Math.ceil(height / 2) })
    assert(all.loads <= width * height * .251)
    const empty = scan(width, height, () => false, 2)
    assert.deepEqual(empty, { possible: false, loads: width * height, stores: 0 })
    const half = (x) => x >= Math.floor(width / 2)
    const a = scan(width, height, half), b = scan(width, height, half, 2)
    assert.equal(a.possible, b.possible)
    assert(b.loads < a.loads * .64)
    assert(b.stores < a.stores * .26)
  }
})

test('the actual receiver pipeline does not invalidate a slow accepted readback or miss moved lenses', async t => {
  globalThis.GPUBufferUsage = { UNIFORM: 1, COPY_DST: 2, STORAGE: 4, COPY_SRC: 8, MAP_READ: 16 }
  globalThis.GPUShaderStage = { COMPUTE: 4 }
  globalThis.GPUMapMode = { READ: 1 }
  t.after(() => {
    delete globalThis.GPUBufferUsage
    delete globalThis.GPUShaderStage
    delete globalThis.GPUMapMode
  })
  const maps = [], dispatches = [], planeWrites = []
  let submitted = 0, destroyed = 0, mappedValue = 0
  const pass = {
    setPipeline() {}, setBindGroup() {}, end() {},
    dispatchWorkgroups(...groups) { dispatches.push(groups) },
  }
  const device = {
    createBuffer() {
      return {
        mapAsync() { return new Promise((resolve, reject) => maps.push({ resolve, reject })) },
        getMappedRange() { return new Uint32Array([mappedValue]).buffer },
        unmap() {}, destroy() { destroyed++ },
      }
    },
    createBindGroupLayout() {}, createPipelineLayout() {},
    createComputePipeline() {}, createBindGroup() {},
    createShaderModule({ code }) { assert.equal(code, receiverWGSL) },
    createCommandEncoder() {
      return {
        clearBuffer() {}, copyBufferToBuffer() {}, finish() {},
        beginComputePass() { return pass },
      }
    },
    queue: {
      writeBuffer(buffer, offset, data) { planeWrites.push([...data]) },
      submit() { submitted++ },
    },
  }
  const dimensions = { width: 809, height: 1465 }
  const gpu = receiverProbe(device, { texture: () => ({ view: {}, image: dimensions }) })
  const hint = mirrorVisibility(() => gpu)
  const camera = new T.PerspectiveCamera()
  camera.position.y = 4
  camera.updateMatrixWorld()
  const inverse = new T.Matrix4().multiplyMatrices(camera.matrixWorld,camera.projectionMatrixInverse)
  const frame = time => {
    const hidden = hint.hidden(camera, time, true)
    hint.sample(camera, time, {}, inverse)
    return hidden
  }
  assert(gpu.available)
  assert(!frame(0))
  assert(!gpu.available)
  assert(!frame(.17))
  assert.equal(submitted, 1)
  assert.deepEqual(dispatches[0], [51, 92])
  assert.equal(planeWrites.length, 1)
  maps[0].resolve()
  await Promise.resolve()
  assert(gpu.available)
  assert(frame(.21), 'the accepted answer is still usable within its original lifetime')
  assert(!gpu.available)
  assert.equal(submitted, 2)
  // The second answer never allows hiding at the moved camera.
  camera.rotateY(.1)
  camera.updateMatrixWorld()
  assert(!frame(.23))
  assert(!frame(.39))
  assert.equal(submitted, 2)
  maps[1].resolve()
  await Promise.resolve()
  assert(!frame(.42))
  assert.equal(submitted, 3)
  mappedValue = 1
  maps[2].resolve()
  await Promise.resolve()
  assert(!frame(.43), 'a positive receiver never hides the mirror')
  assert(!frame(.59))
  maps[3].reject(new Error('device readback unavailable'))
  await Promise.resolve()
  assert(!gpu.available)
  assert(!frame(.76))
  assert(!frame(1))
  assert.equal(submitted, 4)
  hint.dispose()
  assert.equal(destroyed, 3)
})
