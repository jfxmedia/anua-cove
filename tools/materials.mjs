// Author tileable microstructure maps and a coconut frond opacity atlas.
import sharp from 'sharp'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { rng, clamp } from '../src/coast.js'

const ripplePython = process.env.COVE_RIPPLE_PYTHON || 'python3'
const ripplePack = fileURLToPath(new URL('./pack-ripple-spectrum.py', import.meta.url))
const rippleOnly = process.argv.includes('--ripples-only')
// Fail before rewriting any assets if the optional authoring environment
// is absent. Ordinary npm build/test never needs this environment.
try {
  execFileSync(ripplePython, [ripplePack, '--check-dependencies'], { stdio: 'inherit' })
} catch {
  throw Error('Ripple authoring needs the pinned Python environment: see tools/ripple-spectrum-requirements.txt and README.md')
}
const rand = rng(9047),
  N = 512,
  dir = 'public/assets/'
const repeat = (x, n) => (x + n) % n
const lerp = (a, b, t) => a + (b - a) * t
const ss = (t) => t * t * (3 - 2 * t)
function noise(n) {
  const v = Float32Array.from({ length: n * n }, () => rand())
  const at = (x, y) => v[repeat(y, n) * n + repeat(x, n)]
  return (u, v) => {
    u *= n
    v *= n
    let x = Math.floor(u),
      y = Math.floor(v),
      s = ss(u - x),
      t = ss(v - y)
    return lerp(lerp(at(x, y), at(x + 1, y), s), lerp(at(x, y + 1), at(x + 1, y + 1), s), t)
  }
}
const ns = [4, 8, 16, 32, 64, 128, 256].map(noise)
const fb = (u, v) =>
  ns[0](u, v) * 0.34 +
  ns[1](u, v) * 0.28 +
  ns[2](u, v) * 0.18 +
  ns[3](u, v) * 0.11 +
  ns[4](u, v) * 0.06 +
  ns[5](u, v) * 0.03
function cells(n) {
  const pts = Array.from({ length: n * n }, () => [rand(), rand()])
  return function (u, v) {
    const ix = Math.floor(u * n),
      iy = Math.floor(v * n)
    let d = 9,
      e = 9
    for (let y = iy - 1; y <= iy + 1; y++)
      for (let x = ix - 1; x <= ix + 1; x++) {
        const [a, b] = pts[repeat(x, n) + n * repeat(y, n)],
          k = (x + a - u * n) ** 2 + (y + b - v * n) ** 2
        if (k < d) {
          e = d
          d = k
        } else if (k < e) e = k
      }
    return [Math.sqrt(e) - Math.sqrt(d), Math.sqrt(d)]
  }
}
const large = cells(12),
  small = cells(43)
const field = Buffer.alloc(N * N * 3),
  ripples = Buffer.alloc(N * N * 3)
const h = new Float32Array(N * N)
const set = (data, i, a, b, c) => {
  data[i * 3] = 255 * clamp(a)
  data[i * 3 + 1] = 255 * clamp(b)
  data[i * 3 + 2] = 255 * clamp(c)
}
const waves = Array.from({ length: 306 }, (_, i) => {
  const k = 4 + Math.floor(rand() ** 1.23 * 69)
  return [
    Math.round((rand() - 0.5) * k * 2) * 2 * Math.PI,
    k * 2 * Math.PI,
    rand() * 6.28,
    Math.pow(6 / k, 1.33) * 0.127,
  ]
})
for (let i = 0; i < N * N; i++) {
  const u = (i % N) / N,
    v = Math.floor(i / N) / N
  const a = fb(u, v),
    b = fb(v + 0.5, u + 0.2)
  const x = u + 0.13 * a + 0.025 * ns[3](u, v),
    y = v + 0.145 * b + 0.02 * ns[3](v, u)
  const [edge, r] = large(x, y),
    [e, s] = small(x, y)
  set(
    field,
    i,
    0.5 + (a - 0.5) * 1.36,
    1.18 - edge * 3.34 - e * 0.8 + rand() * 0.12,
    1.1 - s * 1.72 + rand() * 0.41,
  )
  let height = 0
  for (const [kx, kz, phase, A] of waves) height += A * Math.sin(kx * u + kz * v + phase)
  h[i] = height
}
for (let i = 0; i < N * N; i++) {
  const x = i % N,
    z = Math.floor(i / N),
    at = (x, z) => h[repeat(z, N) * N + repeat(x, N)]
  const a = at(x + 1, z) - at(x - 1, z),
    b = at(x, z + 1) - at(x, z - 1)
  set(ripples, i, 0.5 + a * 0.83, 0.5 + b * 0.64, 0.5 + h[i] * 0.21)
}
// Pack the original RG and new periodic BA optical slopes into one
// texture. Never leave the published asset as a temporary RGB image.
const scratch = await mkdtemp(join(tmpdir(), 'cove-ripples-'))
try {
  const source = join(scratch, 'capillary.png')
  await sharp(ripples, { raw: { width: N, height: N, channels: 3 } }).png().toFile(source)
  execFileSync(ripplePython, [ripplePack, '--input', source, '--output', dir + 'capillary.png'], { stdio: 'inherit' })
} finally {
  await rm(scratch, { recursive: true, force: true })
}
if (!rippleOnly) {
  await sharp(field, { raw: { width: N, height: N, channels: 3 } }).png().toFile(dir + 'foam.png')
  // Add drainage ranks without advancing the shared random stream.
  await import('./foam-lace.mjs')
  // Bake the shared bubble layer for the water and wet sand.
  await import('./shore-bubbles.mjs')
  // Regenerate the botanical plates separately from the water maps.
  await import('./palm-maps.mjs')
}
