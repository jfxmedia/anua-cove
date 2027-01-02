import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, Matrix4, PerspectiveCamera, Scene, Vector2, Vector3 } from 'three'
import { meetingDrift } from '../src/beach-flow.js'
import { breakingFront } from '../src/breaking-front.js'
import { createPressure } from '../src/particle-pressure.js'
import { TidePool } from '../src/tide-pool.js'
import { viewVolume } from '../src/visibility.js'
import { sandBounds } from '../src/wave-layout.js'

function beach(compact = false, uniforms = {}, basin = 'sand') {
  const scene = new Scene()
  // This flat flume isolates the four-parcel launch. Hold its row stride
  // fixed so the seeded scatter stays identical across island surveys.
  const flume = { ...sandBounds, left: -3.75, width: 6 }
  const pool = new TidePool({ at: () => null }, compact, flume)
  const shore = { [basin]: pool, sectors: { cove: true } }
  const front = breakingFront(scene, shore, uniforms)
  // Drive the enclosed pool renderer with the same controlled flume
  // impulses so its linked volumes still have independent coverage.
  if (basin === 'pool') pool.roller.front = pool.churn
  const mesh = scene.children[0]
  const { model, w } = pool
  const { depth, bed, u, v } = model
  const eye = { x: -1, y: 0.48, z: -0.4 }
  const i = pool.index(eye.x, eye.z)
  pool.time = 1
  pool.base.fill(0)
  pool.solid.fill(0)
  bed.fill(0)
  depth.fill(0.06)
  u.fill(0)
  v.fill(0)
  function face(j, ahead = -0.44) {
    depth[j - w] = 0.08
    depth[j + w] = 0.04
    v[j - w] = 0.42
    v[j + w] = ahead
  }
  function draw(age) {
    pool.waterline.set(depth)
    front.step(1 + age, eye)
    front.cull()
    return (pool.roller.front?.layer?.end ?? 0) / 3
  }
  return { pool, mesh, face, draw, i, w, front, shore }
}

function enclosedFlume(compact = false) {
  return beach(compact, {}, 'pool')
}

test('successive breaking fronts share a fixed water clock across draw rates and particle settings', () => {
  function replay(hz, surge, enabled = true) {
    const { pool, front, draw, i, w } = beach()
    const { model, roller } = pool
    const { liquid } = roller.front
    const { depth, u, v, c } = model
    front.setEnabled(enabled)
    pool.boundary = () => {}
    if (surge) for (let j = 0; j < model.n; j++) {
      const incoming = Math.floor(j / w) < Math.floor(i / w)
      depth[j] = incoming ? .083 : .05
      v[j] = incoming ? .7 : -.35
    }
    pool.previousDepth.set(depth)
    for (let k = 1; k <= hz / 10; k++) {
      pool.advance(1 + k / hz)
      draw(k / hz)
    }
    pool.dispose()
    return { body: [depth, u, v, c], relief: roller.relief, stats: liquid.stats }
  }
  assert.equal(replay(30, false).stats.released, 0)
  const wave = replay(30, true)
  assert(wave.stats.compressed > 0 && wave.stats.returned > 0)
  assert.deepEqual(wave, replay(60, true))
  const disabled = replay(30, true, false)
  assert.equal(disabled.stats.released, 0)
  assert.deepEqual(wave.body, disabled.body)
})

