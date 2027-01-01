// Controlled numeric refraction study, not a runtime shader or device benchmark.
// Run: node tools/caustic-bed-study.mjs [--grid] [--alternate] [--motion] [--evening | --noon]
// --grid snaps probes to the 768 px Balanced projector lattice (12 vertices/m).
// --alternate changes the wave times and solar angles without tuning the gates.
// --motion follows a fixed set of vertices for 45 samples at 30 Hz.
// --evening or --noon: denser 12×10 motion study at fixed low/high sun.
// Mayer, Assarsson & Sintorn, JCGT 15(1), 2026
// https://jcgt.org/published/0015/01/03/paper-lowres.pdf
// The paper repeats intersections with a local tangent plane. Here the
// receiver is Cove's surveyed height field, not its screen-space G-buffer.
// Use the game wave atlas, basin solver, encoded bathymetry, solar arc and
// seven optical carriers. Swash.level and its centred differences are CPU
// surface proxies, not a GPU capture of encoded waveSample. No ray tracing
// API, meshes, solved ripple/wake samples or shadows. Distances in mm below
// are horizontal displacement error at the first chart/ground intersection,
// not rendered-image error. The naive step is a diagnostic, not safe to ship.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { Swash } from '../src/swash.js'
import { islandWaves, fieldWidth } from '../src/island-waves.js'
import { creekTop } from '../src/creek-water.js'
import { setSwellField, gradientStep } from '../src/surf.js'
import { shortWaveField } from '../src/caustic-spectrum.js'
import { land, smooth } from '../src/coast.js'
import { channelWeight, channelBounds, section } from '../src/spring-layout.js'
import { falls, pool } from '../src/jungle-creek.js'
import { performance } from 'node:perf_hooks'

