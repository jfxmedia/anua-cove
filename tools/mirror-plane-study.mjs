// Developer-only flat-water visibility and mirror-plane study.
// Run: node tools/mirror-plane-study.mjs [--ceiling]
// No renderer, shader, assets or production settings are changed.
// Scope: static rest surfaces, terrain survey and actual local rock GLBs.
// The 5x5 selector uses collision height fields, never the dense raycast
// reference. Dense probes count same-object depth hits and out-of-view
// projections, not actual shading or hidden visibility in GPU textures.
// Coverage counts are raw geometric depth-proxy hits before confidence weighting.
// During the modeled fade, some correct rays carry zero or partial mirror weight.
// Dynamic output lists those and separately reports confidence-weighted hits.
// No waves, foliage, texture filtering, temporal reuse, browser/device
// performance or controller path collisions are represented.
// Reference: https://jcgt.org/published/0003/04/04/
// Planar off-screen coverage limit and capture cost:
// https://dev.epicgames.com/documentation/unreal-engine/planar-reflections-in-unreal-engine
// The proposed confidence fade is simulated, not part of the renderer.
import assert from 'node:assert/strict'
import * as T from 'three'
import { indexObstacles, nearby } from '../src/collisions.js'
import { rockShape } from '../src/rock-shape.js'
import { readFile } from 'node:fs/promises'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { creekStones } from '../src/creek-banks.js'
import { land, placements } from '../src/coast.js'
import { creekAt } from '../src/jungle-creek.js'
import { head, channelWeight, ease } from '../src/spring-layout.js'
import { mirrorHeight, reflectedLens } from '../src/reflection.js'
import { waterTile } from '../src/water.js'
const W = 356,
  H = 645,
  aspect = 809 / 1465
const plane = (x, z) => {
  const spring = channelWeight(x, z) * head(z),
    c = z > 16.4 && creekAt(x, z)
  return c && c.bank < 0 ? spring + (c.level - spring) * ease(16.4, 17.5, z) : spring
}
const water = (x, z) => (waterTile(x, z) ? plane(x, z) : -100)
const fresnel = (cos) => {
  const ct = Math.sqrt(1 - (1 - cos * cos) / 1.333 ** 2)
  return (
    0.5 *
    (((cos - 1.333 * ct) / (cos + 1.333 * ct)) ** 2 + ((1.333 * cos - ct) / (1.333 * cos + ct)) ** 2)
  )
}
const Q = new T.Vector3(),
  dv = new T.Vector3(),
  P = new T.Vector3()
const cameraAt = (x, z, target, angles) => {
  const c = new T.PerspectiveCamera(65, aspect, 0.035, 500)
  c.position.set(x, land(x, z) + 1.62, z)
  if (target) c.lookAt(...target)
  else c.rotation.set(angles[1], angles[0], 0, 'YXZ')
  c.updateMatrixWorld()
  return c
}
const rows = []
for (const [label, start, target] of [
  ['Spring', [4.05, 15.6], [6.88, 14.72]],
  ['Pool', [7.5, 20], [11.4, 22]],
  ['Source', [16.2, 23], [12.5, 22]],
]) {
  for (const u of [0, 0.33, 0.66, 1]) {
    const x = start[0] + u * (target[0] - start[0]),
      z = start[1] + u * (target[1] - start[1])
    const h = plane(target[0], target[1])
    const c = cameraAt(x, z, [target[0] + 0.25, h, target[1] + 0.4])
    rows.push([label + ' approach ' + u, c])
  }
  for (const yaw of [-0.55, -0.275, 0, 0.275, 0.55]) {
    const c = cameraAt(start[0], start[1], [target[0], plane(...target), target[1]])
    c.quaternion.premultiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), yaw))
    c.updateMatrixWorld()
    rows.push([label + ' yaw ' + yaw, c])
  }
}

