import { pathWidth, sandBounds, sandStart } from '../src/wave-layout.js'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FoamDrift, driftPeriod } from '../src/foam-drift.js'
import { Swash } from '../src/swash.js'
import { BranchFlow } from '../water/flow.js'
import { swellTest } from './swell-fixture.mjs'

// Read the same texel as the water material, including the offset into
// the shared atlas. A stale upload can otherwise pass a CPU-only check.
function motion(shore, basin, i) {
  const { data, width, height } = shore.atlas.image
  const { w, model } = basin
  const x = (i % w) + w + (basin === shore.sand ? sandStart : 0)
  const y = Math.floor(i / w) + (basin === shore.roaming ? 4 * shore.pool.h : 0)
  const pulse = 4 * (y * width + x)
  const flow = pulse + 4 * w
  const u = (256 * data[flow] + data[flow + 1] - 32768) / 12800
  const v = (256 * data[flow + 2] + data[flow + 3] - 32768) / 12800
  const rise = (256 * data[pulse + 1] + data[pulse + 3] - 32768) / 16384
  assert(model.depth[i] > 0.006)
  assert(Math.abs(u - model.u[i]) <= 0.5 / 12800)
  assert(Math.abs(v - model.v[i]) <= 0.5 / 12800)
  assert(Math.abs(rise - basin.rise[i]) <= 0.5 / 16384)
  const roaming = basin === shore.roaming
  for (let phase = 0; phase < 2; phase++) {
    const left = roaming ? sandStart + phase * w : width - pathWidth
    const top = roaming ? height - basin.h : 2 * shore.spring.h + phase * basin.h
    const row = top + Math.floor(i / w)
    const at = 4 * (row * width + left + (i % w))
    const dx = (256 * data[at] + data[at + 1] - 32768) / 16384
    const dz = (256 * data[at + 2] + data[at + 3] - 32768) / 16384
    assert(Math.abs(dx - basin.drift.fields[2 * phase][i]) <= 0.5 / 16384)
    assert(Math.abs(dz - basin.drift.fields[2 * phase + 1][i]) <= 0.5 / 16384)
  }
  return [u, v]
}

// The enhanced water shader reads the entire second spring rectangle,
// including cells outside the branch's sediment trail. A neutral packed
// displacement (128, 0) would make even clear water look half full of silt.
function checkTracers(shore) {
  const { spring, atlas } = shore
  const branch = new BranchFlow(spring)
  const { data, width } = atlas.image
  const { w, h } = spring
  const offset = (i) => 4 * ((h + Math.floor(i / w)) * width + width - w + (i % w))
  shore.writeBasins()
  shore.writeWindow()
  for (let i = 0; i < w * h; i++) {
    const at = offset(i)
    assert.equal(data[at] | data[at + 1], 0, 'beach drift leaked into spring cell ' + i)
  }
  assert(branch.trail.length > 0)
  for (const i of branch.trail) {
    branch.silt[i] = 1
    spring.foam[i] = 0.5
  }
  branch.pack(atlas)
  shore.writeBasins()
  shore.writeWindow()
  for (const i of branch.trail) {
    const at = offset(i)
    assert.equal(data[at], 255)
    assert.equal(data[at + 1], 128)
  }
}

