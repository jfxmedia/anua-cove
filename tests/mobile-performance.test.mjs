import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { geometryBuffers } from '../gpu/buffers.js'
import { textureStore, writeChangedRows } from '../gpu/textures.js'
import { changedItems } from '../src/dynamic-attributes.js'
import { refreshMirror } from '../src/reflection.js'
import { readReflections, saveReflections } from '../src/resolution.js'
import { layered, shoreRows, surveyBands } from '../src/shore-pages.js'
import { ContactHistory } from '../src/rock-contact.js'
import { FoamTrails } from '../src/foam-trails.js'
import { atlasWriter, markAtlas } from '../src/shore-atlas.js'
import { flashField } from '../src/bioluminescence.js'
import { surfContact } from '../src/surf-contact.js'
import { BranchFlow } from '../water/flow.js'
import { Swash } from '../src/swash.js'
import { waveletField } from '../src/wavelets.js'
import { impressions } from '../src/impressions.js'
import { windWaves } from '../water/waves.js'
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

test('only quiet handheld moves can reuse a mirror between full shore updates', () => {
  const refresh = (age, distance, degrees, actor = false, adaptive = true) =>
    refreshMirror(
      adaptive, false, age, distance ** 2, 1 - Math.cos((degrees * Math.PI) / 360),
      actor, 2, false, true,
    )
  assert(!refresh(0.033, 0.09, 1.4))
  assert(refresh(0.04, 0, 0))
  assert(refresh(-0.01, 0, 0))
  assert(refresh(0.033, 0.11, 0))
  assert(refresh(0.033, 0, 1.5))
  assert(refresh(0.033, 0, 0, true))
  assert(refresh(0.033, 0, 0, false, false))
  assert(refreshMirror(true, false, 0.033, 0, 0, false, 2, false, false))
})

test('handheld mirrors save draws without locking onto full shore updates', () => {
  function walk(hz, shore, phone) {
    let last = -10, step = -1, draws = 0, busy = 0
    for (let i = 0; i < hz * 10; i++) {
      const t = i / hz
      const update = shore && t - step >= 0.045
      if (update) step = t
      const age = t - last
      const distance = 2.32 * age
      if (refreshMirror(true, update, age, distance ** 2, 0, false, 2, update, phone && last !== step)) {
        last = t
        draws++
        if (update) busy++
      } else {
        assert(age <= 0.055 && distance <= 0.15)
      }
    }
    // Only a cold start needs a mirror and a shore update together.
    assert.equal(busy, shore ? 1 : 0)
    return draws
  }
  for (const hz of [30, 45, 60]) {
    assert(walk(hz, true, true) <= walk(hz, true, false))
    assert(walk(hz, false, true) < walk(hz, false, false))
  }
  assert.equal(walk(45, true, false), 301)
  assert.equal(walk(45, true, true), 151)
})

test('staggered mirrors avoid a second island draw after a stationary hitch only', () => {
  const refresh = (age, d = 0, rotation = 0, actor = false) =>
    refreshMirror(true, true, age, d * d, rotation, actor, 2, true)
  for (const age of [0.056, 0.077]) {
    assert(!refresh(age))
    assert(refresh(age, 0.02))
    assert(refresh(age, 0, 0.00001))
    assert(refresh(age, 0, 0, true))
    assert(refreshMirror(true, false, age, 0, 0, false, 2, true))
    assert(refreshMirror(false, true, age, 0, 0, false, 2, true))
  }
  assert(refresh(0.081))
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
function recorder(t, sources) {
  for (const key of ['GPUBufferUsage', 'GPUTextureUsage', 'GPUShaderStage']) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    if (old) continue
    globalThis[key] = { VERTEX: 1, COPY_DST: 2, TEXTURE_BINDING: 4 }
    t.after(() => {
      delete globalThis[key]
    })
  }
  const writes = []
  const device = {
    limits: { minStorageBufferOffsetAlignment: 256 },
    createBindGroupLayout() {},
    createPipelineLayout() {},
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
        // The queue snapshots the bytes at the call. A later layer can
        // reuse the same packing buffer before texture() returns.
        sources?.push(data instanceof Uint32Array
          ? new Uint8Array(data.buffer, data.byteOffset, bytesPerRow * size[1]).slice()
          : data)
        writes.push([origin, offset, bytesPerRow, size])
      },
    },
  }
  return { writes, device }
}