const meshes = {}
for (const id of ['tor', 'reef', 'granite', 'shard', 'pebble'])
  for (const suffix of ['', '-lo']) {
    const bytes = await readFile(new URL('../public/assets/' + id + suffix + '.glb', import.meta.url))
    const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
    const g = scene.children[0].geometry
    g.computeBoundingBox()
    const center = g.boundingBox.getCenter(new T.Vector3()),
      box = g.boundingBox.getSize(new T.Vector3())
    const scale = 1 / Math.max(box.x, box.z)
    g.translate(-center.x, -g.boundingBox.min.y, -center.z).scale(scale, scale, scale)
    g.computeBoundingBox()
    meshes[id + suffix] = g
  }
const rocks = [],
  obstacles = [],
  mat = new T.MeshBasicMaterial({ side: T.DoubleSide })
function meshAt(name, x, y, z, sx, sy, sz, a) {
  if (!meshes[name] || sx < 0.3) return
  const m = new T.Mesh(meshes[name], mat)
  m.position.set(x, y, z)
  m.rotation.y = a
  m.scale.set(sx, sy, sz)
  m.updateMatrixWorld()
  m.name = name
  rocks.push(m)
}
for (const [id, x, z, size, a, burial, ys = 1] of placements().rocks)
  if (x > 2 && x < 20 && z > 10 && z < 27) {
    const near = Math.abs(x) < 13 && z < 19,
      name = id + (near && size > 1.38 ? '' : '-lo'),
      y = land(x, z) - burial * size
    meshAt(name, x, y, z, size, size * ys, size, a)
    if (size > 0.61 && meshes[name]) {
      const shape = rockShape(meshes[name], x, y, z, size, a, ys)
      const b = shape.bounds.getSize(new T.Vector3())
      obstacles.push({ x, z, rx: b.x * 0.5, rz: b.z * 0.5, shape, top: shape.bounds.max.y })
    }
  }
creekStones({
  meshes,
  colliders: obstacles,
  batch: (name, material, x, y, z, sx, sy, sz, a) => meshAt(name, x, y, z, sx, sy, sz, a),
  material: () => mat,
  add: (g) => {
    const m = new T.Mesh(g, mat)
    m.name = 'tufa'
    m.updateMatrixWorld()
    rocks.push(m)
    return m
  },
})
indexObstacles(obstacles)
const rc = new T.Raycaster()
function rockHit(p, ray, t = 30, clip = false) {
  rc.set(p, ray)
  rc.near = 0.025
  rc.far = t
  const hits = rc.intersectObjects(rocks, false)
  return hits.find(
    (hit) =>
      !clip ||
      hit.point.y >= (hit.object.name === 'tufa' ? plane(hit.point.x, hit.point.z) - 0.018 : -0.045),
  )
}
console.log('actual scene rock placements with GLB geometry:', rocks.length)
const rLens = reflectedLens()
function reflectedCam(c, h) {
  const r = new T.PerspectiveCamera()
  rLens(c, r, h)
  return r
}
function project(c, q) {
  const v = q.clone().applyMatrix4(c.matrixWorldInverse)
  const depth = -v.z
  v.applyMatrix4(c.projectionMatrix)
  return { u: (v.x + 1) / 2, v: (v.y + 1) / 2, d: depth }
}
function err(a, b) {
  return Math.hypot((a.u - b.u) * W, (a.v - b.v) * H)
}
// Build a coarse upper envelope once. This is an approximate broad phase:
// a narrow ridge between corners could still escape the margin. Test each
// sparse result against the uncached selector; never change reference rays.
// Runtime work would need an offline bake or to reuse an existing survey.
function ceilingStudy() {
  const start = performance.now(),
    cols = 96,
    rows = 96,
    scale = 4,
    pitch = cols + 1
  const heights = new Float32Array(pitch * (rows + 1))
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const x = i / scale,
        z = 8 + j / scale
      heights[i + j * pitch] = Math.max(land(x, z), water(x, z))
    }
  const ceiling = new Float32Array(cols * rows)
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const k = i + j * pitch
      ceiling[i + j * cols] =
        Math.max(heights[k], heights[k + 1], heights[k + pitch], heights[k + pitch + 1]) + 0.16
    }
  console.log(
    'Ceiling CPU setup',
    JSON.stringify({ bytes: ceiling.byteLength, ms: +(performance.now() - start).toFixed(2) }),
  )
  return (p) => {
    const i = Math.floor(p.x * scale),
      j = Math.floor((p.z - 8) * scale)
    if (i < 0 || i >= cols || j < 0 || j >= rows || p.y <= ceiling[i + j * cols]) return false
    // Do not skip over actual obstacles, even when higher than the terrain.
    for (const o of nearby(obstacles, p.x, p.z))
      if (o.top > p.y - 0.03 && o.shape.height(p.x, p.z) >= p.y) return false
    return true
  }
}
const fast = process.argv.includes('--ceiling') ? ceilingStudy() : null
let compared = 0,
  skipped = 0,
  probed = 0