for (const compact of [false, true]) {
  swellTest('spring sediment and beach drift stay separate, compact=' + compact, () => {
    const shore = new Swash(compact, true)
    shore.installPool(compact, false)
    const { width, height, data } = shore.atlas.image
    const ppm = (width - pathWidth - sandStart) / (3 * sandBounds.width)
    assert.equal(ppm, compact ? 8 : 32 / 3)
    // Sample the first texel of each return tile using the shader layout.
    // Both must survive the regular height, flow and sediment writes.
    const first = 4 * width * (height - 3 * sandBounds.span * ppm)
    const outer = 4 * (3 * sandBounds.width * ppm + width * (height - 4 * 7.5 * 8))
    const anchor = { cosX: 1, sinX: 0, cosZ: 0, sinZ: -1 }
    shore.sand.trails.film.deposit(0, 0, 255, anchor, 0)
    shore.roaming.trails.film.deposit(0, 0, 128, anchor, 0)
    const face = 4 * (width - pathWidth + width * (height - shore.sand.h))
    const farFace = face - 4 * width * shore.roaming.h
    for (const basin of [shore.sand, shore.roaming]) {
      basin.roller.endRow = 1
      basin.roller.relief[0] = basin.w
    }
    checkTracers(shore)
    assert.equal(data[face], shore.sand.w)
    assert.equal(data[farFace], shore.roaming.w)
    shore.sand.roller.reset()
    shore.roaming.roller.reset()
    shore.writeBasins()
    shore.writeWindow()
    assert.equal(data[face] | data[farFace], 0)
    assert.deepEqual([...data.slice(first, first + 4)], [252, 128, 128, 4])
    assert.deepEqual([...data.slice(outer, outer + 4)], [190, 128, 128, 66])
  })
}

swellTest('foam follows each beach solve between shore ticks and survives a window shift', () => {
  const shore = new Swash(true, true)
  shore.flow.bake()
  shore.installPool(true)
  const { sand, roaming } = shore
  const outer = { x: 0, z: 64.83 }
  // Both intervals include a restart of just one phase.
  const start = 8.23
  for (const [basin, player, t, x, z] of [
    [sand, { x: -2.68, z: 0.85 }, 2.22, -1.7, -2],
    [roaming, outer, start, 0, 65.83],
  ]) {
    shore.update(t, 12, player)
    const i = basin.index(x, z)
    let previous = motion(shore, basin, i)
    for (let frame = 1; frame <= 2; frame++) {
      shore.update(t + frame / 60, 12, player)
      assert.equal(shore.last, t)
      const current = motion(shore, basin, i)
      assert.notDeepEqual(current, previous)
      previous = current
    }
    assert.notEqual(basin.drift.fields[1][i], basin.drift.fields[3][i])
  }

  // Move the player without advancing time. Retained cells must store
  // exactly the same displacements on both staggered phases.
  const offsets = (i) => roaming.drift.fields.map((field) => field[i])
  const i = roaming.index(0, 65.83)
  const original = offsets(i)
  shore.update(start + 2 / 60, 12, { x: 0.5, z: outer.z - 0.5 })
  const moved = roaming.index(0, 65.83)
  assert.notEqual(moved, i)
  assert.deepEqual(offsets(moved), original)
  motion(shore, roaming, moved)
  shore.reset()
  for (const basin of [sand, roaming])
    for (const field of basin.drift.fields) assert(field.every((value) => value === 0))
})

test('an accelerating and reversing sheet moves only by the distance travelled', () => {
  const n = 9,
    dt = 1 / 120
  const depth = new Float32Array(n).fill(0.01)
  const u = new Float32Array(n),
    v = new Float32Array(n)
  const drift = new FoamDrift(n)
  const pool = { w: 3, dx: 0.09375, model: { n, depth, u, v }, dt }
  // Start at the middle of phase A. A then resets at one period while
  // B remains visible. Check both components across each change of speed.
  const expected = [0, 0]
  for (let frame = 0; frame < 100; frame++) {
    const time = driftPeriod / 2 + frame * dt
    const speed = frame < 26 ? 0.26 : frame < 52 ? 1.18 : -0.47
    u.fill(-0.2 * speed)
    v.fill(speed)
    drift.advance({ ...pool, time })
    if (frame === 45) expected[0] = 0
    if (frame === 90) expected[1] = 0
    for (const phase of [0, 1]) {
      expected[phase] += dt * speed
      assert(Math.abs(drift.fields[2 * phase][4] + 0.2 * expected[phase]) < 1e-6)
      assert(Math.abs(drift.fields[2 * phase + 1][4] - expected[phase]) < 1e-6)
    }
  }
})

