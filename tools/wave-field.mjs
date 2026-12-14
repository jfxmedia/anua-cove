// One frequency at a time, propagate a monochromatic tide across the actual
// shoals. Measure in-phase and quadrature coefficients after transients die
// out. The browser can reconstruct the scattered waves for any continuous t.
import { fronts, rollers } from './rollers.mjs'
import * as T from 'three'
import sharp from 'sharp'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { seaGrid, swellBands } from '../src/wave-layout.js'
import { assets, geology, scenery } from '../src/geometry.js'
import { land, placements, clamp, smooth } from '../src/coast.js'
import { RockFlow } from '../src/rock-flow.js'
import assert from 'node:assert/strict'

const { width: w, height: h, dx } = seaGrid,
  n = w * h
const flow = new RockFlow(w, h)
T.TextureLoader.prototype.loadAsync = async () => new T.Texture()
GLTFLoader.prototype.loadAsync = async function (path) {
  if (path.endsWith('traveler.glb')) return { scene: null }
  const b = await readFile('public/' + path)
  return this.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '')
}
const env = scenery(
  new T.Scene(),
  { multisample: { value: true } },
  await assets(() => {}),
  { flow, brush() {} },
  [],
  false,
)
geology(env, placements().rocks)
const bed = new Float32Array(n),
  mask = new Uint8Array(n)
const X = (i) => ((i % w) + 0.5) * dx + seaGrid.x,
  Z = (i) => (Math.floor(i / w) + 0.5) * dx + seaGrid.z
for (let i = 0; i < n; i++) {
  bed[i] = land(X(i), Z(i))
  mask[i] = +(flow.distance[i] === 0)
}
// Close the interiors of watertight cuts by flooding the exterior.
const flood = [],
  open = new Uint8Array(n)
