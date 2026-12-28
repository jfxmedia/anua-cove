import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { mirrorVisibility } from '../src/reflection.js'
import { distantGrid } from '../src/terrain-detail.js'
import { autoResolution, readEffects, saveEffects } from '../src/resolution.js'
import { sceneryVisibility } from '../src/visibility.js'
import { Swash } from '../src/swash.js'
import { ShallowWater } from '../src/shallow-water.js'
import { FoamBank, bankCapacity } from '../src/foam-bank.js'
import { FoamDrift } from '../src/foam-drift.js'
import { binary } from '../src/shore-binary.js'
import { foamTransferMode } from '../src/shore-kernel.js'
import { shoreThread, shoreSchedule } from '../src/shore-worker.js'
import { surveyThread } from '../src/survey-worker.js'
import { swellTest } from './swell-fixture.mjs'

test('desktop and handhelds can overlap the survey without ever waiting for a worker to draw', () => {
  assert.equal(shoreSchedule(true, 8, null), 'pipeline')
  assert.equal(shoreSchedule(true, 8, '0'), 'local')
  assert.equal(shoreSchedule(true, 8, '1'), 'parallel')
  assert.equal(shoreSchedule(false, 8, '2'), 'deferred')
  assert.equal(shoreSchedule(false, 4, null), 'pipeline')
  assert.equal(shoreSchedule(false, 4, '0'), 'local')
  for (const mode of [null, '1', '2']) assert.equal(shoreSchedule(true, 2, mode), 'local')
})

test('mirror hints expire and a late answer cannot hide a new camera', () => {
  const c = new T.PerspectiveCamera()
  c.position.y = 4
  let report
  const probe = mirrorVisibility(() => ({
    sample(depth, m, done) {
      report = done
    },
  }))
  const check = (t) => probe.hidden(c, t, true)
  assert(!check(0))
  probe.sample(c, 0)
  report(true)
  assert(check(0.1))
  assert(!check(0.33))
  probe.sample(c, 0.34)
  c.rotateY(0.1)
  assert(!check(0.35))
  report(true)
  assert(!check(0.36))
  probe.sample(c, 0.4)
  report(true)
  assert(check(0.48))
  c.position.y = 1.8
  assert(!check(0.49))
})

test('a pending depth check cannot move the lens of an accepted empty result', () => {
  const camera = new T.PerspectiveCamera()
  camera.position.y = 4
  const reports = []
  const probe = mirrorVisibility(() => ({
    sample: (depth, inverse, done) => reports.push(done),
  }))
  const hidden = (time) => probe.hidden(camera, time, true)
  probe.sample(camera, 0)
  reports[0](true)
  camera.position.x = 0.04
  assert(hidden(0.16))
  probe.sample(camera, 0.16)
  camera.position.x = 0.08
  assert(!hidden(0.18))
  reports[1](true)
  assert(!hidden(0.19))
  probe.sample(camera, 0.25)
  reports[2](true)
  assert(hidden(0.3))
  camera.zoom = 0.8
  camera.updateProjectionMatrix()
  assert(!hidden(0.31))
})

test('an elevated walk and turn drop stale depth checks and resume at the settled lens', () => {
  const camera = new T.PerspectiveCamera()
  camera.position.y = 4
  const reports = []
  const probe = mirrorVisibility(() => ({
    sample: (depth, inverse, done) => reports.push(done),
  }))
  function frame(time) {
    const hidden = probe.hidden(camera, time, true)
    probe.sample(camera, time)
    return hidden
  }
  assert(!frame(0))
  for (let i = 1; i <= 60; i++) {
    if (i <= 30) camera.position.x += 0.075
    else camera.rotateY(0.02)
    assert(!frame(i / 30))
  }
  assert.equal(reports.length, 1)
  reports[0](true)
  assert(!frame(2.02))
  assert(!frame(2.06))
  assert.equal(reports.length, 2)
  reports[1](true)
  assert(frame(2.08))
  assert(!frame(0), 'rewind invalidates a previous hint')
  assert.equal(reports.length, 3)
  assert(!probe.hidden(camera, 0.01, false))
  reports[2](true)
  assert(!frame(0.02))
})