test('each point emits four corners and two triangles, including an offset particle range', (t) => {
  const { device } = recorder(t)
  const buffers = geometryBuffers(device)
  const geometry = new T.BufferGeometry()
  const positions = new T.BufferAttribute(new Float32Array(128 * 3), 3)
  geometry.setAttribute('position', positions)
  const points = new T.Points(geometry)
  const calls = []
  const pass = { setVertexBuffer() {}, draw: (...args) => calls.push(args) }
  const stats = { calls: 0, triangles: 0 }
  for (const [first, count] of [[0, 128], [16, 24], [0, 0]]) {
    geometry.setDrawRange(first, count)
    buffers.draw(pass, points, [positions], stats)
  }
  assert.deepEqual(calls, [
    [4, 128, 0, 0],
    [4, 24, 0, 16],
  ])
  assert.deepEqual(stats, { calls: 2, triangles: 304 })
})

test('dynamic indices upload aligned live ranges after initialization and culling', (t) => {
  const { device, writes } = recorder(t)
  const buffers = geometryBuffers(device)
  const geometry = new T.BufferGeometry()
  const pass = { setIndexBuffer() {}, drawIndexed() {} }
  const draw = () => buffers.draw(pass, { geometry }, [], { calls: 0, triangles: 0 })
  for (const Type of [Uint16Array, Uint32Array]) {
    const index = new T.BufferAttribute(new Type(96), 1)
    geometry.setIndex(index)
    changedItems(index, 6)
    draw()
    geometry.setDrawRange(0, 0)
    changedItems(index, 42, 18)
    draw()
    geometry.setDrawRange(0, 42)
    changedItems(index, 24, 6)
    draw()
    changedItems(index, 9, 3)
    draw()
    changedItems(index, 9, 0)
    draw()
    assert.deepEqual(index.updateRanges, [])
  }
  assert.deepEqual(writes, [
    [0, 0, 96], [12, 6, 36], [0, 0, 96], [0, 0, 96],
    [0, 0, 96], [24, 6, 36], [12, 3, 6], [0, 0, 9],
  ])
})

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
function checkUploads(t, inspect) {
  const sources = []
  const { device, writes } = recorder(t, sources)
  const { texture } = textureStore(device)
  const resident = new Map()
  return (map) => {
    const data = map.image.data
    if (!resident.has(map)) resident.set(map, new Uint8Array(data.length))
    const image = resident.get(map)
    writes.length = sources.length = 0
    texture(map)
    let bytes = 0
    let index = 0
    const pitch = data.byteLength / (map.image.height * (map.image.depth ?? 1))
    const pixel = pitch / map.image.width
    for (const [[x, y, z], offset, stride, [width, rows, count]] of writes) {
      const source = sources[index++]
      inspect?.(map, source, offset, stride, width, rows)
      assert(x >= 0 && width > 0 && x + width <= map.image.width)
      const dest = (z * map.image.height + y) * pitch + x * pixel
      if (source === data) {
        assert.equal(offset, dest)
        assert.equal(stride, pitch)
      } else {
        assert.equal(count, 1)
        assert.equal(stride, width * pixel)
      }
      for (let layer = 0; layer < count; layer++) {
        for (let row = 0; row < rows; row++) {
          const line = layer * map.image.height + row
          const at = offset + line * stride
          assert(at + width * pixel <= source.byteLength)
          image.set(source.subarray(at, at + width * pixel), dest + line * pitch)
        }
      }
      bytes += width * pixel * rows * count
    }
    assert.equal(Buffer.compare(image, data), 0)
    return bytes
  }
}