test('a lip survives fast translation and releases its cells under a breaking front', () => {
  const n = 9, dt = 1 / 120
  const depth = new Float32Array(n).fill(0.015)
  const u = new Float32Array(n), v = new Float32Array(n)
  const drift = new FoamDrift(n)
  const pool = { w: 3, dx: 0.09375, model: { n, depth, u, v }, dt }
  drift.lip.fill(0.25)
  drift.fields[2].fill(0.018)
  drift.fields[3].fill(-0.026)
  const step = (phase) => drift.advance({ ...pool, time: phase * driftPeriod / 2 })
  step(0)
  for (let phase = 0; phase < 2; phase++) {
    assert.equal(drift.fields[2 * phase][4], Math.fround(0.018))
    assert.equal(drift.fields[2 * phase + 1][4], Math.fround(-0.026))
  }
  v.fill(-0.16)
  step(1)
  assert.equal(drift.fields[1][4], drift.fields[3][4])
  assert(drift.fields[1][4] < -0.026)
  v.fill(1.2)
  pool.front = new Float32Array(n).fill(0.7)
  step(2)
  assert(Math.abs(drift.fields[1][4] - 1.2 * dt) < 1e-6)
  assert(drift.fields[3][4] < 0)
  v.fill(0)
  pool.front.fill(0)
  drift.fields[0].fill(0)
  drift.fields[0][4] = 0.55
  step(3)
  assert(drift.fields[2][4] > 0 && Math.hypot(drift.fields[2][4], drift.fields[3][4]) < pool.dx / 2)
})

test('a wetting front cannot pull an entire old foam patch onto newly wet sand in one step', () => {
  const depth = new Float32Array([0.01, 0, 0.01])
  const u = new Float32Array([1, 0, 1])
  const drift = new FoamDrift(3)
  const dt = 1 / 120
  const pool = { w: 3, dx: 0.09375, model: { n: 3, depth, u, v: new Float32Array(3) }, dt }
  for (let i = 0; i < 36; i++) drift.advance({ ...pool, time: i * dt })
  assert.equal(drift.fields[0][1], 0)
  depth[1] = 0.01
  u[1] = 1
  drift.advance({ ...pool, time: 36 * dt })
  const step = drift.fields[0][1]
  assert(step > dt && step < 1.5 * dt)
})

test('only the sampled coordinates extend across a moving wet edge', () => {
  const w = 5, h = 3, n = w * h
  const drift = new FoamDrift(n)
  const depth = new Float32Array(n)
  const u = new Float32Array(n)
  const v = new Float32Array(n)
  const solid = new Uint8Array(n)
  const pool = { w, h, dx: 0.09375, solid, model: { depth, u, v } }
  // A dry centre between two opposing currents. A rock above it must
  // contribute nothing even if the solver has stored a depth there.
  const centre = 7
  depth[6] = depth[8] = depth[2] = 0.01
  u[6] = 0.75
  u[8] = -0.25
  v[2] = 1
  solid[2] = 1
  const incoming = [0.375, -0.25, 0.625, -0.125]
  for (const [k, field] of drift.fields.entries()) {
    field[6] = incoming[k]
    field[8] = -incoming[k]
    field[2] = 1
  }
  const atlas = { width: 2 * w, data: new Uint8Array(16 * n) }
  const read = (i, horizontal) => {
    const offset = 4 * (Math.floor(i / w) * atlas.width + (i % w))
    const stride = 4 * (horizontal ? w : h * atlas.width)
    const at = (j) => (atlas.data[j] * 256 + atlas.data[j + 1] - 32768) / 16384
    return [at(offset), at(offset + 2), at(offset + stride), at(offset + stride + 2)]
  }
  for (const horizontal of [true, false]) {
    drift.write(atlas, 0, 0, pool, horizontal)
    assert.deepEqual(read(centre, horizontal), incoming.map(x => x / 2))
    assert.deepEqual(read(6, horizontal), incoming)
    assert.deepEqual(read(5, horizontal), incoming)
    assert.deepEqual(read(0, horizontal), [0, 0, 0, 0])
    assert.deepEqual(drift.fields.map(field => field[centre]), [0, 0, 0, 0])
    assert.equal(depth[centre], 0)
  }
  // No padding can persist after the last adjacent wet cell goes dry.
  depth.fill(0)
  drift.write(atlas, 0, 0, pool)
  assert.deepEqual(read(centre, false), [0, 0, 0, 0])
})