test('the compressed lip spreads in 3D and only redistributes the visible water', () => {
  for (const compact of [false, true]) {
    const { pool, face, i, w } = beach(compact)
    const { roller, model, bounds, dx } = pool
    const { liquid } = roller.front
    face(i)
    roller.feed(pool, i, 1)
    const { layer } = roller.front
    const x = bounds.left + (i % w + .5) * dx, z = bounds.south + (Math.floor(i / w) + .5) * dx
    model.depth.fill(.1)
    pool.previousDepth.set(model.depth)
    model.v.fill(0)
    for (let j = 0; j < 4; j++) {
      layer.xyz.set([x + (j & 1 ? .009 : -.009), .1, z + (j & 2 ? .009 : -.009)], 3 * j)
      layer.velocity.set([.7, .94, 0], 3 * j)
    }
    liquid.release(pool, layer)
    assert.equal(layer.end, 0)
    const before = [model.depth, model.u, model.v, model.c].map(a => a.slice())
    pool.time += 1 / 30
    liquid.advance(pool)
    assert.equal(liquid.count, 4)
    assert(liquid.stats.compressed > 0)
    const v = layer.velocity
    assert(v[0] < v[3] && v[2] < v[8])
    for (const [k, expected] of [.7, .94 - 9.81 / 30, 0].entries())
      assert(Math.abs((v[k] + v[k + 3] + v[k + 6] + v[k + 9]) / 4 - expected) < 1e-6)
    roller.shape(pool)
    let lift = 0, cut = 0
    for (let j = 0; j < roller.relief.length; j += 4) {
      cut += roller.relief[j]
      lift += roller.relief[j + 1]
    }
    assert(lift > 0 && lift === cut)
    const first = roller.relief.slice()
    roller.shape(pool)
    assert.deepEqual(roller.relief, first)
    assert.deepEqual([model.depth, model.u, model.v, model.c], before)
    roller.front.reset()
    roller.shape(pool)
    assert.equal(liquid.count, 0)
    assert(!roller.relief.some(Boolean))
    pool.dispose()
  }
})

test('a diagonal rock or dry seam interrupts crest pressure even before either parcel crosses a cell', () => {
  const { pool, face, i, w } = beach()
  const { roller, model, bounds, dx } = pool
  const { liquid } = roller.front
  const native = liquid.pressure, js = createPressure(native.capacity, false)
  function pair(sx, sz, block, pressure) {
    liquid.pressure = pressure
    roller.front.reset()
    face(i)
    roller.feed(pool, i, 1)
    const { layer } = roller.front
    const x = bounds.left + (i % w + .5 + sx / 2) * dx
    const z = bounds.south + (Math.floor(i / w) + .5 + sz / 2) * dx
    model.depth.fill(.1)
    pool.solid.fill(0)
    if (block === 'rock') pool.solid[i + sx] = 1
    if (block === 'dry') model.depth[i + sz * w] = 0
    pool.previousDepth.set(model.depth)
    layer.count = 2
    for (const j of [0, 1]) {
      const d = j ? .008 : -.008
      layer.xyz.set([x + d * sx, .1, z + d * sz], 3 * j)
      layer.velocity.set([0, 1, 0], 3 * j)
    }
    liquid.release(pool, layer)
    pool.time += 1 / 30
    liquid.advance(pool)
    assert.equal(liquid.count, 2)
    return layer.velocity.slice(0, 6)
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const block of ['rock', 'dry', 'open']) {
    const motion = pair(sx, sz, block, native)
    assert.deepEqual(motion, pair(sx, sz, block, js))
    assert.equal(Math.hypot(motion[0], motion[2]) > 0, block === 'open')
  }
  pool.dispose()
})

test('a rising surface catches a descending crest once, even just before a draw boundary', () => {
  const { pool, face, mesh, draw, i } = beach()
  face(i)
  pool.roller.feed(pool, i, 1)
  const { layer, liquid } = pool.roller.front
  pool.model.depth.fill(.06)
  pool.model.v.fill(-.25)
  pool.previousDepth.set(pool.model.depth)
  layer.count = 1
  layer.xyz[1] = .105
  layer.velocity.set([0, -.65, .9])
  liquid.release(pool, layer)
  pool.model.depth.fill(.09)
  pool.time += 1 / 30
  liquid.advance(pool)
  assert.equal(liquid.count, 0)
  assert.equal(liquid.stats.returned, 1)
  draw(1 / 30 - 1e-10)
  assert.equal(mesh.geometry.instanceCount, 1)
  pool.time += 1 / 30
  liquid.advance(pool)
  draw(2 / 30)
  assert.equal(liquid.stats.returned, 1)
  assert.equal(mesh.geometry.instanceCount, 1)
  draw(.3)
  assert.equal(mesh.geometry.instanceCount, 0)
  pool.dispose()
})

