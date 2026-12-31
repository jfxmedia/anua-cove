import { sandStart } from '../src/wave-layout.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { crossing, pickup, surfContact } from '../src/surf-contact.js'
import { rockSpray } from '../src/spray.js'
import { surveyIndex } from '../src/shore-pages.js'
import { Swash } from '../src/swash.js'
import { Vector2, Vector4 } from 'three'
import { waveletField } from '../src/wavelets.js'
import { swellTest } from './swell-fixture.mjs'

function flat(w) {
  const n = (w * w * 3) / 4
  const signal = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) {
    signal[4 * i + 2] = 150
    signal[4 * i + 3] = 180
  }
  return {
    w,
    pages: 1,
    pageSize: n,
    previousHeight: new Float32Array(n).fill(0.04),
    velocityX: new Float32Array(n),
    velocityZ: new Float32Array(n),
    advected: new Uint8Array(n).fill(1),
    contact: { signal },
    flow: { distance: new Float32Array(n).fill(99) },
  }
}

test('a wet rising glancing collision follows relative motion and rejects shear or dry gaps', () => {
  const s = flat(24)
  const i = 12 + 8 * s.w
  const hit = {}
  const meet = () => crossing(s, i, 2, 0.04, 0.19, hit)
  s.velocityX.fill(0.4)
  assert.equal(meet(), 0)
  assert.equal(hit.lift, 0)
  s.velocityZ.fill(0.4)
  s.velocityX[i + 2] = -0.4
  assert.equal(meet(), 1)
  assert.equal(hit.lift, 0.26 * 0.04)
  assert.equal(hit.nx, 1)
  assert.equal(hit.nz, 0)
  assert.equal(crossing(s, i, 2, 0.04, -0.2, hit), 0)
  assert.equal(crossing(s, i, 2, 0.002, 0.2, hit), 0)
  s.previousHeight[i - 1] = -0.02
  assert.equal(meet(), 0)
  assert.equal(hit.lift, 0)
  s.previousHeight[i - 1] = 0.04
  s.flow.distance[i] = 1
  assert.equal(meet(), 0)
  s.flow.distance[i] = 99
  s.velocityZ[i + 2 * s.w] = 1.3
  assert.equal(meet(), 0)
  s.velocityX.fill(0)
  s.velocityZ.fill(0)
  s.velocityX[i - 2 * s.w] = 0.9
  s.velocityX[i + 2 * s.w] = -0.9
  assert.equal(meet(), 0)
  assert.equal(hit.lift, 0)
})

test('diagonal pressure cannot jump a dry or solid corner on a survey or moving bed', () => {
  for (const step of [1, 2, 3]) for (const direction of [-1, 1]) {
    const s = flat(24)
    const i = 12 + 8 * s.w, stride = 1 + direction * s.w
    const u = s.velocityX, v = s.velocityZ
    u[i - step] = 0.11 // compression, but no opposing cardinal pair
    u[i - step * stride] = 0.4
    u[i + step * stride] = -0.4
    v[i - step * stride] = direction * 0.4
    v[i + step * stride] = -direction * 0.4
    const hit = {}
    const meet = () => crossing(s, i, step, 0.04, 0.19, hit)
    for (const moving of [false, true]) {
      if (moving) {
        s.model = { u, v, depth: s.previousHeight }
        s.solid = new Uint8Array(u.length)
      }
      assert.equal(meet(), 1)
      for (const side of [-1, 1]) for (let k = 0; k < step; k++) {
        for (const off of [1, direction * s.w]) {
          const j = i + side * (k * stride + off)
          s.previousHeight[j] = -0.02
          assert.equal(meet(), 0)
          assert.equal(hit.lift, 0)
          s.previousHeight[j] = 0.04
          if (moving) s.solid[j] = 1
          else s.flow.distance[j] = 0
          assert.equal(meet(), 0)
          assert.equal(hit.lift, 0)
          if (moving) s.solid[j] = 0
          else s.flow.distance[j] = 99
        }
      }
      assert.equal(meet(), 1)
    }
  }
})