function add(i) {
  if (!mask[i] && !open[i]) {
    open[i] = 1
    flood.push(i)
  }
}
for (let j = 0; j < w; j++) {
  add(j)
  add(n - 1 - j)
}
for (let j = 0; j < n; j += w) {
  add(j)
  add(j + w - 1)
}
for (let j = 0; j < flood.length; j++) {
  const i = flood[j]
  if (i % w) add(i - 1)
  if (i % w < w - 1) add(i + 1)
  if (i >= w) add(i - w)
  if (i < n - w) add(i + w)
}
const bytes = Buffer.alloc(n * 12)
const report = { ...seaGrid, solid: n - flood.length, frequencies: [] }
function solve(band, rocks) {
  const [, kx, kz, omega, phase] = band
  const period = (2 * Math.PI) / omega,
    steps = Math.ceil(period / 0.02),
    dt = period / steps
  const speed = new Float32Array(n),
    east = new Float32Array(n),
    south = new Float32Array(n)
  const drag = new Float32Array(n),
    drive = new Float32Array(n),
    sin = new Float32Array(n),
    cos = new Float32Array(n)
  let a = new Float32Array(n),
    b = new Float32Array(n),
    c = new Float32Array(n)
  const r = new Float32Array(n),
    q = new Float32Array(n)
  let maxC = 0
  for (let i = w + 1; i < n - w - 1; i++) {
    if (i % w === 0 || i % w === w - 1 || (rocks && !open[i]) || bed[i] > 0.43) continue
    // A minimum hydraulic depth continues a bore above mean sea level.
    // Cap wave speed in the far deep cells to respect the 2D Courant bound.
    const depth = Math.max(0.145, -bed[i] + 0.047)
    let k = omega / Math.sqrt(9.81 * depth)
    for (let j = 0; j < 5; j++) {
      const th = Math.tanh(k * depth)
      k -= (k * th - (omega * omega) / 9.81) / (th + k * depth * (1 - th * th))
    }
    const v = Math.min(3.8, omega / k)
    maxC = Math.max(maxC, v)
    speed[i] = ((v * dt) / dx) ** 2
    const x = X(i),
      z = Z(i),
      wall = smooth(18, 23.95, Math.abs(x))
    drag[i] = Math.exp(
      -dt * (0.046 + 0.24 * smooth(-0.45, -0.018, bed[i]) + 3.2 * smooth(0.16, 0.41, bed[i]) + 6 * wall),
    )
    drive[i] = 1 - smooth(-11.87, -10.3, z)
    sin[i] = Math.sin(kx * x + kz * z + phase)
    cos[i] = Math.cos(kx * x + kz * z + phase)
  }
  assert((maxC * dt) / dx < Math.SQRT1_2)
  // Shared face coefficients give equal and opposite flux. A scanned rock
  // blocks normal flux while allowing alongshore travel on its wet side.
  const face = (a, b) => (a && b ? (2 * a * b) / (a + b) : 0)
  const active = []
  for (let i = w + 1; i < n - w - 1; i++)
    if (speed[i]) {
      east[i] = face(speed[i], speed[i + 1])
      south[i] = face(speed[i], speed[i + w])
      active.push(i)
    }
  const settle = Math.ceil(17 / period),
    cycles = 3
  for (let step = 0; step < (settle + cycles) * steps; step++) {
    const angle = (2 * Math.PI * step) / steps,
      co = Math.cos(angle),
      si = Math.sin(angle)
    const measure = step >= settle * steps
    for (let j = 0; j < active.length; j++) {
      const i = active[j],
        m = b[i]
      const lap =
        east[i] * (b[i + 1] - m) +
        east[i - 1] * (b[i - 1] - m) +
        south[i] * (b[i + w] - m) +
        south[i - w] * (b[i - w] - m)
      const next = m + drag[i] * (m - a[i]) + lap
      const value = (c[i] = next + drive[i] * (sin[i] * co - cos[i] * si - next))
      if (measure) {
        r[i] += value * co
        q[i] -= value * si
      }
    }
    const prev = a
    a = b
    b = c
    c = prev
  }
  const gain = 2 / (steps * cycles)
  for (let i = 0; i < n; i++) {
    const amplitude = Math.hypot(r[i], q[i]) * gain
    // Limit the largest standing waves with a gradual saturation.
    const f =
      amplitude > 1.15 ? (gain * (1.15 + 0.42 * Math.tanh((amplitude - 1.15) / 0.42))) / amplitude : gain
    r[i] *= f
    q[i] *= f
  }
  // Extrapolate through the cells of the cut so the mesh clips against stone
  // without pulling the water down to zero on the exposed face.
  for (let pass = 0; pass < 5; pass++) {
    const toFill = []
    for (let i = w + 1; i < n - w - 1; i++) {
      if (speed[i] || bed[i] > 0.44) continue
      let x = 0,
        y = 0,
        count = 0
      for (const j of [i - 1, i + 1, i - w, i + w])
        if (speed[j]) {
          x += r[j]
          y += q[j]
          count++
        }
      if (count) {
        r[i] = x / count
        q[i] = y / count
        toFill.push(i)
      }
    }
    for (const i of toFill) speed[i] = 1
  }
  return { r, q, steps, courant: (maxC * dt) / dx }
}
for (let k = 0; k < 3; k++) {
  const { r, q, steps, courant } = solve(swellBands[k], true)
  const clean = solve(swellBands[k], false)
  let max = 0,
    delta = 0,
    count = 0,
    variation = 0
  const pack = (x) => Math.round(clamp(128 + 80 * x, 0, 255))
  for (let i = 0; i < n; i++) {
    assert(Number.isFinite(r[i] + q[i]))
    bytes[3 * i + k] = pack(r[i])
    bytes[3 * (i + n) + k] = pack(q[i])
    if (!open[i] || Math.abs(X(i)) > 12 || bed[i] > 0.14 || Z(i) < -7) continue
    const m = Math.hypot(r[i], q[i])
    max = Math.max(max, m)
    delta += (r[i] - clean.r[i]) ** 2 + (q[i] - clean.q[i]) ** 2
    variation += m * m
    count++
  }
  const summary = {
    omega: swellBands[k][3],
    steps,
    courant,
    wetCells: count,
    maxGain: max,
    rmsGain: Math.sqrt(variation / count),
    relativeRockEffect: Math.sqrt(delta / variation),
  }
  console.log(summary)
  report.frequencies.push(summary)
}
report.propagation = fronts(bytes, bed, open)
report.rollers = rollers(bytes)
console.log(report.propagation, report.rollers)
await mkdir('docs/surf', { recursive: true })
await sharp(bytes, { raw: { width: w, height: h * 4, channels: 3 } })
  .png({ compressionLevel: 9 })
  .toFile('public/assets/swell.png')
await writeFile('docs/surf/field.json', JSON.stringify(report, null, 2) + '\n')