const shader = readFileSync(new URL('../src/caustics.js', import.meta.url), 'utf8')
assert.match(
  shader,
  /float path=column\/max\(\.36,-ray\.y\+dot\(ray\.xz,tilt\)\);/,
  'Projection math changed: update this study to match the actual shader.',
)
assert.match(shader, /refract\(-sun,n,1\.\/1\.333\)/)
setSwellField(await sharp('public/assets/swell.png').raw().toBuffer())
const swash = new Swash(false, true)
swash.flow.bake()
swash.installPool(false, true)
swash.setParticles(false)
const bathymetry = islandWaves()
const { width, height, data } = swash.atlas.image
const ppm = 11.25
function sample(bytes, w, h, x, z, c) {
  const i = Math.floor(x),
    j = Math.floor(z),
    u = x - i,
    v = z - j
  const at = (a, b) =>
    bytes[4 * (Math.max(0, Math.min(w - 1, a)) + w * Math.max(0, Math.min(h - 1, b))) + c] / 255
  return (
    ((1 - u) * at(i, j) + u * at(i + 1, j)) * (1 - v) +
    ((1 - u) * at(i, j + 1) + u * at(i + 1, j + 1)) * v
  )
}
function atlas(x, z, c) {
  return sample(data, width, height, x, z, c)
}
function creekCell(x, z) {
  if (!(z > 16.4 && z < 16 + 131 / ppm && x > 3 + 1 / ppm && x < 3 + 191 / ppm)) return null
  const i = (x - 3) * ppm - 0.5,
    j = (z - 16) * ppm + creekTop - 0.5
  const r = atlas(i, j, 0)
  if (!r) return null
  let y = (r * 65280 + atlas(i, j, 1) * 255) / 8192
  if (Math.abs(x - falls.x) < 0.2 && Math.abs(z - falls.z) < 1)
    y = falls.y + (x < falls.x ? 0 : falls.drop + 0.058 * (x - falls.x))
  return { y, bed: y - (atlas(i, j, 2) * 3.2 - 0.52), codec: 1 }
}
function chartBed(x, z) {
  const creek = creekCell(x, z)
  if (creek) return creek
  // islandPath uses a packed bathymetry chart with a nominal 3 texels/metre.
  return {
    bed: sample(bathymetry, fieldWidth, fieldWidth, 3 * (x + 64) - 0.5, 3 * (z + 44) - 0.5, 3) * 7 - 6,
    codec: 0,
  }
}
function salinity(x, z) {
  if (z >= 17.5) return creekCell(x, z) ? 1 : 0
  if (!channelWeight(x, z)) return 0
  const b = channelBounds,
    w = b.width / b.dx,
    h = b.span / b.dx
  const i = Math.max(0.5, Math.min(w - 0.5, (x - b.left) / b.dx)) + width - w - 0.5
  const j = Math.max(0.5, Math.min(h - 0.5, (z - b.south) / b.dx)) - 0.5
  return channelWeight(x, z) * atlas(i, j, 2)
}
const regions = [
  { name: 'west coast/home', x: -9, z: -6, w: 10, h: 8, home: true },
  { name: 'east coast/home', x: 7, z: -10, w: 9, h: 12, home: true },
  { name: 'east reef/moved', x: 41, z: -23, w: 17, h: 17 },
  { name: 'west coast/moved', x: -9, z: -6, w: 10, h: 8 },
  { name: 'southern dive/moved', x: -10, z: -28, w: 20, h: 14 },
  { name: 'outer shore/moved', x: 41, z: 6, w: 12, h: 18 },
  { name: 'lower creek/moved', x: -1.6, z: 3, w: 3.2, h: 13, section: true },
  { name: 'creek join/moved', x: -1.6, z: 16.2, w: 3.2, h: 2.1, section: true },
  {
    name: 'plunge pool/moved',
    x: pool.x - pool.rx - 0.4,
    z: pool.z - pool.rz - 0.4,
    w: 2 * pool.rx + 0.8,
    h: 2 * pool.rz + 0.8,
  },
  { name: 'falls brink/moved', x: falls.x - 0.6, z: falls.z - 1.2, w: 1.2, h: 2.4 },
]
function ray(x, z, t, sun, d) {
  const e = gradientStep
  const y = (a, b) => swash.level(a, b, t)
  const gx = (y(x + e, z) - y(x - e, z)) / (2 * e),
    gz = (y(x, z + e) - y(x, z - e)) / (2 * e)
  const wind = shortWaveField(x, z, t),
    s = smooth(0, 0.38, d)
  const chop = 0.48 - 0.35 * smooth(16.4, 17.5, z)
  const creek = salinity(x, z) * 0.81
  const slope = (g, w) =>
    g * (0.42 + 0.52 * s) * (1 - creek) + w * (0.17 + 0.74 * s) * (1 - creek) + (g + chop * w) * creek
  const ax = -slope(gx, wind.sx),
    az = -slope(gz, wind.sz)
  const len = Math.hypot(ax, 1, az),
    k = 1 / 1.333
  const c = (ax * sun[0] + sun[1] + az * sun[2]) / len
  const m = (k * c - Math.sqrt(1 - k * k * (1 - c * c))) / len
  return [-k * sun[0] + m * ax, -k * sun[1] + m, -k * sun[2] + m * az]
}
function solar(hour) {
  const a = Math.sin(((hour - 6) * Math.PI) / 12),
    alt = a * 1.08 + 0.018 * smooth(0, 0.075, a),
    az = (hour - 12) * 0.256 + Math.PI
  return [Math.sin(az) * Math.cos(alt), Math.sin(alt), Math.cos(az) * Math.cos(alt)]
}
// Fine forward bracket followed by bisection. This is a height-field
// first-hit reference at the selected sampling interval, not exact triangle
// intersection. Count misses and disagreement at half step separately.
function firstHit(gap, step, max) {
  let low = 0
  for (let high = step; high <= max + step; high += step) {
    if (gap(Math.min(high, max)) <= 0) {
      let hi = Math.min(high, max)
      for (let i = 0; i < 14; i++) {
        const mid = (low + hi) / 2
        if (gap(mid) > 0) low = mid
        else hi = mid
      }
      return (low + hi) / 2
    }
    low = high
  }
  return NaN
}
const limits = { relative: 0.25, absResidual: 0.018 }
// Replace four axis-aligned slope lookups with two probes along the
// refracted ray. Keep the original reach bound and fall back at home,
// on the freshwater chart, near the lip, or close to chart saturation.
// This is a geometry test, not a complete shader: crossing a chart edge,
// spatial seams and flux discontinuities still need explicit tests.
function alongRay({ x, z, bed, codec, d, r, base, home }) {
  if (home || codec !== 0 || z >= 14 || channelWeight(x, z) !== 0 || d <= 0.28 || bed <= -5.5)
    return { directional: base, accelerated: base, along: false }
  const flat = d / Math.max(0.36, -r[1])
  function next(t) {
    const sample = chartBed(x + t * r[0], z + t * r[2])
    if (sample.codec !== codec) return NaN
    return d / Math.max(0.36, -r[1] + (sample.bed - bed) / t)
  }
  const first = next(flat)
  const directional = Number.isFinite(first) ? next(first) : NaN
  if (!Number.isFinite(directional)) return { directional: base, accelerated: base, along: false }
  // Bounded Aitken acceleration of the two secant updates. Limit the
  // extrapolation ratio; a near-parallel segment must never escape its tile.
  const a = first - flat,
    b = directional - first
  const ratio = Math.abs(a) > 0.0001 ? Math.max(-0.7, Math.min(0.45, b / a)) : 0
  const accelerated = Math.max(0, Math.min(d / 0.36, flat + a / (1 - ratio)))
  assert([directional, accelerated].every((t) => Number.isFinite(t) && t >= 0 && t <= d / 0.36 + 1e-9))
  return { directional, accelerated, along: true }
}