test('a calm return lifts clear water before it can throw foam', () => {
  const s = flat(24)
  const i = 12 + 8 * s.w
  const hit = {}
  s.velocityZ[i - 2 * s.w] = 0.09
  s.velocityZ[i + 2 * s.w] = -0.09
  const air = crossing(s, i, 2, 0.032, 0.06, hit)
  assert(hit.lift > 0.001 && hit.lift < 0.003)
  assert(air < 0.01)
  crossing(s, i, 2, 0.032, -0.06, hit)
  assert.equal(hit.lift, 0)
})

test('the secondary ridge displaces water to both sides on both ripple grids', () => {
  for (const ppm of [16, 24]) {
    const swash = { rocks: { ppm }, w: ppm === 16 ? 384 : 512, contact: {} }
    let profile
    const renderer = {
      getRenderTarget() {},
      setRenderTarget() {},
      render(scene) {
        const { kicks, emit } = scene.children[0].material.uniforms
        if (emit.value && !profile) profile = kicks.value.image.data.slice()
      },
    }
    const field = waveletField(renderer, swash, {
      wavelets: {},
      rippleOrigin: { value: new Vector2() },
      wakeRegion: { value: new Vector4() },
    })
    field.advance(0)
    field.crest(0.5 / ppm, 0.5 / ppm, 0, 1, 0.01)
    field.advance(1 / 60)
    const stride = ppm * 32
    const at = 16 * ppm + 11 * ppm * stride
    const shoulder = stride * Math.round(ppm * 0.12)
    assert(profile[at] > 155)
    assert(profile[at - shoulder] < 128 && profile[at + shoulder] < 128)
    assert(profile[at + 2] > 128)
    const net = profile.reduce((sum, b) => sum + b - 128, 0)
    const volume = profile.reduce((sum, b) => sum + Math.abs(b - 128), 0)
    assert(Math.abs(net) < 0.06 * volume)
    field.dispose()
  }
})

test('sand needs energy and a shallow bed, with weaker resuspension in fast backwash', () => {
  const bore = pickup(0.03, 0.24, 0.75, 0.1, 0)
  const backwash = pickup(0.03, -0.24, 0.75, 0, 0)
  assert(bore > backwash && backwash > 0)
  assert.equal(pickup(0.03, 0, 0, 0, 0), 0)
  assert.equal(pickup(0.32, 0.24, 0.75, 1, 1), 0)
  assert.equal(pickup(0.0005, 0.24, 0.75, 1, 1), 0)
  assert(pickup(0.03, 0.08, 0, 0, 1) > 0.5)
})

function flatAtlas() {
  const s = flat(384)
  const atlas = { width: 350, height: 216, data: new Uint8Array(350 * 216 * 4).fill(73) }
  Object.assign(s, {
    sectors: { cove: true },
    current: new Uint8Array(4 * s.pageSize),
    data: new Uint8Array(4 * s.pageSize),
    pool: { w: 60 },
    sand: { w: 36, h: 33 },
    atlas: { image: atlas },
    last: 0,
  })
  return s
}

test('a diagonal fold emits no crest, spray or air until its dry corner floods', () => {
  const s = flatAtlas()
  const field = surfContact(s)
  const p = { x: 0, z: 0 }
  const i = surveyIndex(0.125, 0.125, s.w, 1)
  const { width, height, data } = s.atlas.image
  const [, , ox, oz] = field.uv
  const foam = 4 * (Math.round(ox * width) + Math.round(oz * height) * width) + 3
  field.advance(p)
  const step = 2 * (s.w + 1)
  s.velocityX[i - 2] = 0.11
  s.velocityX[i - step] = s.velocityZ[i - step] = 0.4
  s.velocityX[i + step] = s.velocityZ[i + step] = -0.4
  let lifts = 0
  const crest = () => lifts++
  s.previousHeight[i + 1] = -0.02
  s.last = 0.05
  assert.equal(field.advance(p, crest), undefined)
  assert.equal(lifts, 0)
  assert.equal(data[foam], 0)
  s.previousHeight[i + 1] = 0.04
  s.last = 0.1
  assert(field.advance(p, crest))
  assert.equal(lifts, 1)
  assert.equal(data[foam], 255)
})