swellTest('the shader sees two current samples while spray uses the latest solution', () => {
  const shore = new Swash(true, true)
  shore.flow.bake()
  shore.installPool(true)
  const { data, depth } = shore.currentMap.image
  const n = shore.current.length
  assert.equal(depth, 4)
  assert.equal(data.length, 2 * n)
  const p = { x: -2.68, z: 0.85 }
  shore.update(1.3, 12, p)
  assert.equal(shore.currentBlend(1.3), 1)
  const first = shore.current.slice()
  shore.update(1.35, 12, p)
  assert.deepEqual(data.subarray(n), first)
  assert.deepEqual(data.subarray(0, n), shore.current)
  assert.notDeepEqual(first, shore.current)
  for (let frame = 0; frame < 3; frame++) {
    const t = 1.35 + frame / 60
    shore.update(t, 12, p)
    assert(Math.abs(shore.currentBlend(t) - frame / 3) < 1e-6)
  }
  const recent = shore.current.slice()
  shore.update(1.4, 12, p)
  assert.deepEqual(data.subarray(n), recent)
  shore.update(2, 12, p)
  assert.equal(shore.currentBlend(2), 1)
  shore.update(0, 12, p)
  assert.equal(shore.currentBlend(0), 1)
})

swellTest('only returning shore sectors discard stale currents at the first interpolated tick', () => {
  const shore = new Swash(true, true)
  shore.flow.bake()
  shore.installPool(true)
  shore.setParticles(false)
  // Cross the page boundary offshore of the new divide. At z=5
  // the former inlet is dry and no outer breaker needs to wake.
  const at = (time, x) => shore.update(time, 8.5, { x, z: -14 })
  const before = () => new Set(shore.sectors.ranges)
  const previous = shore.currentFrames.subarray(shore.current.length)
  function cross(time, x) {
    const active = before()
    const old = shore.current.slice()
    at(time, x)
    assert.equal(shore.currentBlend(time), 0)
    let resumed = 0, moving = 0
    for (const block of shore.sectors.ranges) {
      const expected = active.has(block) ? old : shore.current
      for (let id = block.start; id < block.start + block.count; id++) {
        const k = 4 * shore.cells[id].i
        for (let j = k; j < k + 4; j++) {
          assert.equal(previous[j], expected[j])
          if (old[j] !== shore.current[j]) {
            if (active.has(block)) moving++
            else resumed++
          }
        }
      }
    }
    assert(moving > 0 && resumed > 0, JSON.stringify({ time, moving, resumed }))
  }
  at(1, -5)
  at(1.06, -5)
  cross(1.12, 31.9)
  at(6, 32.2)
  cross(6.05, 31.9)
  const live = shore.current.slice()
  // Crossing between survey ticks never breaks a valid sample pair.
  at(6.07, 32.2)
  at(6.10, 31.9)
  assert.deepEqual(previous.subarray(0, shore.pageSize * 4), live.subarray(0, shore.pageSize * 4))
})