function trace(c, dir, sparse = false, useCache = false) {
  if (dir.y >= -0.005) return null
  for (let t = 0.04; t < (sparse ? 28 : 45); t += sparse ? 0.18 + t * 0.032 : 0.1 + t * 0.018) {
    P.copy(c.position).addScaledVector(dir, t)
    if (useCache) {
      probed++
      if (fast(P)) {
        skipped++
        continue
      }
    }
    let terrain = land(P.x, P.z)
    const h = water(P.x, P.z)
    if (sparse)
      for (const o of nearby(obstacles, P.x, P.z)) {
        if (o.top > P.y - 0.03) terrain = Math.max(terrain, o.shape.height(P.x, P.z))
      }
    if (P.y > Math.max(h, terrain)) continue
    if (h <= terrain + 0.012) return null
    // Solve the local water-plane crossing one last time.
    const s = (h - c.position.y) / dir.y
    const p = c.position.clone().addScaledVector(dir, s)
    if (water(p.x, p.z) <= land(p.x, p.z) + 0.01) return null
    const ray = dir.clone()
    ray.y *= -1
    return { p, ray, h, weight: fresnel(-dir.y) }
  }
  return null
}
function terrainHit(p, ray) {
  for (let t = 0.05; t <= 30; t += 0.08 + t * 0.02) {
    Q.copy(p).addScaledVector(ray, t)
    let h = land(Q.x, Q.z)
    if (h > Q.y && h > plane(Q.x, Q.z) + 0.018) return t
  }
  return null
}
const q = (v, p) => (v.length ? v.toSorted((a, b) => a - b)[Math.floor((v.length - 1) * p)] : 0)
const fmt = (v) => +v.toFixed(2)

