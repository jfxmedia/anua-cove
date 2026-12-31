// The sea drives the submerged edges. Inside, even the largest wave has
// to carry its water through the same cell faces as a draining puddle.
import { clamp, smooth } from './coast.js'
import { cachedSample, waveArrival, seaLevel, tide } from './surf.js'

const { min, max, sqrt } = Math
const g = 9.81

// Arrival time increases landward on every coast. A signed gradient
// also handles shores facing east or north. Use a wider stencil on the
// coarser island chart to avoid picking up its quantisation noise.
function direction(x, z, coeff, dx) {
  if (!coeff) return { nx: 0, nz: 1 }
  const ax = waveArrival(x + dx, z) - coeff[10]
  const az = waveArrival(x, z + dx) - coeff[10]
  const length = sqrt(ax * ax + az * az)
  return length > 1e-5 ? { nx: ax / length, nz: az / length } : { nx: 0, nz: 0 }
}

export function seaInlet(i, x, z, coeff, bounds, dx, dt, bed, previous) {
  const { left, south, width, span, feather } = bounds
  const margin = min(x - left, left + width - x, z - south, south + span - z)
  const wet = 1 - smooth(-0.15, -0.04, bed)
  const drive = (1 - smooth(0, feather, margin)) * wet
  if (!drive) return
  const { nx, nz } = previous || direction(x, z, coeff, bounds.roaming ? 0.25 : dx)
  return {
    i,
    x,
    z,
    coeff,
    nx,
    nz,
    rest: sqrt(g * max(0, -bed)),
    relax: 1 - Math.exp(-dt * 32 * drive ** 2),
  }
}

// The incident crest steepens and sheds energy as it crosses the outer
// shoal. Limit the height that survives into the depth-averaged bore
// relative to resting depth. Avoid injecting a deep-water set into an
// almost dry side cell. Drawdown still drains through the entire mouth.
function shoaling(level, h) {
  const onset = 0.35 * h
  if (level <= onset) return level
  const excess = level - onset
  // Approach a depth-limited breaker height of 0.78 h continuously.
  const ratio = excess / (0.43 * h)
  return onset + excess / sqrt(1 + ratio * ratio)
}

// A positive bore must carry both the water and the momentum of the
// moving jump. Across depths h0 -> h, the shallow-water jump conditions
// give u² = g (h - h0)² (1/h + 1/h0) / 2. An ebb is an expansion fan,
// with u = 2(c - c0). The two branches have the same slope at rest.
function inletVelocity(h, h0, rest) {
  if (h > h0) return min(2.15, (h - h0) * sqrt(0.5 * g * (1 / h + 1 / h0)))
  return max(-1.6, 2 * (sqrt(g * h) - rest))
}

// Relax momentum per unit area so a nearly dry edge can't impart the
// velocity of a deep wave to the film.
export function driveSea(pool, t) {
  const { depth, u, v, bed, c } = pool.model
  const batch = pool.bulkHeights?.(t)
  let k = 0,
    change = 0
  for (const { i, x, z, coeff, nx, nz, rest, relax } of pool.mouth) {
    const level = batch ? batch[k++] : coeff ? seaLevel(coeff, t) : tide(x, z, t)
    const target = max(0, shoaling(level, -bed[i]) - bed[i])
    const speed = inletVelocity(target, -bed[i], rest)
    const dh = relax * (target - depth[i])
    const h = (depth[i] += dh)
    change += dh
    if (h < 1e-6) {
      u[i] = v[i] = c[i] = 0
      continue
    }
    const f = (relax * target) / h
    u[i] += (nx * speed - u[i]) * f
    v[i] += (nz * speed - v[i]) * f
    c[i] *= 1 - f
  }
  pool.stats.exchange += change * pool.dx ** 2
}

// Start a continuous sea across the submerged shelf on the first step,
// without placing a wave on dry sand. Include the fill in the mass budget.
export function startSea(pool, t, cell) {
  const { depth, u, v, bed } = pool.model
  const { left, south, roaming } = pool.bounds
  const end = cell === undefined ? depth.length : cell + 1
  let change = 0
  for (let i = cell ?? 0; i < end; i++) {
    const h = -bed[i]
    if (h <= 0) continue
    const x = left + ((i % pool.w) + 0.5) * pool.dx
    const z = south + (Math.floor(i / pool.w) + 0.5) * pool.dx
    // A scrolling grid already sampled the incident wave and direction
    // at most submerged cells entering along the new boundary.
    const inlet = pool.inlets?.[i]
    const coeff = inlet ? inlet.coeff : cachedSample(x, z)
    const level = (coeff ? seaLevel(coeff, t) : tide(x, z, t)) * smooth(0, 0.12, h)
    const d = max(0, h + shoaling(level, h))
    change += d - depth[i]
    depth[i] = pool.previousDepth[i] = d
    const speed = inletVelocity(d, h, sqrt(g * h))
    const { nx, nz } = inlet || direction(x, z, coeff, roaming ? 0.25 : pool.dx)
    u[i] = nx * speed
    v[i] = nz * speed
  }
  pool.stats.exchange += change * pool.dx ** 2
}