test('a charged rock face sheds its film down the reversing current without moving any water or air', () => {
  const n = 49
  const field = (x = 0) => new Float32Array(n).fill(x)
  const model = { n, depth: field(0.03), c: field(), bed: field(), u: field(), v: field() }
  const pool = { model, w: 7, dx: 0.1, solid: field(), weight: field(1) }
  const drift = new FoamDrift(n)
  const { film } = drift
  const i = 24, rock = i + 1
  const tick = () => drift.bank(pool, 1 / 30)
  model.u[i] = 0.4
  tick()
  assert(!film.some(Boolean), 'clear current')
  model.c[i] = 0.45
  tick()
  assert(!film.some(Boolean), 'unobstructed flow')
  pool.solid[rock] = 1
  model.bed[rock] = 0.08
  model.depth[rock] = 0.15
  tick()
  assert(!film.some(Boolean), 'submerged stone')
  model.depth[rock] = 0
  const original = structuredClone(model)
  for (let k = 0; k < 10; k++) tick()
  assert.deepEqual(model, original)
  assert(film[i] > 0.5 && film[i] <= 1)
  assert.equal(film[rock], 0)

  model.c.fill(0)
  model.u.fill(0)
  const held = film[i]
  for (let k = 0; k < 15; k++) tick()
  assert(film[i] > held * 0.5 && film[i] < held)
  model.u[i] = -0.4
  model.v[i] = 0.4
  const before = film[i]
  tick()
  assert(film[i - 1] > film[i + 7] && film[i + 7] > 0, 'peels away faster than it slides')
  const sum = film.reduce((a, b) => a + b)
  assert(Math.abs(sum - before * Math.exp(-0.4 / 30)) < 1e-6)
  assert(!model.c.some(Boolean))
  model.depth[i - 1] = 0
  model.depth[i + 7] = 0.14
  tick()
  assert.equal(film[i - 1], 0, 'no old film on dry sand')
  assert.equal(film[i + 7], 0, 'overtaken by deeper water')
  drift.reset()
  assert(!film.some(Boolean))
})

test('a moving remnant keeps one material origin through handoffs and flow reversal', () => {
  const n = 9, dt = 1 / 120
  const field = value => new Float32Array(n).fill(value)
  const model = { n, u: field(0), v: field(0), depth: field(0.03), c: field(0) }
  const drift = new FoamDrift(n)
  drift.film.fill(0.04)
  let distance = 0
  for (let j = 0; j < 180; j++) {
    const speed = j < 60 ? 1 : -0.45
    model.u.fill(speed)
    drift.advance({ model, w: 3, dx: 0.09375, dt, time: j * dt })
    distance += speed * dt
    for (const field of [drift.fields[0], drift.fields[2]]) {
      assert(Math.abs(field[4] - distance) < 1e-6)
    }
  }
  model.u.fill(0)
  drift.film.fill(0)
  drift.advance({ model, w: 3, dx: 0.09375, dt, time: 2 * driftPeriod })
  assert.equal(drift.fields[0][4], 0)
  assert(drift.fields[2][4] > 0)
})

test('a thinning trail keeps its material coordinates through travel, rest and reversal', () => {
  const w = 9, h = 7, n = w * h, dt = 1 / 120
  const field = value => new Float32Array(n).fill(value)
  const model = { n, u: field(0), v: field(0), depth: field(0.03), c: field(0) }
  const drift = new FoamDrift(n)
  const pool = { model, w, h, dx: 0.09375, solid: new Uint8Array(n), dt }
  const atlas = { width: w, data: new Uint8Array(8 * n) }
  const at = i => (256 * atlas.data[4 * i] + atlas.data[4 * i + 1] - 32768) / 16384
  // Begin with an old web, already displaced from where it formed.
  let distance = 0.16
  drift.fields[0].fill(distance)
  drift.fields[2].fill(distance)
  for (let frame = 0; frame < 480; frame++) {
    pool.time = frame * dt
    model.u.fill(frame < 240 ? 0.48 : frame < 360 ? 0 : -0.3)
    distance += model.u[0] * dt
    drift.lip.fill(0.018 * Math.exp(-0.4 * pool.time))
    drift.drawn.set(drift.lip)
    drift.advance(pool)
    if (frame % 4 !== 3) continue
    drift.write(atlas, 0, 0, pool)
    // Any shader blend of the two samples should resolve the same wall.
    for (const i of [31, 31 + n]) assert(Math.abs(at(i) - distance) < 1 / 16384)
  }
})