test('fresh impact froth fans along the seam, stays off dry sand and drains without spreading again', () => {
  const s = flatAtlas()
  const field = surfContact(s)
  const p = { x: 0, z: 0 }
  const i = surveyIndex(0.125, 0.125, s.w, 1)
  const { width, data } = s.atlas.image
  const [, , ox, oz] = field.uv
  const center = Math.round(ox * width) + Math.round(oz * s.atlas.image.height) * width
  const foam = (offset) => data[4 * (center + offset) + 3]
  field.advance(p)
  s.velocityX[i - 2] = 0.5
  s.velocityX[i + 2] = -0.5
  s.previousHeight[surveyIndex(0.125, -0.125, s.w, 1)] = -0.1
  s.last = 0.05
  field.advance(p)
  const peak = foam(width)
  assert.equal(foam(0), 255)
  assert(peak > 0 && peak < foam(0))
  assert.equal(foam(-width) + foam(-1) + foam(1), 0)
  s.velocityX.fill(0)
  s.last = 0.15
  assert.equal(field.advance(p), undefined)
  assert(foam(width) > 0 && foam(width) < peak)
  assert.equal(foam(2 * width), 0)
})

test('the moving blend keeps the one-cell fringe when only the fading solve contains air', () => {
  const s = flatAtlas()
  const pending = new Map()
  s.atlas.userData = { updateRects: pending }
  const field = surfContact(s)
  const { width, height, data } = s.atlas.image
  const [, , ox, oz] = field.uv
  const center = Math.round(ox * width) + Math.round(oz * height) * width
  const i = surveyIndex(0.125, 0.125, s.w, 1)
  const foam = (dx, dz) => data[4 * (center + dx + dz * width) + 3]
  field.advance({ x: 0, z: 0 })
  s.velocityX[i - 2] = 0.5
  s.velocityX[i + 2] = -0.5
  s.last = 0.05
  field.advance({ x: 0, z: 0 })
  const fringe = foam(0, 1)
  assert(fringe > 0)
  pending.clear()
  field.present(0)
  assert.equal(foam(0, 1), 0)
  const [patch] = pending.values()
  assert(patch.width < 60 && patch.height < 60)
  field.present(1)
  assert.equal(foam(0, 1), fringe)

  s.previousHeight.fill(-0.02)
  s.last = 0.10
  field.advance({ x: -0.5, z: 0.75 })
  assert.equal(foam(2, -2), 0)
  // The missed blend and new solve must coalesce and cover the old footprint.
  assert.equal(pending.size, 1)
  assert.equal(patch.width, 60)
  assert.equal(patch.height, 60)
  field.present(0)
  assert.equal(foam(2, -2), fringe)
  assert.equal(foam(2, -3), 255)
  field.present(1)
  assert.equal(foam(2, -2) + foam(2, -3), 0)
})

test('separate folds can break together and carry their shared tangential drift', () => {
  const s = flatAtlas()
  const field = surfContact(s)
  const spray = rockSpray({ cells: [], rocks: { outlets: [] }, flow: { map: { image: {} } } }, false)
  const p = { x: 0, z: 0 }
  const hits = []
  function tick(time) {
    s.last = time
    spray.step(
      time,
      p,
      () => {},
      (e) => hits.push(e),
      field.advance(p),
    )
  }
  function meet(x) {
    const i = surveyIndex(x, 0.125, s.w, 1)
    s.velocityX[i - 2] = 0.5
    s.velocityX[i + 2] = -0.5
    s.velocityZ[i - 2] = s.velocityZ[i + 2] = 0.25
  }
  tick(0)
  meet(-1.125)
  meet(-0.875) // same seam
  meet(0.125)
  tick(0.05)
  assert.equal(hits.length, 2)
  assert(hits.every((hit) => !hit.wall && hit.nx === 1 && hit.along === 0.125))
  meet(1.375)
  tick(0.1)
  assert.equal(hits.length, 3)
  assert.equal(hits[2].x, 1.375)
  tick(0.15)
  assert.equal(hits.length, 3)
})

