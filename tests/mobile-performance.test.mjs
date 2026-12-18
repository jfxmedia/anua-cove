import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { geometryBuffers } from '../gpu/buffers.js'
import { textureStore, writeChangedRows } from '../gpu/textures.js'
import { changedItems } from '../src/dynamic-attributes.js'
import { refreshMirror } from '../src/reflection.js'
import { readReflections, saveReflections } from '../src/resolution.js'
import { layered, shoreRows } from '../src/shore-pages.js'
import { flashField } from '../src/bioluminescence.js'
import { surfContact } from '../src/surf-contact.js'
import { BranchFlow } from '../water/flow.js'
import { Swash } from '../src/swash.js'
import { waveletField } from '../src/wavelets.js'
import { swellTest } from './swell-fixture.mjs'

test('adaptive reflections defer only short, quiet camera moves on busy shore frames', () => {
  const refresh = (age, distance = 0, turn = 0, actor = false) =>
    refreshMirror(true, true, age, distance ** 2, 1 - Math.cos((turn * Math.PI) / 360), actor)
  assert.equal(refresh(0.04, 0.1, 1.5), false)
  assert.equal(refreshMirror(true, false, 0.04, 0, 0, false), true)
  assert.equal(refreshMirror(false, true, 0.04, 0, 0, false), true)
  for (const force of [
    refresh(-1),
    refresh(0.056),
    refresh(0.04, 0.16),
    refresh(0.04, 0, 2.1),
    refresh(0.04, 0, 0, true),
    refresh(0.01, 1),
    refresh(0.01, 0, 6),
  ])
    assert.equal(force, true)
  assert.equal(refresh(0.016), false)
  assert.equal(refreshMirror(false, true, 0.04, 0, 0, false, 1), false)
  function passes(adaptive) {
    let last = -1,
      count = 0
    for (let i = 0; i < 100; i++) {
      const t = i / 25
      if (refreshMirror(adaptive, i % 2 === 1, t - last, 0, 0, false)) {
        count++
        last = t
      }
      assert(t - last <= 0.055)
    }
    return count
  }
  assert.equal(passes(false), 100)
  assert.equal(passes(true), 50)
})

test('slow adaptive reflections reuse only the adjacent frame in a nearly stationary view', () => {
  const reuse = (...args) => !refreshMirror(true, true, ...args)
  for (const hz of [10, 12, 15]) {
    let previous = true
    let last = 0
    for (let i = 1; i <= 10; i++) {
      previous = !reuse(i / hz - last, 0.03 ** 2, 0.00002, false, 2, previous)
      if (previous) last = i / hz
      assert.equal(previous, i % 2 === 0)
    }
  }
  assert(!reuse(0.11, 0, 0, false, 2, true))
  assert(!reuse(0.09, 0, 0, false, 2, false))
  assert(!reuse(0.09, 0.06 ** 2, 0, false, 2, true))
  assert(!reuse(0.09, 0, 0.00004, false, 2, true))
  assert(!reuse(0.09, 0, 0, true, 2, true))
  assert(refreshMirror(false, true, 0.09, 0, 0, false, 2, true))
  assert(refreshMirror(true, false, 0.09, 0, 0, false, 2, true))
})

test('mirror defaults respect device type, manual override and blocked storage', () => {
  const storage = new Map([['anua.renderScale', '80']])
  const saved = { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value) }
  assert.equal(readReflections(null, true), 'adaptive')
  assert.equal(readReflections(saved, false), 'standard')
  assert(saveReflections(saved, 'standard'))
  assert.equal(readReflections(saved, true), 'standard')
  assert(!saveReflections(saved, 'disabled'))
  assert.equal(storage.get('anua.renderScale'), '80')
  const blocked = () => {
    throw new Error('Blocked')
  }
  assert.equal(readReflections({ getItem: blocked }, true), 'adaptive')
  assert(!saveReflections({ setItem: blocked }, 'adaptive'))
})