const sumWeight = (ss) => ss.reduce((a, b) => a + b.weight, 0)
const slew = 0.42 // metres of plane motion per second within either water level
const band = (h) => (h > 1.4 ? 'upper' : 'lower')
const median = (ss) => {
  const sorted = ss.toSorted((a, b) => a.h - b.h),
    total = sumWeight(ss)
  let sum = 0
  return sorted.find((s) => (sum += s.weight) >= total * 0.5)?.h
}
function signals(camera) {
  if (!fast) return survey(camera, false)
  // Alternate order to limit timing bias. Compare all sampled heights and
  // Fresnel weights, not merely the height selected at the end of a turn.
  const cachedFirst = ++compared % 2 === 0
  const a = survey(camera, cachedFirst),
    b = survey(camera, !cachedFirst)
  const cached = cachedFirst ? a : b,
    original = cachedFirst ? b : a
  baselineTimes.push(original.ms)
  cachedTimes.push(cached.ms)
  assert.deepEqual(cached.low, original.low)
  assert.deepEqual(cached.high, original.high)
  return cached
}
function survey(camera, useCache) {
  const { x, z } = camera.position
  // Limit the prototype to the authored creek region; keep ocean cameras
  // and existing world views unchanged. Sparse probes use the land survey,
  // resting water height, and existing indexed collision height fields.
  if (z < 12 || z > 29 || x < 2 || x > 20) return { low: [], high: [], ms: 0 }
  const start = performance.now(),
    low = [],
    high = []
  for (let j = 0; j < 5; j++)
    for (let i = 0; i < 5; i++) {
      dv.set(((i + 0.5) * 2) / 5 - 1, ((j + 0.5) * 2) / 5 - 1, 0.5)
        .unproject(camera)
        .sub(camera.position)
        .normalize()
      const s = trace(camera, dv, true, useCache)
      if (s) (band(s.h) === 'upper' ? high : low).push(s)
    }
  return { low, high, ms: performance.now() - start }
}
function decide(base, sig, previous) {
  const { low, high } = sig,
    lw = sumWeight(low),
    hw = sumWeight(high)
  const count = low.length + high.length,
    local = band(base),
    alternate = local === 'upper' ? low : high
  const a = local === 'upper' ? lw : hw,
    b = local === 'upper' ? hw : lw
  const held = previous !== local
  // An alternate plane is eligible only with strong dominance of area
  // and reflected light. Schmitt thresholds keep ambiguous mixtures on
  // the local resting plane. Keep a small minimum sample count.
  const ratio = held ? 4 : 8,
    share = held ? 0.65 : 0.75
  const enough =
    alternate.length >= 5 && count > 0 && alternate.length / count >= share && a >= ratio * b
  if (enough) return median(alternate)
  const near = local === 'upper' ? high : low
  if (near.length >= 3) {
    const h = median(near)
    if (Math.abs(h - base) <= 0.22) return Math.abs(h - base) < 0.02 ? base : h
  }
  return base
}
class Steering {
  constructor(c) {
    this.height = mirrorHeight(c.position.x, c.position.z)
    this.alpha = 1
    this.target = this.height
    this.next = 0
    this.pending = null
    this.phase = 'idle'
    this.readyAt = 0
    this.lastTime = 0
    this.rayTimes = []
    this.signal = null
    this.lastProbe = new T.Vector3(Infinity, Infinity, Infinity)
    this.lastRotation = new T.Quaternion()
    this.checkedAt = -Infinity
    this.switches = 0
  }
  step(c, time) {
    const dt = Math.max(0, time - this.lastTime),
      base = mirrorHeight(c.position.x, c.position.z)
    this.lastTime = time
    if (time + 1e-8 >= this.next) {
      const changed =
        !this.signal ||
        c.position.distanceToSquared(this.lastProbe) > 0.025 ** 2 ||
        1 - Math.abs(c.quaternion.dot(this.lastRotation)) > 0.000025
      if (changed || time - this.checkedAt > 0.6) {
        this.signal = signals(c)
        this.lastProbe.copy(c.position)
        this.lastRotation.copy(c.quaternion)
        this.checkedAt = time
        this.rayTimes.push(this.signal.ms)
      }
      const h = decide(base, this.signal, band(this.height))
      this.target = h
      this.next = time + 0.12
      const wanted = band(h)
      if (this.pending !== wanted) {
        this.pending = wanted
        this.readyAt = time + 0.12
      }
    }
    if (this.phase === 'out') {
      this.alpha = Math.max(0, this.alpha - dt / 0.12)
      // Do not use a physically wrong intermediate plane during a
      // multi-level exchange. Fade out planar contribution at the old
      // plane, change cache only while invisible, then fade the new in.
      // This fade is a *proposed* render uniform only; no runtime edit.
      if (this.alpha < 1e-8) {
        this.alpha = 0
        if (band(this.height) !== band(this.target)) {
          this.height = this.target
          this.switches++
        }
        this.phase = 'in'
      }
    } else if (this.phase === 'in') {
      this.alpha = Math.min(1, this.alpha + dt / 0.12)
      if (this.alpha > 1 - 1e-8) {
        this.alpha = 1
        this.phase = 'idle'
      }
    } else if (band(this.height) !== band(this.target)) {
      if (time + 1e-8 >= this.readyAt) this.phase = 'out'
    } else {
      this.height += T.MathUtils.clamp(this.target - this.height, -slew * dt, slew * dt)
    }
    return { height: this.height, alpha: this.alpha, phase: this.phase }
  }
}
function collect(c, nx = 12, ny = 22) {
  const samples = []
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      dv.set(((i + 0.5) * 2) / nx - 1, ((j + 0.5) * 2) / ny - 1, 0.5)
        .unproject(c)
        .sub(c.position)
        .normalize()
      const s = trace(c, dv)
      if (s && !rockHit(c.position, dv, c.position.distanceTo(s.p) - 0.03)) {
        const h = rockHit(s.p, s.ray, 30, true),
          l = terrainHit(s.p, s.ray)
        if (h && (!l || h.distance < l)) s.hit = h
        samples.push(s)
      }
    }
  return samples
}
function analyze(c, samples, h) {
  const m = reflectedCam(c, h),
    errors = [],
    events = []
  let off = 0,
    absent = 0,
    wrong = 0,
    correct = 0
  for (const s of samples.filter((s) => s.hit)) {
    const a = project(m, s.p),
      goal = project(m, s.hit.point)
    const event = { name: s.hit.object.name, point: s.hit.point.toArray().map(fmt), surface: fmt(s.h) }
    if (goal.d <= 0.01 || Math.max(Math.abs(goal.u - 0.5), Math.abs(goal.v - 0.5)) > 0.55) {
      off++
      events.push({ ...event, result: 'off' })
      continue
    }
    if (a.d <= 0.01) {
      absent++
      events.push({ ...event, result: 'absent' })
      continue
    }
    const uv = new T.Vector3(
      T.MathUtils.clamp(a.u, 0.002, 0.998) * 2 - 1,
      T.MathUtils.clamp(a.v, 0.002, 0.998) * 2 - 1,
      0.5,
    ).unproject(m)
    const ray = uv.sub(m.position).normalize(),
      front = rockHit(m.position, ray, 100, true)
    const depth = front ? project(m, front.point).d : 8 / 0.03
    const dz = -s.ray.clone().transformDirection(m.matrixWorldInverse).z
    const travel = Math.min(24, Math.max(0.035, (depth - a.d) / Math.max(0.33, dz)))
    const error = err(project(m, s.p.clone().addScaledVector(s.ray, travel)), goal)
    errors.push(error)
    const result = !front ? 'absent' : front.object !== s.hit.object ? 'wrong' : 'correct'
    if (result === 'absent') absent++
    else if (result === 'wrong') wrong++
    else correct++
    events.push({ ...event, result, error: fmt(error) })
  }
  return { n: events.length, off, absent, wrong, correct, p95: fmt(q(errors, 0.95)), events }
}
function clipStats({ events, ...stats }) {
  return stats
}
const totals = () => ({ n: 0, off: 0, absent: 0, wrong: 0, correct: 0 })
const plus = (a, b) => {
  for (const k of Object.keys(a)) a[k] += b[k]
}
const totalsAll = [totals(), totals(), totals()]
const lost = []
const latencies = [],
  baselineTimes = [],
  cachedTimes = []