test('a collision inherits the moving waterline between survey cells and bounds steep rises', () => {
  const spray = rockSpray(
    {
      cells: [],
      rocks: { outlets: [] },
      flow: { map: { image: {} } },
      level: (x, z, t) => 0.08 + (t - 1) * (x === 0 ? 0.7 : 2),
    },
    false,
  )
  const p = { x: 0, z: 0 }
  const hits = []
  const drops = []
  const hit = { ...p, y: 0.035, nx: 1, nz: 0, power: 0.5, rise: 0.3, along: 0 }
  spray.step(0.95, p, () => {})
  spray.step(
    1,
    p,
    (d) => drops.push(d),
    (e) => hits.push(e),
    { ...hit, next: { ...hit, x: 1 } },
  )
  assert.equal(hits.length, 2)
  assert.equal(hits[0].y, 0.08)
  assert(Math.abs(hits[0].up - 0.7) < 1e-6)
  assert.equal(hits[1].up, 1.35)
  assert.equal(drops.length, 0)
})

test('only a fast rising wave triggers a wall impact and neither rock nor crest emits drops', () => {
  const s = flat(24)
  const i = 12 + 9 * s.w
  const p = { x: 0, z: 0 }
  const data = new Uint8Array(4 * s.pageSize)
  data.set([128, 255], 4 * i)
  s.flow.map = { image: { data } }
  s.flow.distance[i] = 1
  s.surge = new Float32Array(s.pageSize).fill(1)
  s.current = new Uint8Array(4 * s.pageSize).fill(255)
  s.cells = [{ ...p, i, fx: 0, fz: 1, y: -0.12 }]
  s.rocks = { outlets: [] }
  s.local = () => ({ index: () => i })
  s.level = () => 0.06
  const spray = rockSpray(s, false)
  const drops = []
  const currents = [
    [0.16, 0.2],
    [0.6, 0.027],
    [0.6, 0.2],
  ]
  for (const [k, [speed, rate]] of currents.entries()) {
    s.velocityZ[i] = -speed
    s.contact.signal[4 * i + 3] = Math.round(128 + 252 * rate)
    for (let j = 0; j < 90; j++) spray.step(3 * k + j / 30, p, (d) => drops.push(d))
    if (k < 2) assert.equal(spray.contacts, 0)
  }
  assert(spray.contacts > 0)
  assert.equal(drops.length, 0)
})

test('a redirected current can strike the lee side of a rock once, only while rising', () => {
  const s = flat(24)
  const i = 12 + 8 * s.w
  const p = { x: 0, z: 0 }
  const data = new Uint8Array(4 * s.pageSize)
  data.set([176, 192], 4 * i)
  s.flow.map = { image: { data } }
  s.flow.distance[i] = 1
  s.surge = new Float32Array(s.pageSize).fill(1)
  s.current = new Uint8Array(4 * s.pageSize).fill(255)
  s.cells = [{ ...p, i, fx: 0.6, fz: 0.8, y: 0 }]
  s.rocks = { outlets: [] }
  s.local = () => ({ index: () => i })
  s.level = () => 0.16
  const spray = rockSpray(s, false)
  const hits = []
  const tick = (time) =>
    spray.step(
      time,
      p,
      () => {},
      (e) => hits.push(e),
    )
  tick(0)
  s.velocityX[i] = 1
  tick(0.01)
  assert.equal(hits.length, 0)
  s.velocityX[i] = -1
  tick(0.02)
  tick(0.03)
  assert.equal(hits.length, 1)
  assert(hits[0].wall && hits[0].power > 0.4)
  assert.equal(hits[0].nx, 0.6)
  assert.equal(hits[0].nz, 0.8)
  assert.equal(hits[0].along, 0.49 * 0.8)
  s.contact.signal[4 * i + 3] = 100
  tick(0.31)
  assert.equal(hits.length, 1)
})

test('scrolling a dry contact grid then wetting it matches a fresh survey at the destination', () => {
  const s = flatAtlas()
  // Distinct sand energy and obstacles expose swapped rows and wrapped columns.
  for (let i = 0; i < s.pageSize; i++) {
    s.current[4 * i + 2] = (17 * i + Math.floor(i / s.w)) % 256
    s.contact.signal[4 * i + 3] = 128
    if (i % 23 === 0) s.data[4 * i + 3] = 255
    if (i % 19 === 0) s.flow.distance[i] = 0
  }
  const { data } = s.atlas.image
  const field = surfContact(s)
  for (const [dx, dz] of [[1, 0], [0, -1], [-3, 2], [2, -5], [59, 1], [-60, 0], [0, 61]]) {
    field.reset()
    s.previousHeight.fill(-1)
    field.advance({ x: -dx / 4, z: -dz / 4 })
    s.last += 0.05
    s.previousHeight.fill(0.04)
    field.advance({ x: 0, z: 0 })
    const scrolled = data.slice()
    field.reset()
    field.advance({ x: 0, z: 0 })
    assert(scrolled.every((v, i) => v === data[i]), 'shift ' + [dx, dz])
  }
})