test('fixed and roaming beaches keep airborne parcels out of the draw even without culling', () => {
  for (const basin of ['sand', 'roaming']) {
    for (const compact of [false, true]) {
      const { pool, mesh, face, draw, i, front } = beach(compact, {}, basin)
      for (const j of [i, i + 1, i + 2]) {
        face(j, 0.05)
        pool.roller.feed(pool, j, 1)
      }
      assert(draw(0.02) > 0)
      assert(!mesh.visible)
      front.cull()
      assert.equal(mesh.geometry.instanceCount, 0)
      pool.dispose()
    }
  }
})

test('only an active wet compression launches a skin, independently of old foam', () => {
  for (const mode of ['steady', 'following', 'dry', 'rock', 'weak', 'strike']) {
    const { pool, mesh, face, draw, i, w } = beach()
    const { depth, v, c } = pool.model
    face(i, mode === 'following' ? 0.42 : -0.44)
    c.fill(1)
    pool.roller.air.fill(1)
    if (mode === 'dry') depth[i + w] = 0
    if (mode === 'rock') pool.solid[i + w] = 1
    if (mode === 'weak') v[i - w] = 0.016
    pool.previousDepth.set(depth)
    if (mode !== 'steady') pool.previousDepth[i] -= 0.009
    const before = depth.slice()
    pool.whitewater(1 / 30)
    draw(0.026)
    assert.equal(!!pool.roller.front.layer?.count, mode === 'strike', mode)
    assert.equal(mesh.visible, false, mode)
    assert.deepEqual(depth, before)
    pool.dispose()
  }
})

test('a level collision lifts air from the transferred water, with no preferred side or second lip', () => {
  for (const compact of [false, true]) {
    for (const mode of ['balanced', 'unequal', 'blocked', 'spent', 'travelling']) {
      const { pool, mesh, face, draw, i, w } = beach(compact)
      const { depth, bed, v } = pool.model
      depth.fill(0.05)
      v[i - w] = mode === 'unequal' ? 0.66 : 0.55
      v[i + w] = -0.55
      if (mode === 'travelling') face(i)
      if (mode === 'blocked') pool.solid[i - w] = 1
      if (mode === 'spent') bed[i] = 0.08
      pool.previousDepth.set(depth)
      pool.previousDepth[i] -= 0.007
      const count = pool.whitewater(1 / 30)
      const { roller } = pool
      const before = roller.front.layer?.count ?? 0
      const level = depth[i]
      pool.compress(1 / 30, count)
      draw(0.026)
      const layer = roller.front.layer
      if (mode === 'blocked' || mode === 'spent') {
        assert.equal(depth[i], level)
        assert.equal(roller.air[i], 0)
        assert(!mesh.visible)
      } else if (mode === 'travelling') {
        assert.equal(before, 4)
        assert.equal(layer.count, before)
      } else {
        assert.equal(before, 0)
        assert(depth[i] > level && roller.air[i] > 0 && !mesh.visible)
        assert.equal(layer.count, 4)
        const drift = (v[i - w] + v[i + w]) / 2
        assert(Math.abs(roller.v[i] - drift) < 1e-6)
        let x = 0,
          z = 0
        for (let j = 0; j < 12; j += 3) {
          x += layer.velocity[j]
          z += layer.velocity[j + 2]
          assert(layer.velocity[j + 1] ** 2 <= 2 * 9.81 * (depth[i] - level) + 1e-6)
        }
        assert(Math.abs(x) < 1e-6 && Math.abs(z / 4 - drift) < 1e-6)
        assert.equal(pool.whitewater(1 / 30), 0)
      }
      pool.dispose()
    }
  }
})

test('the two grid resolutions join adjacent crests and leave gaps between independent breaks', () => {
  for (const compact of [false, true]) {
    const { pool, mesh, face, draw, i } = enclosedFlume(compact)
    for (const j of [i, i + 1, i + 3]) face(j)
    for (const j of [i, i + 1, i + 3]) pool.roller.feed(pool, j, 1)
    // Two triangles inside each cell plus two sharing the first wet edge.
    assert.equal(draw(0.018), 8)
    const { faces, end } = pool.roller.front.layer
    const { foam } = mesh.geometry.attributes
    assert.equal(mesh.geometry.instanceCount, 12)
    // The shared edge has more support than the free corner.
    assert(foam.getX(1) > foam.getX(0))
    for (let j = 0; j < end; j += 3) {
      const a = faces.subarray(j, j + 3)
      assert(Math.max(...a) < 8 || Math.min(...a) >= 8)
      for (const k of a) assert(foam.getX(k) > 0 && foam.getX(k) <= 1)
    }
    pool.reset()
    assert.equal(draw(0.03), 0)
    pool.dispose()
  }
})