test('a wet but empty neighbour does not rewind a stationary return strand', () => {
  const w = 7, n = w * w, dt = 1 / 120
  const field = value => new Float32Array(n).fill(value)
  const model = { n, u: field(0), v: field(0), depth: field(0.022), c: field(0) }
  const drift = new FoamDrift(n)
  drift.fields[2].fill(0.28)
  drift.film[24] = 0.006
  for (let frame = 0; frame < 180; frame++) {
    drift.advance({ model, w, dx: 0.09375, dt, time: frame * dt })
    for (const x of [drift.fields[0], drift.fields[2]]) {
      for (const i of [17, 23, 24, 25, 31]) assert.equal(x[i], Math.fround(0.28))
    }
  }
})

test('a hidden handoff tapers sharp wet shear without exporting a pattern across a dry gap', () => {
  const w = 9, n = w * w, dx = 0.09375
  const field = value => new Float32Array(n).fill(value)
  const model = { n, u: field(0), v: field(0), depth: field(0.03), c: field(0.3) }
  const drift = new FoamDrift(n)
  for (let i = 0; i < n; i++) {
    const col = i % w
    if (col === 6) model.depth[i] = 0
    drift.fields[2][i] = col < 3 ? -0.4 : 0.4
    drift.fields[3][i] = i < 5 * w ? 0 : 0.4
  }
  const original = drift.fields[2].slice()
  drift.advance({ model, w, dx, dt: 1 / 120, time: 0 })
  const [x, z, visible] = drift.fields
  for (let i = 0; i < n; i++) {
    if (!model.depth[i]) {
      assert.equal(x[i], 0)
      continue
    }
    assert.equal(visible[i], original[i])
    if (i % w === 7) assert.equal(x[i], original[i])
    if (i % w && model.depth[i - 1]) assert(Math.abs(x[i] - x[i - 1]) < dx * 0.81)
    if (i >= w) assert(Math.abs(z[i] - z[i - w]) < dx * 0.41)
  }
})

test('draining into a hollow stretches both visible paths without folding or changing the solve', () => {
  const w = 9, h = 7, n = w * h, dx = 0.09375
  const drift = new FoamDrift(n)
  const depth = new Float32Array(n).fill(0.025)
  const pool = { w, h, dx, solid: new Uint8Array(n), model: { depth } }
  for (let i = 0; i < n; i++) {
    const step = i % w + Math.floor(i / w) >= 7 ? dx : -dx
    drift.fields[0][i] = 0.25 + step
    drift.fields[1][i] = step
    drift.fields[2][i] = step
    drift.fields[3][i] = -0.125 + step
  }
  const original = drift.fields.map(field => field.slice())
  const atlas = { width: w, data: new Uint8Array(8 * n) }
  drift.write(atlas, 0, 0, pool)
  assert.deepEqual(drift.fields, original)
  for (let phase = 0; phase < 2; phase++) {
    const at = (i, k) => {
      const j = 4 * (i + phase * n) + 2 * k
      return (256 * atlas.data[j] + atlas.data[j + 1] - 32768) / 16384
    }
    for (let k = 0; k < 2; k++) {
      let shift = 0
      for (let i = 0; i < n; i++) shift += at(i, k) - original[2 * phase + k][i]
      assert(Math.abs(shift) < n / 32768)
      assert(at(n - 1, k) - at(0, k) > dx)
    }
    for (let i = 0; i < n - w; i++) {
      if (i % w === w - 1) continue
      const a = dx + at(i, 0) - at(i + 1, 0), b = at(i, 0) - at(i + w, 0)
      const c = at(i, 1) - at(i + 1, 1), d = dx + at(i, 1) - at(i + w, 1)
      assert(a * d - b * c > 0.2 * dx * dx)
    }
  }
})