test('a moving tile keeps world history, clears sand before foam and never replays a collision', () => {
  const s = flatAtlas()
  const { image: atlas } = s.atlas
  const field = surfContact(s)
  const p = { x: 0, z: 0 }
  const x = -0.125,
    z = 0.125
  const i = surveyIndex(x, z, s.w, 1)
  function sample() {
    const [sx, sz, ox, oz] = field.uv
    const col = Math.floor((ox + sx * (x - field.shift.x)) * atlas.width)
    const row = Math.floor((oz + sz * (z - field.shift.z)) * atlas.height)
    const k = 4 * (row * atlas.width + col)
    return Array.from(atlas.data.slice(k, k + 4))
  }
  field.advance(p)
  s.last = 0.05
  s.velocityX[i - 2] = 0.5
  s.velocityX[i + 2] = -0.5
  const lifts = []
  const crest = (x, z, nx, nz, lift) => lifts.push({ x, z, nx, nz, lift })
  const event = field.advance(p, crest)
  assert.equal(lifts.length, 1)
  const { lift } = lifts[0]
  assert(lift > 0.009 && lift <= 0.012)
  assert.deepEqual(lifts[0], { x, z, nx: 1, nz: 0, lift })
  assert(event.power > 0)
  assert.equal(field.advance(p), undefined)
  const spray = rockSpray({ cells: [], rocks: { outlets: [] }, flow: { map: { image: {} } } }, false)
  const drops = [],
    hits = []
  const tick = (time, event) =>
    spray.step(
      time,
      p,
      (d) => drops.push(d),
      (e) => hits.push(e),
      event,
    )
  tick(0)
  tick(0.05, event)
  tick(0.065, field.advance(p))
  assert.equal(hits.length, 1)
  assert.equal(hits[0].wall, false)
  assert.equal(drops.length, 0)
  const initial = sample()
  assert(initial[2] > 100 && initial[3] === 255)
  p.x = 0.25
  s.last = 0.1
  field.advance(p, crest)
  assert.equal(lifts.length, 1)
  s.velocityX.fill(0)
  p.x = 1
  for (const t of [0.2, 0.3, 0.4, 0.5]) {
    s.last = t
    field.advance(p)
  }
  const [r, g, sand, seam] = sample()
  assert.equal(r, 73)
  assert.equal(g, 73)
  assert(sand < 25 && seam > 100)
  field.reset()
  field.advance(p)
  assert.deepEqual(sample(), [73, 73, 0, 0])
})

test('sand and seam blend between solves in world space without feeding the display back', () => {
  const s = flatAtlas()
  const field = surfContact(s)
  const x = -0.125,
    z = 0.125
  const i = surveyIndex(x, z, s.w, 1)
  const { data, width, height } = s.atlas.image
  function sample() {
    const [sx, sz, ox, oz] = field.uv
    const a = Math.floor((ox + sx * (x - field.shift.x)) * width)
    const b = Math.floor((oz + sz * (z - field.shift.z)) * height)
    const k = 4 * (a + b * width)
    return Array.from(data.subarray(k, k + 4))
  }
  const clear = [73, 73, 0, 0]
  field.advance({ x: 0, z: 0 })
  s.last = 0.05
  s.velocityX[i - 2] = 0.5
  s.velocityX[i + 2] = -0.5
  const camera = { x: 0.75, z: -0.25 }
  assert(field.advance(camera).power > 0)
  const peak = sample()
  assert(peak[2] > 100 && peak[3] === 255)
  for (const blend of [0, 1 / 3, 2 / 3, 1]) {
    field.present(blend)
    const rgba = sample()
    assert.deepEqual(rgba.slice(0, 2), [73, 73])
    for (const c of [2, 3]) assert(Math.abs(rgba[c] - peak[c] * blend) < 1)
  }
  field.present(0)
  s.atlas.needsUpdate = false
  field.present(0)
  assert.equal(s.atlas.needsUpdate, false)
  assert.equal(field.advance(camera), undefined)
  assert.deepEqual(sample(), clear)

  // The clear display above must not erase the simulated remnant.
  s.last = 0.1
  s.velocityX.fill(0)
  field.advance({ x: -0.25, z: 0.5 })
  const tail = sample()
  assert(tail[2] > 0 && tail[2] < peak[2] && tail[3] > 200)
  field.present(0)
  assert.deepEqual(sample(), peak)
  field.present(1)
  assert.deepEqual(sample(), tail)
  s.last = 1
  field.advance(camera)
  field.present(0)
  assert.deepEqual(sample(), clear)
  field.reset()
  s.last = 0
  s.velocityX[i - 2] = 0.5
  s.velocityX[i + 2] = -0.5
  field.advance(camera)
  field.present(0)
  assert.deepEqual(sample(), peak)
})