test('turning the paused camera compacts every field together and restores hidden crests', () => {
  const { pool, mesh, face, draw, i, front } = enclosedFlume()
  for (const j of [i - 12, i, i + 12]) {
    face(j)
    pool.roller.feed(pool, j, 1)
  }
  draw(0.018)
  const g = mesh.geometry
  const fields = Object.values(g.attributes).filter((a) => a.isInstancedBufferAttribute)
  const original = fields.map((a) => a.array.slice(0, 48))
  assert.equal(g.instanceCount, 12)
  const x = g.attributes.parcel.getX(4)
  const view = new Box3(new Vector3(x - 0.1, -1, -2), new Vector3(x + 0.1, 1, 2))
  front.cull(view)
  assert.equal(g.instanceCount, 4)
  fields.forEach((a, k) => assert.deepEqual(a.array.slice(0, 16), original[k].slice(16, 32)))
  view.translate(new Vector3(0, 10, 0))
  front.cull(view)
  assert(!mesh.visible)
  front.cull()
  assert.equal(g.instanceCount, 12)
  fields.forEach((a, k) => assert.deepEqual(a.array.slice(0, 48), original[k]))
  front.reset()
  front.cull()
  assert(!mesh.visible)
  pool.dispose()
})

test('both halves of the rolling crest follow surviving neighbours in three dimensions', () => {
  const { pool, mesh, face, draw, i } = enclosedFlume()
  for (const j of [i, i + 1, i + 3]) face(j)
  for (const j of [i, i + 1, i + 3]) pool.roller.feed(pool, j, 1)
  const { leftArm, rightArm, parcel } = mesh.geometry.attributes
  for (const time of [0.018, 0.03]) {
    draw(time)
    // +Z travel means the left side reaches towards increasing X.
    assert(leftArm.getW(1) > 0 && rightArm.getW(4) > 0)
    assert.equal(leftArm.getW(5), 0)
    assert.equal(rightArm.getW(8), 0)
    for (const get of ['getX', 'getY', 'getZ']) {
      const delta = parcel[get](1) - parcel[get](4)
      assert(Math.abs(leftArm[get](1) - delta) < 1e-6)
      assert(Math.abs(rightArm[get](4) - delta) < 1e-6)
    }
    assert(Math.abs(leftArm.getY(1)) > 0.0001)
  }
  pool.model.depth.fill(0.12)
  draw(0.14)
  for (let k = 0; k < mesh.geometry.instanceCount; k++) {
    assert.equal(leftArm.getW(k), 0)
    assert.equal(rightArm.getW(k), 0)
  }
  pool.dispose()
})

test('a wet surface cap moves and drains between breaks without a new launch', () => {
  const { pool, mesh, draw } = beach()
  const { trails, bounds, dx, model } = pool
  const x = -1, z = -0.4
  const cell = { x, z, poolIndex: pool.index(x, z) }
  model.u.fill(-0.22)
  model.c.fill(0.09)
  pool.weight.fill(1)
  assert(trails.pickup(pool, cell, { x: x + dx, z }, dx, 0.04, 0.5) > 0)
  const p = trails.live[0]
  const { parcel, foam } = mesh.geometry.attributes
  let height = Infinity
  for (let tick = 1; tick <= 6; tick++) {
    trails.advance(pool, 1 / 30)
    trails.paint(pool.bytes)
    assert.equal(draw(tick / 30), 0)
    assert.equal(mesh.geometry.instanceCount, 1)
    assert(Math.abs(parcel.getX(0) - bounds.left - (p.x + 0.5) * dx) < 1e-6)
    assert(parcel.getY(0) > 0.06 && parcel.getY(0) < 0.063)
    assert(foam.getW(0) > 0 && foam.getW(0) < height)
    height = foam.getW(0)
  }
  p.liquid = 0.01
  trails.advance(pool, 1 / 30)
  draw(0.24)
  assert.equal(mesh.geometry.instanceCount, 0)
  assert.equal(p.cap, 0)
  pool.dispose()
})