for (const [name, c] of rows) {
  const samples = collect(c)
  if (!samples.length) continue
  const base = mirrorHeight(c.position.x, c.position.z),
    oracle = median(samples)
  const steer = new Steering(c)
  for (let i = 0; i <= 60; i++) steer.step(c, i / 60)
  latencies.push(...steer.rayTimes)
  const results = [base, steer.height, oracle].map((h) => analyze(c, samples, h))
  results.forEach((a, i) => plus(totalsAll[i], a))
  for (let i = 0; i < results[0].events.length; i++) {
    const [old, proposed] = results.slice(0, 2).map((r) => r.events[i])
    if (old.result === 'correct' && proposed.result !== 'correct')
      lost.push({ name, base: fmt(base), proposed: fmt(steer.height), old, proposedEvent: proposed })
  }
  const sig = signals(c)
  console.log(
    JSON.stringify({
      name,
      source: fmt(base),
      proposed: fmt(steer.height),
      oracle: fmt(oracle),
      sparse: [sig.low.length, sig.high.length],
      weight: [fmt(sumWeight(sig.low)), fmt(sumWeight(sig.high))],
      baseline: clipStats(results[0]),
      candidate: clipStats(results[1]),
      oracleResult: clipStats(results[2]),
    }),
  )
}
console.log('static totals', JSON.stringify(totalsAll))
console.log('first lost', JSON.stringify(lost.slice(0, 8)))
console.log(
  'probe time on this CPU only',
  JSON.stringify({
    median: fmt(q(latencies, 0.5)),
    p95: fmt(q(latencies, 0.95)),
    calls: latencies.length,
  }),
)
assert.equal(totalsAll[0].n, 281, 'same reference rays')