// Capture the exact API parameters, including byte offsets, without GPU readback.
function recorder(t) {
  for (const key of ['GPUBufferUsage', 'GPUTextureUsage']) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    if (old) continue
    globalThis[key] = { VERTEX: 1, COPY_DST: 2, TEXTURE_BINDING: 4 }
    t.after(() => {
      delete globalThis[key]
    })
  }
  const writes = []
  const device = {
    createShaderModule() {},
    createComputePipeline() {},
    createSampler() {},
    createTexture(options) {
      return { ...options, createView() {}, destroy() {} }
    },
    createBuffer(options) {
      return options
    },
    queue: {
      writeBuffer(buffer, offset, data, start = 0, count = data.length) {
        writes.push([offset, start, count])
      },
      writeTexture({ origin }, data, { offset, bytesPerRow }, size) {
        writes.push([origin, offset, bytesPerRow, size])
      },
    },
  }
  return { writes, device }
}

test('resident attributes retain pending changes across culls, then consume one span', (t) => {
  const { device, writes } = recorder(t)
  const geometry = new T.BufferGeometry()
  const attr = new T.BufferAttribute(new Float32Array(90), 3)
  geometry.setAttribute('position', attr)
  const buffers = geometryBuffers(device)
  const draw = () =>
    buffers.draw({ setVertexBuffer() {}, draw() {} }, { geometry }, [attr], { calls: 0, triangles: 0 })
  changedItems(attr, 3)
  draw()
  changedItems(attr, 14, 11)
  geometry.setDrawRange(0, 0)
  draw()
  changedItems(attr, 9, 5)
  geometry.setDrawRange(0, 30)
  draw()
  changedItems(attr, 0)
  draw()
  assert.deepEqual(writes, [
    [0, 0, 90],
    [60, 15, 27],
  ])
  assert.deepEqual(attr.updateRanges, [])
})

test('sparse brush writes initialize every hinge once and stay bounded under heavy contact', (t) => {
  const { device, writes } = recorder(t)
  const { texture } = textureStore(device)
  const map = new T.DataTexture(new Float32Array(256 * 256 * 4), 256, 256, T.RGBAFormat, T.FloatType)
  map.addUpdateRange(4, 4)
  texture(map)
  map.addUpdateRange(2048 + 16, 4)
  map.addUpdateRange(2048, 4)
  map.needsUpdate = true
  texture(map)
  texture(map)
  assert.deepEqual(writes, [
    [[0, 0, 0], 0, 4096, [256, 256, 1]],
    [[0, 2, 0], 8192, 4096, [256, 1, 1]],
  ])
  assert.deepEqual(map.updateRanges, [])
  const requests = Array.from({ length: 30 }, (_, i) => ({
    start: 1024 * 4 * i + 1020,
    count: 8,
  })).reverse()
  const bands = []
  writeChangedRows(requests, 1024, (_z, _n, y, h) => bands.push([y, y + h]))
  assert.equal(bands.length, 8)
  for (const { start } of requests)
    assert(bands.some(([a, b]) => a * 1024 <= start && b * 1024 >= start + 8))
})

test('shore rows handle unsorted cells, independent pages, full foam and reset', (t) => {
  const { device, writes } = recorder(t)
  const { texture } = textureStore(device)
  const bands = shoreRows([{ i: 79 }, { i: 12 }, { i: 44 }, { i: 15 }], 10, 4, 3)
  assert.deepEqual(bands, [
    { x: 2, width: 4, start: 1, count: 1 },
    { x: 4, width: 6, start: 0, count: 4 },
    null,
  ])
  const map = layered(new Uint8Array(10 * 4 * 3 * 4), 10, 12, 3)
  map.userData.updateRows = bands.map((b) => b && [b])
  texture(map)
  map.addLayerUpdate(0)
  map.addLayerUpdate(2)
  map.needsUpdate = true
  texture(map)
  map.needsUpdate = true
  texture(map)
  assert.deepEqual(writes, [
    [[0, 0, 0], 0, 40, [10, 4, 3]],
    [[2, 1, 0], 48, 40, [4, 1, 1]],
    [[0, 0, 2], 320, 40, [10, 4, 1]],
    [[0, 0, 0], 0, 40, [10, 4, 3]],
  ])
})