test('an advancing film lifts resolved caps without moving the solved surface', () => {
  const { pool, mesh, draw } = beach()
  pool.weight.fill(1)
  pool.model.depth.fill(0.02)
  pool.model.c.fill(0.25)
  pool.trails.live.push({
    x: 12, z: 12, cap: 0.006, strength: 1, intact: 1, liquid: 1, sx: 0, sz: 0, seed: 0.5,
  })
  for (const rise of [0.11, 0, -0.11]) {
    pool.rise.fill(rise)
    draw(0.2 - rise)
    assert.equal(mesh.geometry.instanceCount, 1)
    const y = mesh.geometry.attributes.parcel.getY(0)
    assert(Math.abs(y - (rise > 0 ? 0.038 : 0.02)) < 1e-6)
    assert(pool.model.depth.every(d => Math.abs(d - 0.02) < 1e-6))
  }
  pool.drift.lip.fill(0.8)
  pool.roller.shape(pool)
  draw(0.4)
  assert(Math.abs(mesh.geometry.attributes.parcel.getY(0) - 0.048) < 1e-6)
  assert(pool.model.depth.every(d => Math.abs(d - 0.02) < 1e-6))
  pool.dispose()
})

test('caps and sand shadows share retained surface coverage without adding air to the solver', () => {
  const { pool, mesh, draw } = beach()
  pool.weight.fill(1)
  pool.model.depth.fill(0.02)
  pool.model.c.fill(0)
  pool.drift.film.fill(0.08)
  const i = 12 + pool.w * 12
  pool.resolve()
  const packed = pool.bytes[4 * (12 + 3 * pool.w * 12) + 2] / 255
  assert(packed > 0.3 && packed < 0.34)
  assert(Math.abs(pool.surfaceAir(i) - packed) <= 0.5 / 255)
  pool.rise.fill(0.11)
  pool.trails.live.push({
    x: 12, z: 12, cap: 0.006, strength: 1, intact: 1, liquid: 1, sx: 0, sz: 0, seed: 0.5,
  })
  draw(0.1)
  assert.equal(mesh.geometry.instanceCount, 1)
  assert(Math.abs(mesh.geometry.attributes.parcel.getY(0) - 0.038) < 1e-6)
  assert(pool.model.c.every(c => c === 0))
  pool.model.c[i] = 0.7
  assert.equal(pool.surfaceAir(i), pool.model.c[i])
  pool.dispose()
})

test('a paused camera resolves distant caps by projected size, separately from the player', () => {
  const lens = new Matrix4()
  const size = new Vector2(768, 432)
  const { pool, mesh, front, draw, shore } = beach(false, {
    eyeToWorld: { value: lens },
    size: { value: size },
  })
  const { w, dx, bounds } = pool
  pool.weight.fill(1)
  pool.model.depth.fill(0.02)
  pool.model.c.fill(0.25)
  pool.rise.fill(0.11)
  // Both markers are over three metres from the player. Only the wider
  // cap projects onto a pixel at the initial zoom and resolution.
  for (const cap of [0.0034, 0.01]) {
    pool.trails.live.push({
      x: w / 2, z: 7, cap, strength: 1, intact: 1, liquid: 1, sx: 0, sz: 0, seed: 0.5,
    })
  }
  const camera = new PerspectiveCamera(64, size.x / size.y, 0.035, 425)
  camera.position.set(bounds.left + (w / 2 + 0.5) * dx, 0.06, bounds.south + 7.5 * dx + 4)
  function aim(zoom) {
    camera.zoom = zoom
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    lens.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
    front.cull(viewVolume(camera))
    return mesh.geometry.instanceCount
  }
  draw(0.02)
  assert.equal(aim(1), 1)
  assert(Math.abs(mesh.geometry.attributes.parcel.getW(0) - 0.01) < 1e-6)
  assert.equal(aim(2), 2)
  size.multiplyScalar(0.5)
  assert.equal(aim(2), 1)
  camera.rotation.y = Math.PI
  assert.equal(aim(2), 0)
  camera.rotation.y = 0
  assert.equal(aim(2), 1)
  const { parcel } = mesh.geometry.attributes
  // Pull the lens back without taking another step. At the midpoint
  // of the squared-distance fade, half the optical lift remains.
  for (const [distance, lift] of [[4, 0.018], [Math.sqrt(62.5), 0.009], [11, 0], [4, 0.018]]) {
    camera.position.z = bounds.south + 7.5 * dx + distance
    assert.equal(aim(10), 2)
    assert(Math.abs(parcel.getY(0) - 0.02 - lift) < 1e-6)
  }
  shore.sectors.cove = false
  draw(0.04)
  assert.equal(aim(2), 0)
  assert.equal(pool.trails.live.length, 2)
  pool.dispose()
})