function candidates({ x, z, y, bed, codec, d, r, base, denom, home, tx, tz }) {
  // The shader cannot resample analytic land() at the corrected point.
  // Even when the initial home mesh has the exact surveyed bed, only
  // the coarser encoded chart is available for additional receiver probes.
  const hit = (t) => chartBed(x + r[0] * t, z + r[2] * t)
  const value = (t, receiver) => y + r[1] * t - receiver.bed
  const target = hit(base),
    g = value(base, target)
  const delta = g / denom
  const naive = Math.abs(delta) < 0.25 * base && base + delta >= 0 ? base + delta : base
  // A one-probe secant from the origin and old tangent hit: update only
  // with a positive well-conditioned slope and same receiver codec.
  // Home tiles have tighter slope-based culling, so only shorten them.
  const secant = (base * d) / (d - g)
  // Avoid extra samples on grounded home-tiles, where the initial land
  // grid is finer than our available receiver chart. This also preserves
  // their exact tighter reach bounds.
  const eligible = !home && base * Math.hypot(r[0], r[2]) >= 0.22 && d > 0.15
  const guarded =
    target.codec === codec &&
    Math.abs(target.bed - bed) < Math.max(0.12, 0.7 * d) &&
    Math.abs(g) > limits.absResidual &&
    d - g >= 0.36 * base &&
    Number.isFinite(secant) &&
    Math.abs(secant - base) < limits.relative * base &&
    secant >= 0 &&
    secant <= d / 0.36 &&
    (!home || secant <= base)
  const step = guarded ? secant : base
  // The paper checks consistency against the receiver after each update.
  // This extra sample cannot guarantee first hit in an occluded relief field.
  const verify = guarded ? hit(step) : null
  const checked =
    verify &&
    verify.codec === codec &&
    Math.abs(value(step, verify)) < Math.min(0.02, 0.65 * Math.abs(g))
      ? step
      : base
  // Keep the extra work away from the saturated -6 m chart and the
  // stepped creek codec. Test a narrower coast-only tier as well.
  const coastalEligible =
    eligible &&
    codec === 0 &&
    channelWeight(x, z) === 0 &&
    d < 4.2 &&
    bed > -4.8 &&
    Math.abs(r[0] * tx + r[2] * tz) > 0.08
  const coastal = coastalEligible && target.bed > -4.8 && verify?.bed > -4.8 ? checked : base
  // Compare a blunt depth cutoff with a confidence ramp. The coastal
  // chart stores 7 metres in a byte. A small residual can be an encoding
  // error rather than evidence for moving the hit. Do not let the probe
  // amplify a single quantization interval into a moving discontinuity.
  const quantum = 7 / 255
  const shallow = d < 2 ? coastal : base
  const confidence =
    smooth(quantum, 3 * quantum, Math.abs(g)) *
    smooth(4.2, 3.6, d) *
    smooth(0.08, 0.14, Math.abs(r[0] * tx + r[2] * tz))
  const weighted = base + (coastal - base) * confidence
  // Can we make the check cheaper? No second probe. Fade towards the
  // original solution as the secant approaches a hard rejection boundary.
  const fraction = Math.abs(step - base) / Math.max(base, 1e-6)
  const trust =
    confidence *
    smooth(0.25, 0.12, fraction) *
    smooth(-4.8, -4.2, target.bed) *
    smooth(-4.8, -4.2, bed) *
    smooth(0.22, 0.36, base * Math.hypot(r[0], r[2])) *
    smooth(0.15, 0.3, d) *
    smooth(0.36, 0.47, (d - g) / base) *
    smooth(1, 0.65, Math.abs(target.bed - bed) / Math.max(0.12, 0.7 * d))
  const single = coastalEligible ? base + (step - base) * trust : base
  assert(Number.isFinite(single) && single >= 0 && single <= d / 0.36 + 1e-9)
  assert(
    Number.isFinite(weighted) &&
      weighted >= Math.min(base, coastal) - 1e-10 &&
      weighted <= Math.max(base, coastal) + 1e-10,
  )
  // Preserve the existing moved-tile maximum reach, and never extend a
  // home-tile ray beyond the original tighter slope-based culling bound.
  if (step !== base) assert(step >= 0 && step <= d / 0.36 && (!home || step <= base))
  if (coastal !== base) assert(!home && coastal >= 0 && coastal <= d / 0.36)
  return {
    base,
    ...alongRay({ x, z, bed, codec, d, r, base, home }),
    naive,
    step,
    checked,
    g,
    guarded,
    eligible,
    gated: eligible ? checked : base,
    coastal,
    shallow,
    weighted,
    single,
    coastalEligible,
    verificationProbe: !!verify,
    coastalVerificationProbe: coastalEligible && !!verify,
  }
}
const pct = (n, d) => +((100 * n) / (d || 1)).toFixed(1)
const mm = (n) => +(n * 1000).toFixed(2)
const models = [
  'base',
  'naive',
  'step',
  'checked',
  'gated',
  'coastal',
  'shallow',
  'weighted',
  'single',
  'directional',
  'accelerated',
]
const evening = process.argv.includes('--evening'),
  noon = process.argv.includes('--noon')