test('narrow survey bands preserve distinct rows and layers when sharing upload storage', (t) => {
  const width = 512, rows = 384
  const bytes = 4 * width * rows * 2
  const map = layered(new Uint8Array(bytes + 16).subarray(16), width, rows * 2, 2)
  const strides = []
  const copy = checkUploads(t, (_, source, offset, stride) => strides.push(stride))
  copy(map)
  map.userData.updateRows = [
    [{ start: 11, count: 147, x: 390, width: 76 }, { start: 160, count: 40, x: 2, width: 236 }],
    [{ start: 3, count: 124, x: 18, width: 418 }, { start: 150, count: 180, x: 5, width: 120 }],
  ]
  for (const round of [0, 1]) {
    // Replacing the source must also replace any view of its words.
    if (round) map.image.data = map.image.data.slice()
    const data = map.image.data
    strides.length = 0
    for (const [z, bands] of map.userData.updateRows.entries()) {
      map.addLayerUpdate(z)
      for (const b of bands) {
        for (let row = 0; row < b.count; row++) {
          const start = ((z * rows + row + b.start) * width + b.x) * 4
          for (let i = 0; i < 4 * b.width; i++) data[start + i] = i + 13 * row + 7 * z + round
        }
      }
    }
    map.needsUpdate = true
    copy(map)
    assert.deepEqual(strides, [76 * 4, 236 * 4, width * 4, width * 4])
  }
  map.dispose()
})

test('shared atlas packing respects the byte offset, alignment, strip budget and wide rows', (t) => {
  const width = 400, height = 230
  const strides = []
  const copy = checkUploads(t, (_, source, offset, stride) => strides.push(stride))
  for (const head of [8, 3]) {
    const data = new Uint8Array(head + width * height * 4).subarray(head)
    const map = new T.DataTexture(data, width, height)
    map.userData.updateRects = new Map()
    copy(map)
    strides.length = 0
    for (const [x, y, w, h] of [
      [12, 5, 128, 128],    // exact strip capacity
      [150, 3, 60, 60],     // must not change the first write
      [230, 1, 128, 129],   // taller than the available strip
      [8, 150, 220, 20],    // broad
      [21, 201, 29, 1],     // one row
    ]) {
      for (let row = 0; row < h; row++) {
        const start = 4 * (x + (y + row) * width)
        for (let i = 0; i < 4 * w; i++) data[start + i] = i + x + row
      }
      markAtlas(map, x, y, w, h)
    }
    copy(map)
    const pitch = width * 4
    assert.deepEqual(strides, head === 8 ? [512, 240, pitch, pitch, pitch] : Array(5).fill(pitch))
    map.dispose()
  }
})

test('foam copies clear the old footprint once, including when the water retreats between draws', (t) => {
  const copy = checkUploads(t)
  const width = 24
  const height = 32
  const map = new T.DataTexture(new Uint8Array(32 * 40 * 4), 32, 40)
  map.userData.updateRects = new Map()
  const bytes = new Uint8Array(width * height * 4)
  const pack = atlasWriter(map, bytes, 5, 4, width, height, true)
  const trails = new FoamTrails(width / 3, height / 4, 0.1, false)
  const paint = () => {
    trails.paint(bytes)
    pack(trails.paintedRows)
  }
  copy(map)
  paint()
  const base = copy(map)
  assert.equal(base, width * trails.h * 4)
  const raft = { x: 3, z: 6, radius: 2, age: 0, life: 1, strength: 0.8 }
  trails.live.push(raft)
  paint()
  const spread = copy(map)
  assert(spread > base && spread < bytes.length)
  raft.z = 2
  paint()
  trails.reset()
  paint()
  assert.equal(copy(map), spread)
  assert(map.image.data.every((v) => v === 0))
  paint()
  assert.equal(copy(map), base)
  // A second writer at the same origin invalidates the packed source
  // until the combined rectangle has reached the GPU.
  paint()
  map.image.data[(4 * 32 + 5) * 4] = 17
  markAtlas(map, 5, 4, 1, 1)
  assert.equal(copy(map), base)
  map.dispose()
})