test('a cap follows a cut and a raised toe through their shared midpoint', () => {
  const { pool, mesh, draw, i, w } = beach()
  const { trails, dx, roller } = pool
  pool.model.c.fill(0.09)
  pool.model.u.fill(-0.22)
  pool.weight.fill(1)
  assert(trails.pickup(pool, { x: -1, z: -0.4, poolIndex: i }, { x: -1 + dx, z: -0.4 }, dx, 0.04, 0.5))
  const p = trails.live[0]
  trails.advance(pool, 1 / 30)
  roller.endRow = pool.h
  roller.relief[4 * i] = roller.relief[4 * (i + 1) + 1] = 40
  p.z = Math.floor(i / w)
  for (const fraction of [0, 0.5, 1]) {
    p.x = i % w + fraction
    draw(0.02)
    assert.equal(mesh.geometry.instanceCount, 1)
    const y = mesh.geometry.attributes.parcel.getY(0)
    assert(Math.abs(y - (0.056 + 0.008 * fraction)) < 1e-6)
  }
  pool.dispose()
})

test('backwash adds lift, the sheet falls under gravity and rising water swallows it', () => {
  function trace(ahead) {
    const { pool, face, draw, mesh, i } = enclosedFlume()
    face(i, ahead)
    pool.roller.feed(pool, i, 1)
    const y = [0.02, 0.04, 0.06].map((t) => {
      assert(draw(t) > 0)
      assert.equal(mesh.geometry.instanceCount, 4)
      const { parcel } = mesh.geometry.attributes
      return [0, 1, 2, 3].map((k) => parcel.getY(k))
    })
    for (let k = 0; k < 4; k++) {
      assert(Math.abs((y[2][k] - 2 * y[1][k] + y[0][k]) / 0.02 ** 2 + 9.81) < 0.0001)
    }
    pool.model.depth.fill(0.21)
    assert.equal(draw(0.07), 0)
    pool.model.depth.fill(0.03)
    assert.equal(draw(0.08), 0)
    pool.dispose()
    return y[2]
  }
  // Turbulence shares energy differently across the four quadrants.
  const stalled = trace(0)
  const lifting = trace(-0.44).map((height, k) => height - stalled[k])
  assert(lifting.every((rise) => rise > 0))
  assert(lifting.reduce((sum, rise) => sum + rise, 0) / lifting.length > 0.005)
})

test('a returning sheet turns the toe upward within the available kinetic energy', () => {
  const { pool, face, i } = beach()
  face(i)
  const { roller } = pool
  roller.feed(pool, i, 1)
  const { front } = roller
  const turned = front.layer.velocity.slice(0, 12)
  const drift = meetingDrift(0.42, -0.44, 0.08, 0.04)
  // Repeat with the same head, noise and counterflow but no deflection.
  front.reset()
  front.launch(i, 0, 1, 0.04, 0.42, -0.44, roller.v[i], 0, 1)
  const { velocity, xyz } = front.layer
  let toe = 0, top = 0
  for (let k = 0; k < 12; k += 3) {
    const before = velocity[k + 2] - drift
    const after = turned[k + 2] - drift
    assert(Math.abs(turned[k] - velocity[k]) < 1e-6)
    assert(after >= 0 && after < before)
    assert(turned[k + 1] > velocity[k + 1])
    assert(after ** 2 + turned[k + 1] ** 2 <= before ** 2 + velocity[k + 1] ** 2)
    if (xyz[k + 1] < 0.06) toe += 1 - after / before
    else top += 1 - after / before
  }
  assert(toe > top)
  pool.dispose()
})

