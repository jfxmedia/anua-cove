// Exercise the actual cove's scans and swell without a renderer or any spray input.
import { Walker } from '../src/physics.js'
import { poolBounds } from '../src/wave-layout.js'
import * as T from 'three'
import sharp from 'sharp'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { assets, geology, scenery } from '../src/geometry.js'
import { setSwellField } from '../src/surf.js'
import { Swash } from '../src/swash.js'
import { placements, land } from '../src/coast.js'
setSwellField(await sharp('public/assets/swell.png').raw().toBuffer())
T.TextureLoader.prototype.loadAsync = async () => new T.Texture()
GLTFLoader.prototype.loadAsync = async function (path) {
  if (path.endsWith('traveler.glb')) return { scene: null }
  const b = await readFile('public/' + path)
  return this.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '')
}
const loaded = await assets(() => {})
await mkdir('docs/pool', { recursive: true })
const reports = []
for (const mobile of [true, false]) {
  const s = new Swash(mobile)
  const env = scenery(new T.Scene(), { multisample: { value: !mobile } }, loaded, s, [], mobile)
  const rocks = placements().rocks
  geology(env, rocks)
  s.flow.bake()
  s.installPool(mobile)
  const p = s.pool,
    m = p.model,
    { depth, u, v, w } = m
  const { left, south } = poolBounds
  const initial = m.volume(),
    dx = m.dx
  const pocket = p.index(-7.94, -1.24),
    gap = p.index(-7.66, -2.29)
  const section = []
  for (let j = p.index(-8.58, -2.36); j <= p.index(-7.1, -2.36); j++) section.push(j)
  // Require a consistent tangential direction around a completely wet ring,
  // so that a single shear layer at an obstacle cannot count as an eddy.
  const rings = []
  for (let x = -8.65; x <= -7.51; x += 0.09375)
    for (let z = -1.98; z <= -0.79; z += 0.09375)
      for (const radius of [0.21, 0.28, 0.36, 0.44]) {
        const probes = Array.from({ length: 8 }, (_, k) => {
          const angle = k * Math.PI * 0.25,
            a = Math.cos(angle),
            b = Math.sin(angle)
          return { i: p.index(x + a * radius, z + b * radius), a, b }
        })
        if (probes.some((q) => m.bed[q.i] > 0.245)) continue
        rings.push({ x, z, radius, probes })
      }
  const spin = [null, null]
  const crossings = [0, 0],
    marks = new WeakMap(),
    trace = []
  let maxError = 0,
    peakCount = 0,
    cost = 0
  const timings = [],
    n = 90 * 60
  const round = (q) => Math.round(q * 10000) / 10000
  for (let k = 0; k <= n; k++) {
    const t = k / 60
    const start = performance.now()
    p.advance(t)
    const elapsed = performance.now() - start
    if (k >= 120) {
      timings.push(elapsed)
      cost += elapsed
    }
    maxError = Math.max(maxError, Math.abs(m.volume() - initial - p.stats.exchange))
    peakCount = Math.max(peakCount, p.trails.live.length)
    for (const f of p.trails.live) {
      const x = left + (f.x + 0.5) * dx,
        z = south + (f.z + 0.5) * dx
      if (x < -8.58 || x > -7.1) {
        marks.delete(f)
        continue
      }
      const edge = z < -2.51 ? -1 : z > -2.05 ? 1 : 0
      if (!edge) continue
      if (marks.get(f) === -edge) crossings[edge > 0 ? 0 : 1]++
      marks.set(f, edge)
    }
    if (k % 3) continue
    let flux = 0
    for (const i of section) flux += depth[i] * v[i] * dx
    trace.push({
      t: round(t),
      depth: round(depth[pocket]),
      inletDepth: round(depth[gap]),
      velocity: round(v[gap]),
      litresPerSecond: round(flux * 1000),
      foam: round(m.c[pocket]),
    })
    for (const { x, z, radius, probes } of rings) {
      let sum = 0,
        positive = 0,
        negative = 0,
        wet = true
      for (const { i, a, b } of probes) {
        if (depth[i] < 0.02) {
          wet = false
          break
        }
        const tangential = v[i] * a - u[i] * b
        if (tangential > 0.04) positive++
        if (tangential < -0.04) negative++
        sum += tangential
      }
      const mean = sum / 8,
        sign = mean > 0 ? 1 : 0
      if (
        !wet ||
        Math.max(positive, negative) < 7 ||
        Math.abs(mean) <= Math.abs(spin[sign]?.velocity || 0)
      )
        continue
      spin[sign] = {
        t: round(t),
        x: round(x),
        z: round(z),
        radius,
        agreed: Math.max(positive, negative),
        velocity: round(mean),
      }
    }
  }
  timings.sort((a, b) => a - b)
  const peak = trace.reduce((a, b) => (a.litresPerSecond > b.litresPerSecond ? a : b))
  const low = trace.reduce((a, b) => (a.litresPerSecond < b.litresPerSecond ? a : b))
  const report = {
    preset: mobile ? 'Mobile' : 'High',
    dx,
    hz: 1 / p.dt,
    seconds: n / 60,
    peak,
    low,
    firstSurge: trace[40],
    firstEbb: trace[90],
    maxError,
    initial,
    final: m.volume(),
    steps: p.stats.steps,
    exchange: p.stats.exchange,
    limited: m.stats.limited,
    spin,
    crossings,
    peakCount,
    node: process.version,
    meanMs: round(cost / timings.length),
    p95Ms: round(timings[Math.floor(timings.length * 0.95)]),
  }
  // Same spawn, shot and walking direction as the public pool link.
  p.reset()
  for (let j = 31; j >= 0; j--) p.advance(2.13 - j / 15)
  const player = new Walker(
    env.colliders,
    (x, z, t, d) => p.splash(x, z, d),
    () => {},
    (x, z, t) => p.level(x, z, t),
  )
  Object.assign(player, { x: -8.28, z: -0.27, y: land(-8.28, -0.27) + 1.62, yaw: -0.32, pitch: -0.78 })
  player.drop()
  for (let j = 1; j <= 3; j++) {
    player.move({ forward: 0, side: 0, fast: false }, 0.18, 2.13 + j * 0.18)
    p.advance(2.13 + j * 0.18)
  }
  report.shot = { splashes: player.splashes, hits: p.stats.impacts }
  for (let j = 1; j <= 15; j++) {
    player.move({ forward: 1, side: 0, fast: false }, 0.1, 2.67 + j * 0.1)
    p.advance(2.67 + j * 0.1)
  }
  report.wade = {
    x: player.x,
    z: player.z,
    distance: player.distance,
    depth: player.depth,
    wetSteps: player.wetSteps,
    hits: p.stats.impacts,
  }
  console.log(JSON.stringify(report))
  reports.push({ ...report, trace })
  p.dispose()
}
await writeFile('docs/pool/flow.json', JSON.stringify(reports, null, 2) + '\n')
for (const r of reports) {
  assert(r.shot.splashes === 1 && r.shot.hits === 1)
  assert(r.wade.distance > 2.9 && r.wade.wetSteps >= 3 && r.wade.hits === 1 + r.wade.wetSteps)
  assert(r.maxError < 1e-9)
  assert(r.firstEbb.depth > 0.16 && r.firstEbb.inletDepth < 0.075)
  assert(r.peak.litresPerSecond > 50 && r.low.litresPerSecond < -10)
  assert(r.crossings.every((n) => n > 0))
  assert(r.spin.some((q) => q && Math.abs(q.velocity) > 0.11))
}