test('roller uploads follow the breaking band and clear both ends after a missed draw', (t) => {
  const copy = checkUploads(t)
  const map = new T.DataTexture(new Uint8Array(32 * 40 * 4), 32, 40)
  map.userData.updateRects = new Map()
  const bytes = new Uint8Array(8 * 32 * 4)
  const pack = atlasWriter(map, bytes, 5, 4, 8, 32)
  copy(map)
  bytes.fill(24, 20 * 32, 23 * 32)
  pack(23, 20)
  assert.equal(copy(map), 3 * 32)
  bytes.fill(0)
  bytes.fill(19, 17 * 32, 20 * 32)
  pack(20, 17)
  bytes.fill(0)
  pack(0, 32)
  assert.equal(copy(map), 6 * 32)
  assert(map.image.data.every((v) => v === 0))
  pack(0, 32)
  assert.equal(map.userData.updateRects.size, 0)
  map.dispose()
})

test('stone uploads follow packed changes across bands, skipped draws and drying', (t) => {
  const copy = checkUploads(t)
  const stone = new ContactHistory(8, 16, 2)
  const full = copy(stone.wet)
  const tick = (i, band, dose) => {
    stone.begin(0.05, 1, { indexed: true, ranges: [] })
    stone.dose[2 * (i + band * stone.w * stone.h)] = dose
    stone.soak(i, -1, 0, 0, 0)
    stone.finish()
  }
  tick(0, 0, 0.001)
  assert.equal(copy(stone.wet), 0) // Still zero at byte precision.
  tick(0, 0, 0.5)
  tick(63, 0, 0.5)
  tick(127, 5, 0.8)
  assert.equal(copy(stone.wet), 6)
  tick(127, 5, 0)
  assert.equal(copy(stone.wet), 2)
  stone.reset()
  assert.equal(copy(stone.wet), full)
  stone.dispose()
})

test('wet rock uploads separate the creek at 3 m even across missed draws', (t) => {
  const copy = checkUploads(t)
  const stone = new ContactHistory(16, 48, 2)
  copy(stone.wet)
  const wet = (x, row) => {
    const i = row * stone.w + x
    stone.begin(0.05, 1, { indexed: true, ranges: [] })
    stone.dose[2 * i] = 0.75
    stone.soak(i, -1, 0, 0, 0)
    stone.finish()
  }
  // Rows 9 and 10 straddle the cove cut but lie in the same half.
  wet(0, 9)
  wet(15, 10)
  assert.equal(copy(stone.wet), 4)
  // Keep the exterior page divided at its midpoint.
  wet(0, 24 + 11)
  wet(15, 24 + 12)
  assert.equal(copy(stone.wet), 4)
  stone.dispose()
})

swellTest('wading updates only active rows across coast changes, missed draws and resets', (t) => {
  const s = new Swash(true, true)
  const packed = new Set()
  const copy = checkUploads(t, (map, source) => {
    if (map === s.atlas && source !== map.image.data) packed.add(source)
  })
  s.flow.bake()
  for (const { x, i } of s.cells) if (x < -2) s.contact.active[i] = 1
  s.installPool(true)
  const uploads = () =>
    copy(s.currentMap) + copy(s.contact.forcing) + copy(s.map) + copy(s.contact.wet) + copy(s.atlas)
  const initial = uploads()
  assert.equal(packed.size, 0)
  s.update(1, 9.7, { x: -2, z: 2 })
  const home = uploads()
  for (const b of [s.pool, s.sand, s.spring]) assert(packed.has(b.bytes))
  const paths = [...packed].find((source) => source.length === 8 * s.sand.model.n)
  assert(paths)
  s.update(1.05, 9.7, { x: -2, z: -5 })
  assert(s.sectors.cove && s.sectors.outer)
  const both = uploads()
  assert(both > home && both < 1.4 * home)
  // Miss a fixed draw, then let a moving beach reuse the parcel scratch.
  // The pending sand paths must still belong to the fixed beach.
  packed.clear()
  s.update(1.09, 9.7, { x: -2, z: 2 })
  s.bubbles(0, -26, 0.8)
  s.update(1.1, 9.7, { x: 0, z: 65 })
  s.update(1.15, 9.7, { x: 44, z: -18 })
  assert(!s.sectors.cove)
  uploads()
  assert(packed.has(paths))
  assert(packed.has(s.roaming.bytes) && packed.has(s.roaming.sandHistory.bytes))
  s.update(1.2, 9.7, { x: 0, z: 0 })
  uploads()
  s.update(1.3, 9.7, { x: -3, z: 1 })
  s.setParticles(false)
  uploads()
  packed.clear()
  s.reset()
  assert.equal(uploads(), initial)
  assert.equal(packed.size, 0)
})