swellTest('the same contact field runs on the outer shore in JS and Wasm', () => {
  const s = new Swash(true, true)
  s.flow.bake()
  s.installPool(true)
  const p = { x: 0, z: 64.83 }
  const wasm = s.kernel
  assert.ok(wasm)
  function trace(kernel) {
    s.kernel = kernel
    s.reset()
    const field = surfContact(s)
    const values = []
    for (let j = 0; j < 16; j++) {
      s.update(18 + j / 15, 9.7, p)
      field.advance(p)
      const { data, width } = s.atlas.image
      let sand = 0,
        seam = 0
      for (let y = 0; y < 60; y++)
        for (let x = 0; x < 60; x++) {
          const k = 4 * ((y + 4 * s.sand.h + 4) * width + sandStart + x)
          sand = Math.max(sand, data[k + 2])
          seam = Math.max(seam, data[k + 3])
        }
      values.push([sand, seam])
    }
    return values
  }
  const fast = trace(wasm)
  assert(fast.some(([sand]) => sand > 60))
  assert(fast.some(([, seam]) => seam > 60))
  const ref = trace(null)
  fast.forEach((v, i) => v.forEach((x, j) => assert(Math.abs(x - ref[i][j]) <= 1)))
})

swellTest('a mountain beach beyond both surveys stirs sand and carries a backwash seam', () => {
  const s = new Swash(true, true)
  s.flow.bake()
  s.installPool(true)
  const p = { x: 440, z: -194 }
  assert.equal(surveyIndex(p.x, p.z, s.w, s.pages), -1)
  const field = surfContact(s)
  const { data, width, height } = s.atlas.image
  const b = s.roaming
  let sand = 0, seam = 0, damp = 0
  // Include the next arrival over the previous sheet on this beach.
  for (let j = 0; j < 51; j++) {
    s.update(2 + j / 15, 12, p)
    field.advance(p)
    assert.equal(s.local(p.x, p.z), b)
    damp = Math.max(damp, s.sample(p.x, p.z))
    for (let y = 0; y < 60; y++)
      for (let x = 0; x < 60; x++) {
        const k = 4 * ((y + 4 * s.sand.h + 4) * width + sandStart + x)
        sand = Math.max(sand, data[k + 2])
        seam = Math.max(seam, data[k + 3])
      }
  }
  assert(sand > 60 && seam > 60 && damp > 0.5)
  const left = sandStart + 3 * s.sand.w, top = height - s.sand.h - 2 * b.h
  for (let row = 0; row < b.h; row++) {
    const at = 4 * (left + (top + row) * width)
    assert.deepEqual(data.subarray(at, at + 4 * b.w),
      b.sandHistory.bytes.subarray(4 * row * b.w, 4 * (row + 1) * b.w))
  }
  s.update(6, 12, { x: 0, z: 0 })
  assert.equal(s.sample(p.x, p.z), 0)
})