test('coarse patches keep the full border, winding and no interior cracks', () => {
  for (const cols of [17, 18, 49])
    for (const rows of [15, 16, 51]) {
      const a = distantGrid(cols, rows, Uint32Array)
      assert(a.length < 6 * (cols - 1) * (rows - 1))
      const edges = new Set()
      for (let j = 0; j < a.length; j += 3) {
        const [u, v, w] = a.subarray(j, j + 3)
        const x = (k) => k % cols,
          z = (k) => Math.floor(k / cols)
        assert((z(v) - z(u)) * (x(w) - x(u)) > (x(v) - x(u)) * (z(w) - z(u)))
        for (const [p, q] of [
          [u, v],
          [v, w],
          [w, u],
        ]) {
          if (!edges.delete(q + ',' + p)) edges.add(p + ',' + q)
        }
      }
      assert.equal(edges.size, 2 * (cols + rows - 2))
      for (const key of edges) {
        const [a, b] = key.split(',').map(Number)
        assert([1, cols].includes(Math.abs(b - a)))
      }
    }
})

test('Auto lowers secondary targets first and respects a fixed scene size', () => {
  const settings = new Map()
  const store = { getItem: (k) => settings.get(k), setItem: (k, v) => settings.set(k, v) }
  saveEffects(store, 'auto')
  assert.equal(readEffects(store, true), 'auto')
  const auto = autoResolution()
  auto.reset('balanced', true)
  let pct = 100
  for (let i = 0; i < 40; i++) pct = auto.sample(50, pct)
  assert.equal(auto.effects, 'economy')
  assert.equal(pct, 100)
  auto.reset('full', false, 1000 / 60)
  // Each lower effect tier actually buys time on this pixel-bound fixture.
  // An unchanged slow cadence must instead restore the previous tier.
  const cost = { full: 42, balanced: 32, economy: 24 }
  for (let i = 0; i < 500; i++) assert.equal(auto.sample(cost[auto.effects], 85), 85)
  assert.equal(auto.effects, 'economy')
  for (let i = 0; i < 1500; i++) assert.equal(auto.sample(10, 85), 85)
  assert.equal(auto.effects, 'full')
})

test('low plants use per-pass ranges and restore all instances and fades on Full', () => {
  const mesh = new T.InstancedMesh(
    new T.BoxGeometry(),
    new T.ShaderMaterial({
      name: 'blade',
      defines: { FOLIAGE: 1, FLEX: 1, RANGE_FADE: 1 },
    }),
    4,
  )
  for (const [i, d] of [2, 10, 19, 25].entries()) {
    mesh.setMatrixAt(i, new T.Matrix4().makeTranslation(0, 0, -d))
    mesh.setColorAt(i, new T.Color(1, 1, 1))
  }
  mesh.layers.enable(2)
  mesh.layers.enable(3)
  const c = new T.PerspectiveCamera(70, 1, 0.1, 50)
  c.updateMatrixWorld()
  const vis = sceneryVisibility(mesh, new T.Vector3(0, 1, 0))
  for (const reduced of [false, true, false]) {
    vis.cameras(c, c, true, null, c.position, reduced)
    for (const [layer, n, radius] of [
      [3, 2, 16],
      [2, 1, 6],
      [0, 3, 22],
    ]) {
      vis.prepare(c, layer)
      assert.equal(mesh.count, reduced ? n : 4)
      assert.equal(mesh.userData.fadeSphere.w, reduced ? radius : 30)
      assert.equal(mesh.instanceMatrix.array[14], -2)
    }
  }
})

function advanceWithWasmParity(m, steps) {
  const module = new WebAssembly.Module(Buffer.from(binary, 'base64'))
  const api = new WebAssembly.Instance(module).exports
  api.memory.grow(1)
  const fields = ['bed', 'depth', 'u', 'v', 'c', 'next', 'qx', 'qz', 'mass', 'head']
  const data = fields.map((field, j) => {
    const a = new Float64Array(api.memory.buffer, api.__heap_base.value + 8 * m.n * j, m.n)
    a.set(m[field])
    return a
  })
  const ptr = data.map((a) => a.byteOffset)
  let limited = 0
  for (let step = 0; step < steps; step++) {
    m.advance(1 / 120)
    limited += api.integrate(m.w, m.n, 1 / 120, m.dx, ...ptr, +m.surf)
    assert.equal(limited, m.stats.limited)
    fields.forEach((key, j) => assert.deepEqual(data[j], m[key], key))
  }
}