const faceTargets = rocks.flatMap((m) => {
  if (!m.geometry.boundingBox) m.geometry.computeBoundingBox()
  // Conservative projected corner markers, not measured pixel movement.
  const box = m.geometry.boundingBox
  const pts = []
  for (const x of [box.min.x, box.max.x])
    for (const y of [box.min.y, box.max.y])
      for (const z of [box.min.z, box.max.z])
        pts.push(new T.Vector3(x, y, z).applyMatrix4(m.matrixWorld))
  return pts
})
function faceMotion(c, oldHeight, newHeight, strength) {
  if (oldHeight === newHeight || strength === 0) return 0
  const a = reflectedCam(c, oldHeight),
    b = reflectedCam(c, newHeight)
  let worst = 0
  for (const point of faceTargets) {
    const u = project(a, point),
      v = project(b, point)
    if ([u, v].some((p) => p.d <= 0.035 || Math.max(Math.abs(p.u - 0.5), Math.abs(p.v - 0.5)) > 0.55))
      continue
    worst = Math.max(worst, strength * err(u, v))
  }
  return worst
}
const triangle = (t) => Math.min(1, Math.max(0, 1 - Math.abs(t / 3 - 1)))
function approach(start, target, aim) {
  return (t) => {
    const u = triangle(t),
      x = T.MathUtils.lerp(start[0], target[0], u),
      z = T.MathUtils.lerp(start[1], target[1], u)
    return cameraAt(x, z, aim)
  }
}
function sourcePan(t) {
  const c = cameraAt(16.2, 23, [12.5, 0.5, 22])
  const yaw = T.MathUtils.lerp(-0.8, 0.55, triangle(t))
  c.quaternion.premultiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), yaw))
  c.updateMatrixWorld()
  return c
}
const upper = cameraAt(16.2, 23, [15.95, 2.355, 22]),
  lower = cameraAt(16.2, 23, [12.5, 0.5, 22])