swellTest('footstep wetness fades into the moving sand across both outer survey edges', () => {
  const s = new Swash(true, true)
  s.flow.bake()
  s.installPool(true)
  for (const [x, z, dx, dz] of [[68, 3.99, 1, 0], [16.73, 72, 0, 1]]) {
    s.update(dx ? 4 : 5, 12, { x, z })
    const b = s.roaming
    assert.equal(s.local(x, z), b)
    // Give the maps different histories after retreat. At the boundary
    // the two neighbouring moving cells contribute equally.
    const at = (d) => s.sample(x + dx * d, z + dz * d)
    const width = 0.012 * (dx ? 136 : 102)
    // Seed the full bilinear footprint of each fixed-map probe.
    for (let i = s.pageSize; i < 2 * s.pageSize; i++) s.data[4 * i] = 204
    b.sandHistory.bytes.fill(0)
    for (let i = 0; i < b.model.n; i++) b.sandHistory.bytes[4 * i] = 51
    assert(Math.abs(at(-width) - 0.8) < 1e-6)
    assert(Math.abs(at(-width / 2) - 0.5) < 1e-6)
    assert(Math.abs(at(0.1) - 0.2) < 1e-6)
    for (let i = 0; i < b.model.n; i++) {
      const k = dx ? i % b.w : Math.floor(i / b.w)
      if (k >= b.w / 2) b.sandHistory.bytes[4 * i] = 153
    }
    for (const d of [-0.000001, 0, 0.000001]) assert(Math.abs(at(d) - 0.4) < 1e-5)
  }
})

swellTest('a crossing in the last survey cell lifts once and respects a dry gap or rock', () => {
  const s = new Swash(true, true)
  s.flow.bake()
  s.installPool(true)
  for (const [x, z, east] of [[67.875, 3.375, true], [15.625, 71.875, false]]) {
    const p = { x, z }
    s.update(east ? 3 : 5, 12, p)
    const b = s.roaming
    const i = b.index(x, z)
    const step = east ? 1 : b.w
    const speed = east ? b.model.u : b.model.v
    assert.equal(b.weight[i], 1)
    assert(surveyIndex(x, z, s.w, s.pages) >= 0)
    b.model.depth.fill(0.06)
    b.model.u.fill(0)
    b.model.v.fill(0)
    b.rise.fill(0)
    b.rise[i] = 0.25
    speed[i - 2 * step] = 0.5
    speed[i + 2 * step] = -0.5
    const field = surfContact(s)
    const lifts = []
    function tick() {
      s.last += 0.05
      field.advance(p, (u, v, nx, nz, lift) => {
        if (u === x && v === z) lifts.push(lift)
      })
    }
    b.model.depth[i + step] = 0
    tick()
    tick()
    b.model.depth[i + step] = 0.06
    b.solid[i + step] = 1
    tick()
    assert.equal(lifts.length, 0)
    b.solid[i + step] = 0
    b.weight[i] = 0.5
    tick()
    assert.equal(lifts.length, 0)
    b.weight[i] = 1
    tick()
    assert.equal(lifts.length, 1)
    assert(lifts[0] > 0.009)
    const { data, width } = s.atlas.image
    const col = Math.floor((x - field.shift.x + 7.5) * s.w / 96)
    const row = Math.floor((z - field.shift.z + 7.5) * s.w / 96)
    const at = sandStart + col + width * (4 * s.sand.h + 4 + row)
    assert.equal(data[4 * at + 3], 255)
    p.x += 0.5
    tick()
    assert.equal(lifts.length, 1)
  }
})

test('a stronger crossing can bridge two earlier probes without ejecting the same seam twice', () => {
  const s = flatAtlas()
  const field = surfContact(s)
  const p = { x: 0, z: 0 }
  field.advance(p)
  function meet(x, z, speed) {
    const i = surveyIndex(x, z, s.w, 1)
    s.velocityX[i - 2] = speed
    s.velocityX[i + 2] = -speed
  }
  // These two are 35 cm apart but each is 25 cm from the last probe.
  meet(0.125, 0.125, 0.22)
  meet(-0.125, 0.375, 0.26)
  meet(0.125, 0.375, 0.5)
  meet(1.125, 0.375, 0.5)
  s.last = 0.05
  const hits = []
  for (let e = field.advance(p); e; e = e.next) hits.push([e.x, e.z])
  assert.deepEqual(hits, [[0.125, 0.375], [1.125, 0.375]])
})