assert(!(evening && noon), 'Pick one sun angle at a time')
const dense = evening || noon
const motion = dense || process.argv.includes('--motion')
const suns = process.argv.includes('--alternate')
  ? [
      [1.2, 7.5],
      [5.3, 10],
      [9.5, 16.5],
    ]
  : [
      [2.5, 8.5],
      [4.5, 12],
      [8.4, 15.5],
    ]
function metrics(rows, key, ref) {
  const errors = rows.map((a) => Math.abs(a[key] - a[ref]) * a.horiz).sort((a, b) => a - b)
  const bad = rows.filter(
    (a) => Math.abs(a[key] - a[ref]) * a.horiz - Math.abs(a.base - a[ref]) * a.horiz > 0.01,
  ).length
  return {
    mean: mm(errors.reduce((s, e) => s + e, 0) / (errors.length || 1)),
    p95: mm(errors[Math.floor((errors.length - 1) * 0.95)] ?? 0),
    max: mm(errors.at(-1) ?? 0),
    worse10mm: bad,
  }
}
function report(name, rows, other) {
  const chart = rows.filter((q) => Number.isFinite(q.chart)),
    physical = rows.filter((q) => Number.isFinite(q.physical))
  const improved = (key) => pct(rows.filter((q) => q[key] !== q.base).length, rows.length)
  console.log(
    JSON.stringify({
      region: name,
      count: rows.length,
      chartReferenceCount: chart.length,
      physicalReferenceCount: physical.length,
      ...other,
      secantUsePct: improved('step'),
      validatedUsePct: improved('checked'),
      gatedUsePct: improved('gated'),
      gatedProbePct: pct(rows.filter((q) => q.eligible).length, rows.length),
      coastalProbePct: pct(rows.filter((q) => q.coastalEligible).length, rows.length),
      coastalUsePct: improved('coastal'),
      coastalProbesPerWetRay: +(
        rows.reduce(
          (sum, q) => sum + Number(q.coastalEligible) + Number(q.coastalVerificationProbe),
          0,
        ) / (rows.length || 1)
      ).toFixed(3),
      chart: Object.fromEntries(models.map((k) => [k, metrics(chart, k, 'chart')])),
      ground: Object.fromEntries(models.map((k) => [k, metrics(physical, k, 'physical')])),
    }),
  )
}
const lattice = process.argv.includes('--grid')
const snap = (x) => (lattice ? Math.fround(Math.round(12 * x) / 12) : x)
const start = performance.now(),
  all = []