test('paired fluxes preserve the JS accumulation order at walls, dry fronts and odd row ends', () => {
  for (const width of [6, 7]) for (const surf of [false, true]) {
    const m = new ShallowWater(width, 5, 0.09375)
    m.surf = surf
    for (let i = 0; i < m.n; i++) {
      m.bed[i] = i === 10 ? 1 : (i % 5) / 100
      m.depth[i] = i === 10 || i % 13 === 0 ? 0 : i === 17 ? 1e-7 : 0.1 + i / 200
      m.u[i] = (i % 9 - 4) * 0.38
      m.v[i] = i === 19 ? -6 : (i % 7 - 3) * 0.41
      m.c[i] = (i % 11) / 11
    }
    advanceWithWasmParity(m, 8)
  }
})

test('small surf pulses travel at the shallow-water speed without excessive damping in JS and Wasm', () => {
  // Linear right-going mode on a level bed. The walls are out of reach.
  // Height floors round down the measured v0.139 retention after two seconds.
  for (const [h, floor] of [[0.1, 0.76], [0.4, 0.67]]) {
    const m = new ShallowWater(257, 1, 0.09375)
    m.surf = true
    m.bed.fill(-h)
    m.reset()
    const speed = Math.sqrt(9.81 * h)
    const amplitude = h * 1e-4
    const origin = 100
    for (let i = 0; i < m.n; i++) {
      const x = (i - origin) * m.dx
      const rise = amplitude * Math.exp(-0.5 * (x / 0.6) ** 2)
      m.depth[i] += rise
      m.u[i] = speed * rise / h
    }
    advanceWithWasmParity(m, 240)
    // Interpolate the peak between cells to resolve a half-cell travel error.
    const peak = Math.max(...m.depth)
    const i = m.depth.indexOf(peak)
    const left = m.depth[i - 1] - peak
    const right = m.depth[i + 1] - peak
    const offset = 0.5 * (left - right) / (left + right)
    const travel = (i + offset - origin) * m.dx
    assert(Math.abs(travel - 2 * speed) < 0.5 * m.dx, `depth ${h}, travel ${travel}`)
    const retained = (peak - h) / amplitude
    assert(retained >= floor && retained <= 1, `depth ${h}, retained ${retained}`)
  }
})

test('scalar foam transfer requires an explicit verification trial', () => {
  const mode = query => foamTransferMode(new URLSearchParams(query))
  for (const query of [
    '', 'foamTransfer=scalar', 'trials=1&foamTransfer=scalar', 'verify&foamTransfer=scalar',
    'verify&trials=0&foamTransfer=scalar', 'verify&trials=1', 'verify&trials=1&foamTransfer=simd',
  ]) assert.equal(mode(query), 'simd')
  assert.equal(mode('verify&trials=1&foamTransfer=scalar'), 'scalar')
})

swellTest('native foam pairs match JS at capacity, through landing, compaction and rock corners', () => {
  checkFoamPairs('simd')
})

swellTest('scalar trial uses the same ordered contacts at capacity across all three banks', (ctx) => {
  const previous = globalThis.location
  ctx.after(() => {
    if (previous === undefined) delete globalThis.location
    else globalThis.location = previous
  })
  globalThis.location = { search: '?verify&trials=1&foamTransfer=scalar' }
  checkFoamPairs('scalar')
})