test('scattered parcels keep their centre and lose coverage as the sheet expands before tearing', () => {
  const { pool, face, draw, mesh, i } = enclosedFlume()
  face(i)
  pool.roller.feed(pool, i, 1)
  const { xyz, velocity } = pool.roller.front.layer
  const { dx, w, bounds } = pool
  const cx = bounds.left + (i % w + 0.5) * dx
  const cz = bounds.south + (Math.floor(i / w) + 0.5) * dx
  let x = 0,
    z = 0,
    scatter = 0
  for (let j = 0; j < 12; j += 3) {
    x += xyz[j] - cx
    z += xyz[j + 2] - cz
    scatter += Math.abs(Math.abs(xyz[j] - cx) - dx / 4)
    // Isolate expansion from rotation, height and launch speed.
    xyz[j + 1] = 0.09
    velocity[j] = velocity[j + 1] = velocity[j + 2] = 0
  }
  assert(Math.abs(x) + Math.abs(z) < 1e-6 && scatter > 0.001)
  assert.equal(draw(0.01), 2)
  const { foam } = mesh.geometry.attributes
  const before = foam.getX(1)
  for (let j = 0; j < 4; j++) {
    xyz[3 * j] = cx + (j & 1 ? 0.35 : -0.35) * dx
    xyz[3 * j + 2] = cz + (j & 2 ? 0.35 : -0.35) * dx
  }
  assert.equal(draw(0.02), 2)
  assert(foam.getX(1) > 0 && foam.getX(1) < before)
  pool.dispose()
})

test('stretched links tear irreversibly and retire the detached parcel', () => {
  const { pool, mesh, face, draw, i } = enclosedFlume()
  face(i)
  pool.roller.feed(pool, i, 1)
  assert.equal(draw(0.02), 2)
  const layer = pool.roller.front.layer
  layer.velocity[0] = 2.1
  assert.equal(draw(0.06), 1)
  assert.equal(layer.air[0], 0)
  assert.equal(mesh.geometry.instanceCount, 3)
  layer.velocity[0] = 0
  assert.equal(draw(0.061), 1)
  assert.equal(layer.air[0], 0)
  assert.equal(draw(0.4), 0)
  assert.equal(mesh.geometry.instanceCount, 0)
  assert(!mesh.visible)
  pool.dispose()
})

test('opposing water increases turnover and lateral scatter within one connected front', () => {
  function impact(ahead) {
    const { pool, mesh, face, draw, i } = enclosedFlume()
    face(i, ahead)
    pool.roller.feed(pool, i, 1)
    const layer = pool.roller.front.layer
    draw(0.02)
    const { roll } = mesh.geometry.attributes
    const first = roll.getZ(0)
    const seed = roll.getW(0)
    draw(0.04)
    assert.equal(roll.getW(0), seed)
    assert(Math.abs(roll.getZ(0) - first * 2) < 1e-6)
    const sideways = [0, 1, 2, 3].map((j) => layer.velocity[3 * j])
    pool.dispose()
    return { first, spread: Math.max(...sideways) - Math.min(...sideways) }
  }
  const still = impact(0)
  const opposed = impact(-0.44)
  assert(opposed.first > still.first)
  assert(opposed.spread > still.spread)
})

test('entrained air turns back with the receding current, surfaces and drains away', () => {
  for (const current of [-0.34, 2]) {
    const { pool, mesh, face, draw, i } = beach()
    face(i)
    pool.roller.feed(pool, i, 1)
    draw(0.04)
    pool.model.depth.fill(0.12)
    pool.model.v.fill(current)
    // The airborne links are gone. Only a landing with relative motion
    // can leave any trapped air behind it.
    assert.equal(draw(0.14), 0)
    const { parcel, foam, roll } = mesh.geometry.attributes
    if (current < 0) {
      assert.equal(mesh.geometry.instanceCount, 4)
      const z = parcel.getZ(0),
        air = foam.getX(0)
      draw(0.2)
      assert(Math.abs(parcel.getZ(0) - z - 0.06 * current) < 1e-6)
      assert(parcel.getY(0) > 0.12 && roll.getZ(0) < 0)
      assert(foam.getX(0) < air)
      draw(0.39)
    }
    assert(!mesh.visible)
    pool.dispose()
  }
})