for (const region of regions) {
  const rows = []
  let dry = 0,
    falseWet = 0,
    chartMiss = 0,
    landMiss = 0,
    unstable = 0,
    chartUnstable = 0,
    landMissHalf = 0
  const n = dense ? 12 : motion ? 9 : 30,
    m = dense ? 10 : motion ? 7 : 24
  swash.reset()
  const [startTime, hourOfDay] = evening ? [6.5, 16.75] : noon ? [3.5, 11.5] : suns[0]
  const sequence = motion ? Array.from({ length: 45 }, (_, i) => [startTime + i / 30, hourOfDay]) : suns
  const previous = new Map(),
    jumps = { base: [], weighted: [], single: [], directional: [], accelerated: [] },
    newJumps = {}
  for (const [frame, [time, hour]] of sequence.entries()) {
    const sun = solar(hour)
    const cz = region.z + region.h * 0.5,
      cx = (region.section ? section(cz) : 0) + region.x + region.w * 0.5
    // Short deterministic settle in this view with particles disabled.
    // A full continuous path is intentionally not simulated here.
    for (let i = motion && frame > 0 ? 2 : 0; i < 4; i++)
      swash.update(time - (3 - i) / 60, hour, { x: cx, z: cz }, false)
    const visited = new Set()
    for (let j = 0; j < m; j++)
      for (let i = 0; i < n; i++) {
        const z = snap(region.z + ((j + 0.5) * region.h) / m)
        const x = snap((region.section ? section(z) : 0) + region.x + ((i + 0.5) * region.w) / n)
        const key = x + ':' + z
        if (visited.has(key)) continue
        visited.add(key)
        const y = swash.level(x, z, time)
        assert(Number.isFinite(y))
        const { bed, codec } = region.home ? { bed: Math.fround(land(x, z)), codec: 0 } : chartBed(x, z)
        const d = y - bed
        if (d <= 0.003) {
          dry++
          continue
        }
        if (y - land(x, z) <= 0.003) {
          falseWet++
          continue
        }
        const e = region.home ? 1 / 12 : 1 / 3
        const f = (a, b) => (region.home ? Math.fround(land(a, b)) : chartBed(a, b).bed)
        const tx = (f(x + e, z) - f(x - e, z)) / (2 * e),
          tz = (f(x, z + e) - f(x, z - e)) / (2 * e)
        const r = ray(x, z, time, sun, d)
        if (r[1] >= -0.001) continue
        const denom = Math.max(0.36, -r[1] + r[0] * tx + r[2] * tz),
          base = d / denom
        const h = Math.hypot(r[0], r[2]),
          max = Math.min(30, Math.max(2, base * 3, (Math.max(0, y) + 7) / -r[1]))
        const chartGap = (t) => y + t * r[1] - f(x + t * r[0], z + t * r[2])
        const physicalGap = (t) => y + t * r[1] - land(x + t * r[0], z + t * r[2])
        const chart = firstHit(chartGap, 0.035, max),
          physical = firstHit(physicalGap, 0.035, max)
        if (!Number.isFinite(chart)) chartMiss++
        if (!Number.isFinite(physical)) landMiss++
        // Ensure severe discontinuities or later roots don't hide
        // an earlier intersection within the reference march spacing.
        if (!region.home) {
          const half = firstHit(physicalGap, 0.0175, max),
            chartHalf = firstHit(chartGap, 0.0175, max)
          if (Number.isFinite(physical) && Number.isFinite(half) && Math.abs(half - physical) * h > 0.01)
            unstable++
          if (
            Number.isFinite(chart) &&
            Number.isFinite(chartHalf) &&
            Math.abs(chartHalf - chart) * h > 0.01
          )
            chartUnstable++
          if (Number.isFinite(half) !== Number.isFinite(physical)) landMissHalf++
        }
        const row = {
          ...candidates({ x, z, y, bed, codec, d, r, base, denom, home: region.home, tx, tz }),
          chart,
          physical,
          horiz: h,
          x,
          z,
          hour,
          depth: d,
          region: region.name,
          steep: Math.abs(tx) + Math.abs(tz) > 1.2,
        }
        rows.push(row)
        if (motion && Number.isFinite(physical)) {
          // Subtract the actual reference motion. A glint travelling with
          // the waves is not instability. Count only consecutive wet frames.
          const prior = previous.get(key)
          const error = (k) => [r[0] * (row[k] - physical), r[2] * (row[k] - physical)]
          const current = { frame }
          for (const k of Object.keys(jumps)) {
            const [ex, ez] = (current[k] = error(k))
            if (prior?.frame === frame - 1) {
              const change = Math.hypot(ex - prior[k][0], ez - prior[k][1])
              jumps[k].push(change)
              const baseDelta = Math.hypot(
                current.base[0] - prior.base[0],
                current.base[1] - prior.base[1],
              )
              if (change > 0.05 && baseDelta <= 0.05) newJumps[k] = (newJumps[k] ?? 0) + 1
            }
          }
          previous.set(key, current)
        }
      }
  }
  all.push(...rows)
  assert(rows.length > 0, 'Study lost all wet rays in ' + region.name)
  if (motion)
    console.log(
      'Motion error deltas (mm):',
      region.name,
      JSON.stringify(
        Object.fromEntries(
          Object.entries(jumps).map(([k, list]) => {
            list.sort((a, b) => a - b)
            return [
              k,
              {
                count: list.length,
                p95: mm(list[Math.floor(0.95 * (list.length - 1))] ?? 0),
                max: mm(list.at(-1) ?? 0),
                newOver50: newJumps[k] ?? 0,
                over50: list.filter((x) => x > 0.05).length,
              },
            ]
          }),
        ),
      ),
    )
  report(region.name, rows, {
    dry,
    falseWet,
    chartMiss,
    landMiss,
    unstable,
    chartUnstable,
    landMissHalf,
  })
}
report('combined', all, {})
const selected = all.filter((q) => q.along)
report('directional candidates', selected, {
  movedWetSamples: all.filter((q) => q.region.endsWith('/moved')).length,
})
report(
  'steep slope L1 >1.2',
  all.filter((q) => q.steep),
  {},
)
report(
  'depth > 2 m',
  all.filter((q) => q.depth > 2),
  {},
)
report(
  'source-depth <= 4.2 m',
  all.filter((q) => q.depth <= 4.2),
  {},
)
const degradation = (q) => (Math.abs(q.coastal - q.physical) - Math.abs(q.base - q.physical)) * q.horiz
const worst = [...all]
  .filter((q) => Number.isFinite(q.physical) && degradation(q) > 0.01)
  .sort((a, b) => degradation(b) - degradation(a))
  .slice(0, 5)
console.log(
  'Worst coast-only regressions:',
  JSON.stringify(
    worst.map((q) => ({
      region: q.region,
      x: +q.x.toFixed(2),
      z: +q.z.toFixed(2),
      hour: q.hour,
      depth: +q.depth.toFixed(2),
      baselineErrorMM: mm(Math.abs(q.base - q.physical) * q.horiz),
      correctedErrorMM: mm(Math.abs(q.coastal - q.physical) * q.horiz),
    })),
  ),
)
// A zero endpoint residual can still conceal an earlier physical hit.
const ridge = (t) => 1 - t - Math.max(0, 0.7 - 6 * Math.abs(t - 0.5))
const first = firstHit(ridge, 0.0175, 2)
assert(ridge(1) === 0 && first < 0.5)
console.log(
  'Discontinuous terrain counterexample: old endpoint residual',
  ridge(1),
  'first-hit error',
  mm(1 - first),
  'mm',
)
console.log('Study CPU seconds (not GPU timing):', ((performance.now() - start) / 1000).toFixed(2))
console.log(
  'Modeled cost: single uses one probe per coastal-eligible ray. Weighted and coastal add a second on accepted secants. Upland fallback may use two texture samples per probe.',
)