test('wake uploads track both footprints, clear once and survive missed draws and reset', (t) => {
  const copy = checkUploads(t)
  let skip = false,
    bytes = 0
  const renderer = {
    getRenderTarget() {},
    setRenderTarget() {},
    render(scene) {
      if (!skip) bytes += copy(scene.children[0].material.uniforms.wakeInput.value)
    },
  }
  const field = waveletField(
    renderer,
    { rocks: { ppm: 24 }, contact: {} },
    { wavelets: {}, rippleOrigin: { value: new T.Vector2() }, wakeRegion: { value: new T.Vector4() } },
  )
  const tick = (i) => {
    bytes = 0
    field.advance(i / 60, { x: 0, z: 0, depth: 0, lift: 0 })
    return bytes
  }
  const full = tick(0)
  assert.equal(full, 160 * 160 * 4)
  field.wake.hit(-3.95, -3.95, 1)
  const edge = tick(1)
  assert(edge > 0 && edge < full / 100)
  field.wake.hit(1, 1, 1)
  assert(tick(2) > edge)
  assert(tick(3) > 0)
  assert.deepEqual(field.wake.bytes, field.wake.empty)
  assert.equal(tick(4), 0)
  assert(field.wake.active)
  field.wake.hit(3.9, 3.9, 0.6)
  tick(5)
  skip = true
  tick(6)
  skip = false
  field.wake.surface(-3, 0, 0.008)
  assert(tick(7) > 0)
  assert.equal(tick(0), full)
  field.dispose()
})

test('an empty footprint target clears once and still follows time, drips, travel and resets', () => {
  const u = {}, draws = []
  const p = { x: 0, z: 14, lift: 0 }
  let water = -100
  const marks = impressions(u, { level: () => water, sample: () => 0.8 }, false)
  const renderer = {
    getClearColor() {}, getClearAlpha() { return 1 }, setClearColor() {},
    setRenderTarget(target) { assert.equal(target.texture, u.printMap.value) },
    render(scene) { draws.push(scene.children[0].geometry.instanceCount) },
  }
  const draw = t => marks.draw(renderer, p, t, 12)
  draw(1)
  water = 25
  draw(1.1)
  assert.equal(marks.memory.last, 1.1)
  assert(u.legLine.value > 25)
  water = -100
  marks.memory.deposit(0, 14, 0.02, 1.11)
  draw(1.12)
  assert.deepEqual(draws, [0])
  draw(1.2)
  p.x = 9
  draw(1.21)
  p.x = 10
  draw(1.22)
  assert.equal(u.printCenter.value.x, 10)
  p.x = 0
  draw(1.23)
  marks.reset()
  draw(1.24)
  draw(1.4)
  marks.memory.stepAt(0, 14, 0, 1, 1.42)
  draw(1.43)
  draw(0)
  draw(0.2)
  assert.deepEqual(draws, [0, 1, 0, 1, 0, 1, 0])
  marks.dispose()
})