test('caught air dips, fans along the crest and resurfaces independently of render steps', () => {
  function land(ahead, steps) {
    const { pool, mesh, face, draw, i } = beach()
    face(i, ahead)
    pool.roller.feed(pool, i, 1)
    // Use the same landing velocities to isolate the stored counterflow.
    const { velocity } = pool.roller.front.layer
    for (let k = 0; k < 4; k++) velocity.set([k & 1 ? 0.3 : -0.3, 0.71, 0.9], 3 * k)
    pool.model.depth.fill(0.12)
    pool.model.v.fill(-0.25)
    draw(0.14)
    assert.equal(mesh.geometry.instanceCount, 4)
    const { parcel } = mesh.geometry.attributes
    const x = parcel.getX(0)
    for (const t of steps) draw(0.14 + t)
    const offset = parcel.getX(0) - x
    const level = parcel.getY(0)
    draw(0.22)
    assert(parcel.getY(0) > 0.12)
    pool.dispose()
    return { offset, level }
  }
  const opposed = land(-0.44, [0.03])
  assert(opposed.level < 0.12 && Math.abs(opposed.offset) > 0.004)
  assert.deepEqual(land(-0.44, [0.01, 0.02, 0.03]), opposed)
  const following = land(0, [0.03])
  assert(following.level > 0.12 && following.offset === 0)
})

test('foam volumes share a single indexed shell with no satellite quads', () => {
  const { pool, mesh, front, face, draw, i } = enclosedFlume()
  face(i)
  pool.roller.feed(pool, i, 1)
  draw(0.04)
  const { geometry } = mesh
  assert(geometry.isInstancedBufferGeometry)
  assert.equal(geometry.instanceCount, 4)
  const { position, parcel } = geometry.attributes
  assert(parcel.isInstancedBufferAttribute)
  assert.equal(position.count, 12)
  assert.equal(geometry.index.count, 20 * 3)
  for (const index of geometry.index.array) assert(index < position.count)
  pool.model.depth.fill(0.12)
  draw(0.14)
  assert(mesh.visible)
  front.reset()
  draw(0.16)
  assert(!mesh.visible)
  assert.equal(geometry.instanceCount, 0)
  pool.dispose()
})

test('resetting a beach grid clears its trapped air even at the same simulation time', () => {
  const { pool, mesh, face, draw, i } = beach()
  face(i)
  pool.roller.feed(pool, i, 1)
  draw(0.04)
  pool.model.depth.fill(0.12)
  draw(0.14)
  assert(mesh.visible)
  pool.roller.reset()
  draw(0.14)
  assert(!mesh.visible)
  pool.dispose()
})

test('disabling water particles detaches crest launches and clears only the foam trail rows', () => {
  for (const basin of ['sand', 'roaming']) {
    const { pool, front, face, i } = beach(false, {}, basin)
    const { model, roller, trails, bytes } = pool
    const layer = roller.front
    face(i)
    roller.feed(pool, i, 1)
    assert(layer.layer?.count > 0)
    const start = 4 * 3 * pool.w * pool.h
    bytes.fill(42, 0, start)
    bytes.fill(255, start)
    trails.live.push({ x: 1, z: 1 })
    const water = model.depth.slice()
    pool.setParticles(false)
    front.setEnabled(false)
    assert.equal(trails.live.length, 0)
    assert.equal(trails.paintedRows, pool.h)
    assert(bytes.subarray(start).every(n => n === 0))
    assert(bytes.subarray(0, start).every(n => n === 42))
    assert.equal(trails.pickup(pool), 0)
    assert.deepEqual(water, model.depth)
    assert.equal(roller.front, null)
    assert.equal(layer.layer, null)
    pool.reset()
    assert.equal(trails.enabled, false)
    assert.equal(roller.front, null)
    pool.setParticles(true)
    front.setEnabled(true)
    assert.equal(roller.front, layer)
    assert.equal(layer.layer, null)
    assert(trails.enabled)
    pool.dispose()
  }
})