function checkFoamPairs(mode) {
  const s = new Swash(false, true)
  s.flow.bake()
  s.installPool(false)
  assert.equal(s.kernel.foamTransfer, mode)
  const dt = 1 / 30
  const banks = [s.sand, s.pool, s.roaming].map((pool) => {
    const { bank, bounds, model, dx, w } = pool
    const js = new FoamBank(pool)
    assert(bank.pairs)
    model.bed.fill(0)
    model.depth.fill(0.04)
    model.c.fill(0.6)
    pool.weight.fill(1)
    pool.solid.fill(0)
    const limit = pool === s.sand ? bankCapacity : 128
    for (let i = w + 1; bank.live.length < limit && i < model.n - w; i++) {
      if (i % w === 0 || i % w === w - 1) continue
      model.u[i] = Math.sin(i) * 0.25
      model.v[i] = Math.cos(i) * 0.25
      bank.feed(pool, i, 0.4, 4, 0.8, 0.5, dt)
    }
    assert(bank.live.length >= limit)
    bank.live.length = limit
    const [p, q, drop, , twin] = bank.live
    p.x = bounds.left + 2 * dx - 0.01
    p.z = bounds.south + 2 * dx - 0.01
    q.x = p.x + 0.02
    q.z = p.z + 0.02
    pool.solid[w + 2] = 1
    drop.y = 0.06
    twin.x = p.x
    twin.z = p.z
    js.live = bank.live.map((parcel) => ({ ...parcel }))
    return { pool, bank, js, drop, limit }
  })
  for (let step = 0; step < 5; step++) {
    for (const { pool, bank, js, drop, limit } of banks) {
      if (step === 1) bank.live[3].x = js.live[3].x = pool.bounds.left - pool.dx
      bank.advance(pool, dt)
      js.advance(pool, dt)
      assert.equal(bank.live.length, step ? limit - 1 : limit)
      assert.deepEqual(bank.live, js.live)
      assert.deepEqual(bank.head, js.head)
      assert.equal(drop.y === null, step > 0)
    }
  }
}

swellTest('native basin strips match JS through foam, dry sand and signed flow', () => {
  const s = new Swash(false, true)
  s.flow.bake()
  s.installPool(false)
  assert(s.kernel)
  const stream = s.spring
  assert(Object.hasOwn(stream, 'surface'))
  for (let step = 0; step < 2; step++) {
    stream.splash(6.1, 0.25, 0.8)
    stream.advance(1 + step * stream.dt)
    const bytes = stream.bytes.slice()
    const levels = stream.waterline.slice()
    Object.getPrototypeOf(stream).surface.call(stream)
    assert.deepEqual(stream.bytes, bytes)
    assert.deepEqual(stream.waterline, levels)
  }
  for (const b of [s.pool, s.sand, s.roaming]) {
    assert.equal(b.bytes, b.texture.image.data)
    assert(Object.hasOwn(b, 'packSurface'))
    const m = b.model
    for (let i = 0; i < m.n; i++) {
      b.waterline[i] = ((i % 231) - 115) / 100
      b.shear[i] = (i % 17) / 17
      b.front[i] = (i % 13) / 13
      m.depth[i] = (i % 20) / 1000
      m.c[i] = (i % 37) / 37
      if (!b.porous) continue
      m.u[i] = ((i % 109) - 54) / 20
      m.v[i] = -m.u[i]
      b.roller.air[i] = (i % 79) / 79
      b.drift.film[i] = (i % 31) / 31
      b.crest[i] = (i % 9) / 9
      b.rise[i] = ((i % 91) - 45) / 20
      b.breaking[i] = (i % 9) / 9
      b.solid[i] = i % 2
    }
    b.bytes.fill(73)
    Object.getPrototypeOf(b).packSurface.call(b)
    const expected = b.bytes.slice()
    b.bytes.fill(73)
    b.packSurface()
    assert.deepEqual(b.bytes, expected)
    if (!b.porous) continue
    assert.equal(typeof b.drift.transport, 'function')
    const reference = new FoamDrift(m.n)
    reference.film.set(b.drift.film)
    for (let i = 0; i < m.n; i++) {
      b.drift.slip[i] = reference.slip[i] = (i % 5) / 25
      b.drift.lip[i] = reference.lip[i] = (i % 17) / 100
      b.roller.u[i] = Math.sin(i)
      b.roller.v[i] = Math.cos(i)
    }
    // Both orders of the ping-pong fields across two phase resets.
    for (let j = 0; j < 8; j++) {
      b.time = 0.35 + j * 0.1
      reference.advance(b)
      b.drift.advance(b)
      assert.deepEqual(b.drift.fields, reference.fields)
    }
    // Shape both the live and output buffers. Exercise boundary
    // rows, separated wet runs, alternating sweeps and float stores.
    assert.notEqual(b.drift.shape, reference.shape)
    for (const fields of [b.drift.fields, b.drift.next]) {
      for (let i = 0; i < m.n; i++) {
        m.depth[i] = i % 17 === 7 ? 0 : 0.022
        for (let k = 0; k < 4; k++) fields[k][i] = 0.53 * Math.sin(i * 1.32 + k)
      }
      const expected = fields.map(f => f.slice())
      for (const [passes, reverse] of [[1, 1], [1, 0], [4, 0]]) {
        reference.shape(expected, m.depth, b.w, b.dx, passes, reverse)
        b.drift.shape(fields, m.depth, b.w, b.dx, passes, reverse)
        assert.deepEqual(fields, expected)
      }
    }
    assert.equal(typeof b.drift.packPaths, 'function')
    const width = 2 * b.w + 5
    const atlas = () => ({ width, data: new Uint8Array(4 * width * (2 * b.h + 3)).fill(37) })
    for (const horizontal of [false, true]) {
      const actual = atlas(), expected = atlas()
      // Include negative offsets, saturation and signed half-texel ties.
      for (let k = 0; k < 4; k++) {
        const f = b.drift.fields[k]
        f.fill((k % 2 ? -1 : 1) * (horizontal ? 2.1 : 0.125 + 0.5 / 16384), 0, b.w * 3)
        reference.fields[k].set(f)
      }
      reference.write(expected, 2, 1, b, horizontal)
      b.drift.write(actual, 2, 1, b, horizontal)
      assert.deepEqual(actual.data, expected.data)
    }
  }
})