test('each new wind sample precedes its gradient in the final ripple batch', () => {
  const enabled = { value: true }, trace = []
  let target
  const renderer = {
    isAnuaGPU: true,
    wind: () => ({ texture: {}, update: t => trace.push(t) }),
    getRenderTarget: () => target,
    setRenderTarget(t) { target = t },
    batch(draw) {
      draw(() => trace.push('split'))
      trace.push('submit')
    },
    render() { trace.push(target === field.resolved ? 'gradient' : 'solve') },
  }
  const waves = windWaves(renderer, enabled)
  const field = waveletField(renderer, { rocks: { ppm: 24 }, contact: {}, spring: { study: { waves } } },
    { wavelets: {}, rippleOrigin: { value: new T.Vector2() }, wakeRegion: { value: new T.Vector4() } })
  const advance = t => field.advance(t, { x: 0, z: 0, depth: 0, lift: 0 })
  advance(0)
  assert.deepEqual(trace.slice(-3), [0, 'gradient', 'submit'])
  advance(0)
  advance(0.01)
  assert.equal(waves.dispatches, 1)
  field.wake.aerate(0, 0, 0.02, 1, 0, 0)
  advance(0.15)
  assert(trace.includes('split'))
  assert.deepEqual(trace.slice(-3), [4 / 30, 'gradient', 'submit'])
  enabled.value = false
  advance(0.2)
  assert.equal(waves.dispatches, 2)
  enabled.value = true
  advance(0.05)
  assert.deepEqual(trace.slice(-3), [1 / 30, 'gradient', 'submit'])
  assert.equal(waves.dispatches, 3)
  field.dispose()
})