// Replay the actual WebGPU writes into a second image. Comparing every
// byte catches stale water, wet stone or foam outside the active strip.
function checkUploads(t) {
  const { device, writes } = recorder(t)
  const { texture } = textureStore(device)
  const resident = new Map()
  return (map) => {
    const data = map.image.data
    if (!resident.has(map)) resident.set(map, new Uint8Array(data.length))
    const image = resident.get(map)
    writes.length = 0
    texture(map)
    let bytes = 0
    for (const [[x, y, z], offset, stride, [width, rows, count]] of writes) {
      const pixel = stride / map.image.width
      assert(x >= 0 && width > 0 && x + width <= map.image.width)
      assert.equal(offset, (z * map.image.height + y) * stride + x * pixel)
      for (let layer = 0; layer < count; layer++) {
        for (let row = 0; row < rows; row++) {
          const at = offset + (layer * map.image.height + row) * stride
          image.set(data.subarray(at, at + width * pixel), at)
        }
      }
      bytes += width * pixel * rows * count
    }
    assert.equal(Buffer.compare(image, data), 0)
    return bytes
  }
}

swellTest('wading updates only active rows across coast changes, missed draws and resets', (t) => {
  const copy = checkUploads(t)
  const s = new Swash(true, true)
  s.flow.bake()
  for (const { x, i } of s.cells) if (x < -2) s.contact.active[i] = 1
  s.installPool(true)
  const uploads = () =>
    copy(s.currentMap) + copy(s.contact.forcing) + copy(s.map) + copy(s.contact.wet) + copy(s.atlas)
  const initial = uploads()
  s.update(1, 9.7, { x: -2, z: 2 })
  const home = uploads()
  s.update(1.05, 9.7, { x: -2, z: -5 })
  assert(s.sectors.cove && s.sectors.outer)
  const both = uploads()
  assert(both > home && both < 1.4 * home)
  s.bubbles(0, -26, 0.8)
  s.update(1.1, 9.7, { x: 0, z: 65 })
  s.update(1.15, 9.7, { x: 42, z: 21 })
  uploads()
  s.update(1.2, 9.7, { x: 0, z: 0 })
  uploads()
  s.reset()
  assert.equal(uploads(), initial)
})

test('a distant second impact clears the first after quiet and skipped wake ticks', (t) => {
  const copy = checkUploads(t)
  const uploads = []
  let version = -1
  const renderer = {
    isAnuaGPU: true,
    getRenderTarget() {},
    setRenderTarget() {},
    render(scene) {
      const kicks = scene.children[0].material.uniforms.kicks.value
      if (version === kicks.version) return
      uploads.push(copy(kicks))
      version = kicks.version
    },
  }
  const field = waveletField(
    renderer,
    { rocks: { ppm: 24 }, contact: {} },
    { wavelets: {}, rippleOrigin: { value: new T.Vector2() }, wakeRegion: { value: new T.Vector4() } },
  )
  field.advance(0)
  field.disturb(0, -8, 1)
  field.advance(0.01)
  field.disturb(0.1, -7.6, 0.4, true)
  field.advance(0.02)
  field.advance(0.1)
  field.disturb(0, 1, 0.7)
  field.advance(0.15)
  field.reset()
  field.advance(0)
  assert.equal(uploads.length, 4)
  assert(uploads[1] < uploads[0] * 0.15)
  assert(uploads[2] > uploads[1] && uploads[2] < uploads[0])
  assert.equal(uploads[3], uploads[0])
  field.dispose()
})

swellTest('shared basin rectangles retain both flash and contact channels and clear silt', (t) => {
  const copy = checkUploads(t)
  const s = new Swash(true, true)
  s.flow.bake()
  const map = s.installPool(true)
  const glow = flashField(s)
  const contact = surfContact(s)
  const branch = new BranchFlow(s.spring)
  const p = { x: 0, z: 1 }
  const total = copy(map)
  s.update(1, 12, p)
  const home = copy(map)
  assert(home > 0 && home < 0.8 * total)
  for (const time of [1.05, 1.1]) {
    s.update(time, 23, p)
    contact.advance(p)
    contact.present(0.45)
    glow.advance(time, 1, p)
  }
  assert(copy(map) < total)
  branch.silt.fill(1)
  branch.pack(map)
  const silt = s.spring.w * s.spring.h * 4
  assert.equal(copy(map), silt)
  branch.reset()
  branch.pack(map)
  assert.equal(copy(map), silt)
  s.update(1.15, 12, { x: 0, z: 65 })
  const lee = copy(map)
  assert(lee > 0 && lee < home)
  s.reset()
  s.update(0.05, 12, p)
  assert.equal(copy(map), total)
})