swellTest('worker and local swash agree through foam impacts, skipped draws and reset', async (t) => {
  // Execute the same worker entry and detach the actual transfer buffers.
  let hold = false,
    release
  const site = {
    postMessage(data, transfer) {
      const packet = structuredClone(data, { transfer })
      const deliver = () => worker.onmessage({ data: packet })
      if (hold) release = deliver
      else queueMicrotask(deliver)
    },
  }
  let worker
  t.after(() => {
    delete globalThis.self
    delete globalThis.Worker
  })
  globalThis.self = site
  globalThis.Worker = class {
    constructor() {
      worker = this
      shoreThread()
    }
    postMessage(data, transfer) {
      site.onmessage({ data: structuredClone(data, { transfer }) })
    }
    terminate() {}
  }
  const s = new Swash(true, true)
  s.flow.bake()
  for (const c of s.cells) if (c.x < -12) s.contact.active[c.i] = 1
  s.installPool(true)
  s.enableWorker()
  await Promise.resolve()
  const p = { x: -4.655, z: -0.425 }
  async function run(background) {
    s.reset()
    let jobs = 0
    for (let k = 0; k < 9; k++) {
      if (k === 4) s.bubbles(12, -1, 0.35)
      const pending = s.update(1 + k * 0.033, 12, p, background)
      if (pending) {
        assert(await pending)
        jobs++
      }
    }
    if (background) assert(jobs > 0)
    return [s.data, s.currentFrames, s.foam, s.previousHeight, s.contact.signal, s.contact.bytes].map(
      (a) => a.slice(),
    )
  }
  const baseline = await run(false)
  const replay = await run(false)
  const parallel = await run(true)
  for (const attempt of [replay, parallel])
    baseline.forEach((a, i) =>
      assert(Buffer.from(a.buffer).equals(Buffer.from(attempt[i].buffer)), 'channel ' + i),
    )
  // Deposit spray between the basin step and submission. A withheld
  // packet must reproduce the on-time result without awaiting a timer.
  async function pipeline(late) {
    s.reset()
    s.update(1, 12, p)
    for (let k = 1; k <= 4; k++) {
      const t = 1 + k * 0.06
      assert.equal(s.update(t, 12, p, 'deferred'), undefined)
      assert.equal(s.last, 1 + (k - 1) * 0.06)
      assert(Math.abs(s.sand.time - t) < s.sand.dt)
      s.bubbles(12, -1, 0.35)
      hold = late
      s.submitSurvey()
      await Promise.resolve()
      await Promise.resolve()
      const profile = {}
      s.flushSurvey(profile)
      assert.equal(profile.worker, late ? 'fallback' : 'completed')
      assert.equal(s.last, t)
      if (hold) release()
      hold = false
      await Promise.resolve()
      assert.equal(s.survey, null)
    }
    return [s.data, s.foam, s.currentFrames, s.contact.bytes].map((a) => a.slice())
  }
  const timely = await pipeline(false)
  const late = await pipeline(true)
  timely.forEach((a, i) => assert.deepEqual(a, late[i]))
  s.update(1.4, 12, p, 'deferred')
  s.submitSurvey()
  s.reset()
  await Promise.resolve()
  await Promise.resolve()
  s.flushSurvey()
  assert.equal(s.last, -100)
  s.update(1.42, 12, p)
  const pending = s.update(1.5, 12, p, true)
  s.reset()
  assert.equal(await pending, false)
  assert.equal(s.last, -100)

  // A delayed reply must never overwrite the local fallback or get
  // mistaken for the next request. Exercise an intervening local step.
  async function delayed(background) {
    s.reset()
    s.update(2, 12, p)
    hold = background
    const profile = {}
    await s.update(2.07, 12, p, background, profile)
    if (background) {
      assert.equal(profile.worker, 'fallback')
      assert(profile.waitMs >= 0)
    }
    assert.equal(s.update(2.14, 12, p, background), undefined)
    if (background) release()
    hold = false
    const resumed = {}
    await s.update(2.21, 12, p, background, resumed)
    if (background) assert.equal(resumed.worker, 'completed')
    return [s.data, s.foam, s.currentFrames, s.contact.bytes].map((a) => a.slice())
  }
  const local = await delayed(false)
  const recovered = await delayed(true)
  local.forEach((a, i) => assert(Buffer.from(a.buffer).equals(Buffer.from(recovered[i].buffer))))
})