function fullExchange(t) {
  const c = upper.clone(),
    u = triangle(t)
  c.quaternion.slerp(lower.quaternion, u)
  c.updateMatrixWorld()
  return c
}
const paths = [
  ['Spring bank round trip', approach([4.05, 15.6], [6.88, 14.72], [7.13, 0.234, 15.12])],
  ['Pool bank round trip', approach([7.5, 20], [11.4, 22], [11.65, 0.5, 22.4])],
  ['Source bank round trip', approach([16.2, 23], [17.2, 22], [12.5, 0.5, 22])],
  ['Source ambiguous yaw round trip', sourcePan],
  ['Source upper/pool aim exchange', fullExchange],
]
for (const [name, path] of paths) {
  const comparison = [totals(), totals(), totals()],
    dynamicLost = [],
    fades = [],
    motions = []
  let weightedCorrect = 0,
    zeroConfidenceCorrect = 0
  for (const hz of [30, 60, 144]) {
    const state = new Steering(path(0))
    let previous = { height: state.height, alpha: state.alpha },
      maxEye = 0,
      maxVisibleEye = 0,
      maxUV = 0,
      maxFadeStep = 0,
      fadeTime = 0,
      steps = []
    // Start settled at each initial view. Then independently run the
    // exact same round-trip at 30, 60 and 144 Hz.
    for (let i = 0; i <= hz; i++) state.step(path(0), i / hz)
    previous = { height: state.height, alpha: state.alpha }
    for (let i = 1; i <= 6 * hz; i++) {
      const t = i / hz,
        c = path(t),
        before = state.switches
      const pose = state.step(c, 1 + t)
      const jump = Math.abs(pose.height - previous.height)
      const visible = Math.min(pose.alpha, previous.alpha)
      maxEye = Math.max(maxEye, 2 * jump)
      maxVisibleEye = Math.max(maxVisibleEye, 2 * jump * visible)
      maxUV = Math.max(maxUV, faceMotion(c, previous.height, pose.height, visible))
      maxFadeStep = Math.max(maxFadeStep, Math.abs(pose.alpha - previous.alpha))
      fadeTime += (pose.alpha < 1 - 1e-8 ? 1 : 0) / hz
      if (jump > slew / hz + 1e-7) {
        assert.equal(pose.alpha, 0, 'multi-level exchange may only jump while faded')
        assert(state.switches > before)
        steps.push({ at: fmt(t), from: fmt(previous.height), to: fmt(pose.height) })
      }
      assert(maxVisibleEye <= (2 * slew) / hz + 1e-7, 'bounded visible reflected-eye move')
      assert(maxFadeStep <= 1 / (hz * 0.12) + 1e-7, 'bounded fade step')
      if (hz === 60 && [12, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330, 360].includes(i)) {
        const samples = collect(c, 7, 13)
        if (samples.length) {
          const results = [mirrorHeight(c.position.x, c.position.z), pose.height, median(samples)].map(
            (h) => analyze(c, samples, h),
          )
          results.forEach((a, k) => plus(comparison[k], a))
          for (let j = 0; j < results[0].events.length; j++) {
            const old = results[0].events[j],
              proposed = results[1].events[j]
            if (old.result === 'correct' && proposed.result !== 'correct')
              dynamicLost.push({
                at: fmt(t),
                alpha: fmt(pose.alpha),
                height: fmt(pose.height),
                old,
                proposed,
              })
          }
          weightedCorrect += pose.alpha * results[1].correct
          if (pose.alpha === 0) zeroConfidenceCorrect += results[1].correct
          if (pose.alpha < 1)
            fades.push({ at: fmt(t), alpha: fmt(pose.alpha), correct: results[1].correct })
        }
      }
      previous = pose
    }
    motions.push({
      hz,
      switches: steps.length,
      steps,
      end: fmt(previous.height),
      maxEye: fmt(maxEye),
      maxVisibleEye: fmt(maxVisibleEye),
      maxFaceProjectedPx: fmt(maxUV),
      maxFadeStep: fmt(maxFadeStep),
      fadeSeconds: fmt(fadeTime),
      probeP95: fmt(q(state.rayTimes, 0.95)),
    })
  }
  console.log(
    'motion',
    JSON.stringify({
      name,
      motions,
      comparison,
      dynamicLost: dynamicLost.slice(0, 5),
      lostCount: dynamicLost.length,
      fades,
      weightedCorrect: fmt(weightedCorrect),
      zeroConfidenceCorrect,
    }),
  )
}

if (fast) {
  const stats = (t) => ({ median: fmt(q(t, 0.5)), p95: fmt(q(t, 0.95)) })
  console.log(
    'Paired sparse probes (CPU ms only)',
    JSON.stringify({
      compared,
      skipped,
      probed,
      baseline: stats(baselineTimes),
      cached: stats(cachedTimes),
    }),
  )
}