test('ripple batches preserve every tick and split before replacing a pending wake texture', () => {
  function replay(batch) {
    const draws = [], submissions = [], restore = {}
    let target = restore, queued = []
    const submit = () => {
      assert(queued.length)
      // A write to the same texture before submit would affect every reader.
      assert.equal(new Set(queued.map(d => d.wake)).size, 1)
      assert.equal(new Set(queued.map(d => d.kicks)).size, 1)
      submissions.push(queued.length)
      queued = []
    }
    let batching = false
    const renderer = {
      isAnuaGPU: true,
      getRenderTarget: () => target,
      setRenderTarget(t) { target = t },
      batch: batch && ((draw) => {
        batching = true
        draw(submit)
        submit()
        batching = false
      }),
      render(scene) {
        const u = scene.children[0].material.uniforms
        assert.notEqual(target.texture, u.state.value)
        const draw = {
          normals: target === field.resolved, t: u.t.value, blend: u.blend.value,
          first: u.firstStep.value, emit: u.emit.value, shift: u.shift.value.toArray(),
          wake: u.wakeInput.value.version, kicks: u.kicks.value.version,
        }
        draws.push(draw)
        queued.push(draw)
        if (!batching) submit()
      },
    }
    const field = waveletField(
      renderer,
      { rocks: { ppm: 24 }, contact: {} },
      { wavelets: {}, rippleOrigin: { value: new T.Vector2() }, wakeRegion: { value: new T.Vector4() } },
    )
    const advance = (tick, x = 0) => {
      const from = submissions.length
      field.advance(tick / 60, { x, z: 0, depth: 0, lift: 0 })
      assert.equal(target, restore)
      return submissions.slice(from)
    }
    const start = advance(0)
    assert.deepEqual(advance(0), [])
    assert.deepEqual(advance(0.5), [1])
    const quiet = advance(2)
    field.disturb(0, 0, 1)
    const hit = advance(5)
    field.wake.aerate(0, 0, 5 / 60, 1, 0, 0)
    const delayed = advance(15)
    const recovery = advance(90, 13)
    const rewind = advance(0)
    if (batch) {
      assert.deepEqual(start, [1, 2])
      assert.deepEqual(quiet, [3])
      assert.deepEqual(hit, [1, 3])
      assert(delayed.length >= 3, 'a delayed pulse and its clear both split earlier readers')
      assert.deepEqual(recovery, [11])
      assert.deepEqual(rewind, start)
    }
    field.dispose()
    return draws
  }
  assert.deepEqual(replay(true), replay(false))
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
  let combined = 0
  const copy = checkUploads(t, (_, source, offset, pitch, width, height) => {
    // Flash is 27 m wide, contact 15 m tall; both use four cells per metre.
    if (width !== 27 * 4 || height !== 15 * 4) return
    assert.equal(pitch, width * 4)
    assert.equal(offset, 0)
    combined++
  })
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
  assert.equal(combined, 1)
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

swellTest('the inland ridge sleeps only fixed basins and bounds the return step', () => {
  const s = new Swash(false, true)
  s.flow.bake()
  s.installPool(false)
  const at = (time, z) => s.update(time, 12, { x: 0.38, z })
  const steps = () => [s.sand.stats.steps, s.pool.stats.steps, s.spring.stats.steps]
  at(1, 27)
  assert(s.sectors.cove)
  const warm = steps()
  at(1.1, 28.13)
  assert(!s.sectors.cove)
  at(5, 27)
  assert.deepEqual(steps(), warm)
  at(5.1, 25.9)
  assert(s.sectors.cove)
  assert.deepEqual(steps().map((n, i) => n - warm[i]), [4, 4, 1])
  at(5.2, 27)
  assert(s.sectors.cove)
  at(5.3, 30)
  s.reset()
  at(1, 27)
  assert(s.sectors.cove)
  assert.deepEqual(steps(), warm)
})

swellTest('long returns from either headland and open water rejoin the fixed clocks once', () => {
  const s = new Swash(false, true)
  s.flow.bake()
  s.installPool(false)
  s.setParticles(false)
  const basins = [s.sand, s.pool, s.spring]
  const steps = () => basins.map(b => b.stats.steps)
  const since = before => steps().map((n, i) => n - before[i])
  for (const [x, z, nearX, nearZ] of [[32.5, 5, 31.9, 5], [-32.5, -4, -31.9, -4], [0, -23, 0, -21.95]]) {
    s.reset()
    const near = { x: nearX, z: nearZ }
    s.update(1, 8.5, near)
    const before = steps()
    s.update(1.1, 8.5, { x, z })
    s.update(6, 8.5, { x, z })
    assert(!s.sectors.cove && !s.inland)
    assert.deepEqual(steps(), before)
    s.update(6.1, 8.5, near)
    assert(s.sectors.cove)
    assert.deepEqual(since(before), [4, 4, 1])
    for (const b of basins) assert(Math.abs(6.1 - b.time) < b.dt)
    const resumed = steps()
    s.update(6.2, 8.5, near)
    assert.deepEqual(since(resumed), [12, 12, 4])
  }
  // A brief step across the boundary can be replayed completely.
  const before = steps()
  const skipped = basins.map(b => b.stats.skipped)
  s.update(6.24, 8.5, { x: 0, z: -22.01 })
  s.update(6.3, 8.5, { x: 0, z: -21.99 })
  assert.deepEqual(since(before), [12, 12, 4])
  assert.deepEqual(basins.map(b => b.stats.skipped), skipped)
})

test('planned survey uploads bound the actual wet rows and leave uncovered gaps', () => {
  const cells = [63, 0, 1, 8, 55, 18, 10, 19, 38, 47].map((i) => ({ i }))
  const bands = surveyBands(cells, 8, 8)
  assert.equal(bands.length, 4)
  assert.deepEqual(surveyBands([], 8, 8), [])
  for (const { i } of cells) {
    const x = i % 8, y = Math.floor(i / 8)
    assert(bands.some((b) => x >= b.x && x < b.x + b.width && y >= b.start && y < b.start + b.count))
  }
  assert.deepEqual(bands.map((b) => b.slot), [0, 1, 2, 3])
  assert(bands.reduce((total, b) => total + b.width * b.count, 0) < 20)
})