// Estimate the water ahead of a rising front over its last few steps.
// A taller, faster bore can collapse further out. Ordinary rollers stay
// clear until there is very little water supporting the face.
export function shallowBreak(depth, rise) {
  const ahead = depth - clamp(0.075 * rise, 0, 0.07)
  return 1 - smooth(0.066, 0.157, ahead)
}

// Both sides must supply water. The harmonic mean still limits entrainment
// by the weaker flow, but a fast bore can break against a slower backwash.
export function opposedSpeed(a, b) {
  return a > 0 && b > 0 ? (2 * a * b) / (a + b) : 0
}

// Balance h*(v - drift)^2 on each side of the moving collision line.
// This is the advection of the spray, independent of its speed of ejection.
export function meetingDrift(a, b, leftDepth, rightDepth) {
  const l = sqrt(leftDepth),
    r = sqrt(rightDepth)
  return (a * l + b * r) / (l + r)
}

// Adjacent probes may see the same pocket from different simulation grids.
export const pocketSpacing2 = 0.34 ** 2

export const pocketLimit = 4

function adjacent(x, z, hit) {
  return (x - hit.x) ** 2 + (z - hit.z) ** 2 < pocketSpacing2
}

// A stronger probe can bridge two otherwise independent pockets. Check
// every neighbour before moving any. The survey recycles its markers;
// basin strikes instead survive for the whole spray catch-up window.
export function selectPocket(events, x, z, power, spares) {
  let slot = -1,
    weakest = 0,
    bridge = false
  for (let j = 0; j < events.length; j++) {
    const e = events[j]
    if (adjacent(x, z, e)) {
      if (power <= e.power) return -1
      if (slot === -1) slot = j
      else bridge = true
    }
    if (e.power < events[weakest].power) weakest = j
  }
  if (slot === -1) {
    if (events.length < pocketLimit) return events.length
    return power > events[weakest].power ? weakest : -1
  }
  if (bridge) {
    let end = slot + 1
    for (let j = end; j < events.length; j++) {
      if (adjacent(x, z, events[j])) spares?.push(events[j])
      else events[end++] = events[j]
    }
    events.length = end
  }
  return slot
}

// Diagnose a spilling bore from a rising, convex surface with a steep
// forward slope. Scale speed by local gravity-wave speed. An exposed
// bank may be steep but its dry cells cannot form a crest.
export function measureSurf(pool) {
  const { model, w, dx, crest, rise, breaking, mean, dt, waterline, front } = pool
  const { depth, u, v, head, bed, n } = model
  for (let i = w + 1; i < n - w - 1; i++) {
    const d = depth[i]
    if (d <= 0.0005 || i % w === 0 || i % w === w - 1 || bed[i] > pool.base[i] + 0.012) {
      crest[i] = rise[i] = breaking[i] = 0
      continue
    }
    if (d < 0.006) {
      // The mesh sinks into dry sand to hide empty cells. Differentiate
      // the physical surface instead, fading out at the visible contact.
      const film = smooth(0.0005, 0.006, d)
      const surface = bed[i] + d
      rise[i] = (film * (surface - head[i])) / dt
      crest[i] = film * max(0, surface - max(bed[i], mean[i]))
      breaking[i] = 0
      continue
    }
    const eta = waterline[i]
    const height = (crest[i] = max(0, eta - max(bed[i], mean[i])))
    const rate = (rise[i] = (eta - head[i]) / dt)
    breaking[i] = 0
    // Keep rise and crest even when the local sheet cannot break.
    // Only the remaining cells need the neighbouring water levels.
    if (height < 0.008 || rate <= -0.12 || d <= 0.008) continue
    const relativeHeight = height / d
    if (relativeHeight <= 0.12) continue
    const l = waterline[i - 1],
      r = waterline[i + 1]
    const a = waterline[i - w],
      b = waterline[i + w]
    const sx = (l - r) / (2 * dx),
      sz = (a - b) / (2 * dx)
    // The crest follows the impact at its foot. Look one wet cell
    // down the steepest face so the two can meet on an oblique beach.
    const step = Math.abs(sx) > Math.abs(sz) ? Math.sign(sx) : w * Math.sign(sz)
    const contact = max(front[i], depth[i + step] > 0.006 ? front[i + step] : 0)
    if (contact <= 0.015) continue
    const slope = sqrt(sx * sx + sz * sz)
    const forward = (sx * u[i] + sz * v[i]) / max(0.018, slope)
    const loading = forward / sqrt(g * d)
    const convex = (4 * eta - l - r - a - b) / dx
    const lip = smooth(0.015, 0.24, slope) * (0.38 + 0.62 * smooth(-0.025, 0.092, convex))
    const steep = smooth(0.12, 0.45, relativeHeight)
    breaking[i] =
      smooth(0.008, 0.036, d) *
      smooth(-0.12, 0.1, rate) *
      smooth(0.035, 0.33, loading) *
      steep *
      lip *
      smooth(0.015, 0.46, contact)
  }
}