swellTest('complete survey snapshots match local rock wetness, impulses and both foam buffers', async (t) => {
  let release, hold = false
  const site = {
    postMessage(data, transfer) {
      const packet = structuredClone(data, { transfer })
      const send = () => worker.onmessage({ data: packet })
      if (hold) release = send
      else queueMicrotask(send)
    },
  }
  let worker
  globalThis.self = site
  globalThis.Worker = class {
    constructor() {
      worker = this
      surveyThread()
    }
    postMessage(data, transfer) {
      if (data.spans) {
        // The unsurveyed corner never needs a rock dose or coating transfer.
        assert(!data.spans.some(([id, offset]) => id >= 13 && offset === 0))
      }
      site.onmessage({ data: structuredClone(data, { transfer }) })
    }
    terminate() {}
  }
  t.after(() => {
    delete globalThis.self
    delete globalThis.Worker
  })
  const s = new Swash(false, true)
  s.flow.bake()
  for (const c of s.cells) if (c.x < 0) s.contact.active[c.i] = 1
  assert.equal(s.advected[0], 0)
  s.contact.active[0] = 1
  s.installPool(false)
  s.enableWorker('pipeline')
  await Promise.resolve()
  const p = { x: -1.7, z: -0.5 }
  async function run(mode) {
    s.reset()
    s.update(1, 12, p)
    for (let j = 1; j <= 6; j++) {
      // Interleave a synchronous solve, then re-enter the worker with a
      // changed basin, dose and foam history.
      const schedule = j === 4 ? false : mode
      const time = 1 + j * 0.055
      const stats = {}
      assert.equal(s.update(time, 12, p, schedule), undefined)
      if (schedule) assert(s.survey?.pipeline)
      s.contact.deposit(0, 0.25)
      s.bubbles(-1.7, -0.5, 0.71)
      s.contact.splash(-1.7, 0.15, -0.5, 0.019)
      s.bubbles(-8, -8, 0.31)
      await Promise.resolve()
      await Promise.resolve()
      s.flushSurvey(stats)
      if (schedule) assert.equal(stats.worker, 'completed')
      assert.equal(s.last, time)
    }
    return [s.currentFrames, s.data, s.foam, s.nextFoam, s.previousHeight, s.velocityX,
      s.velocityZ, s.contact.signal, s.contact.dose, s.contact.bytes, s.contact.changed]
      .map(a => a.slice())
  }
  const baseline = await run(false)
  const complete = await run('pipeline')
  baseline.forEach((a, i) => assert(a.every((x, j) => x === complete[i][j]), 'channel ' + i))
  hold = true
  s.update(1.4, 12, p, 'pipeline')
  const last = s.last
  s.bubbles(-1.7, -0.5, 0.71)
  s.contact.splash(-1.7, 0.15, -0.5, 0.019)
  s.update(1.43, 12, p, 'pipeline')
  assert.equal(s.last, last)
  assert(Math.abs(s.sand.time - 1.43) < s.sand.dt)
  const profile = {}
  s.flushSurvey(profile)
  assert.equal(profile.worker, 'fallback')
  assert.equal(s.contact.pendingSplashes, null)
  s.reset()
  release()
  await Promise.resolve()
  s.flushSurvey()
  assert.equal(s.last, -100)
  hold = false
  const resumed = await run('pipeline')
  baseline.forEach((a, i) => assert(a.every((x, j) => x === resumed[i][j]), 'resumed channel ' + i))
  // Miss a deadline after a slow callback. The simulation clock can be
  // ahead of the worker clock. Never recompute two surveys on recovery.
  hold = true
  s.update(1.4, 12, p, 'pipeline', {})
  s.bubbles(-1.7, -0.5, 0.7)
  s.contact.splash(-1.7, 0.15, -0.5, 0.019)
  const original = s.finishUpdate
  let solves = 0
  s.finishUpdate = function (...args) {
    solves++
    original.apply(this, args)
  }
  s.update(1.49, 12, p, 'pipeline')
  assert.equal(solves, 0)
  await new Promise((resolve) => setTimeout(resolve, 120))
  const missed = {}
  s.flushSurvey(missed, true)
  s.update(1.53, 12, p, 'pipeline', missed)
  assert.equal(missed.worker, 'fallback')
  assert.equal(solves, 1)
  assert.equal(s.last, 1.53)
  assert.equal(s.contact.pendingSplashes, null)
  release()
  await Promise.resolve()
  assert.equal(s.survey, null)
  hold = false
  s.update(1.6, 12, p, 'pipeline')
  await Promise.resolve()
  await Promise.resolve()
  const recovered = {}
  s.flushSurvey(recovered, true)
  assert.equal(recovered.worker, 'completed')
  assert.equal(s.last, 1.6)

  // On the first tick back, both paths must read the same aged source
  // and keep the new drop replayed after the worker snapshot.
  async function wake(mode) {
    s.reset()
    s.setParticles(false)
    s.update(2, 8.5, p)
    const inland = { x: 0.38, z: 30 }
    s.update(2.05, 8.5, inland)
    s.update(17, 8.5, inland)
    s.bubbles(-5.67, -2.02, 0.7)
    s.update(17.1, 8.5, inland)
    s.update(17.15, 8.5, p, mode)
    s.bubbles(-5.67, -2.02, 0.4)
    await Promise.resolve()
    await Promise.resolve()
    const profile = {}
    s.flushSurvey(profile)
    if (mode) assert.equal(profile.worker, 'completed')
    return [s.data, s.foam, s.nextFoam, s.previousHeight, s.currentFrames, s.contact.bytes]
      .map((field) => field.slice())
  }
  const localWake = await wake(false)
  const workerWake = await wake('pipeline')
  localWake.forEach((a, i) => assert(a.every((x, j) => x === workerWake[i][j]), 'wake channel ' + i))
  s.parallel.stop()
})
