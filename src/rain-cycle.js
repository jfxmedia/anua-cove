import { hourMs, wrapHour } from './day.js'
import { clamp, smooth, rng } from './coast.js'

// The slowly arriving marine air mass also feeds the forest's humidity
// and cloud cover. Dry air may pass at a favourable hour without rain.
export const cloudBand = t => clamp(.48 + .31 * Math.sin(.0093 * t + .38) + .21 * Math.sin(.0227 * t - .8))
export const vapourBand = t => clamp(.55 + .30 * Math.sin(.0061 * t + .84) + .15 * Math.sin(.016 * t - .39))

// Integrate the actual pulse at quarter-second intervals, once per
// passing shower. The two reservoirs dry at different rates. Sampling
// the same history for a late creek visit never depends on frame rate.
function reservoir(rain, capacity, loss) {
  const samples = new Float32Array(360 * 4 + 1)
  for (let i = 1; i < samples.length; i++) {
    const supply = rain(180 + (i - .5) / 4) / capacity
    const previous = samples[i - 1]
    const drain = loss * (.15 + .85 * smooth(0, .14, previous))
    samples[i] = clamp(previous + .25 * (supply - drain))
  }
  return t => {
    if (t <= 180 || t >= 540) return 0
    const index = (t - 180) * 4
    const i = Math.floor(index)
    return samples[i] + (samples[i + 1] - samples[i]) * (index - i)
  }
}

function front(offset, duration, intensity, angle = 1.78, speed = 10, width = 185) {
  // Keep the same reference landmarks for direct study links. Natural
  // fronts advance at different speeds, but water still drains in real
  // simulation seconds after the cloud has passed.
  const phase = t => 253 + (t - 253) / duration
  function rain(t) {
    const u = phase(t)
    if (u <= 270 || u >= 336) return 0
    const rise = .16 * smooth(270, 282, u) + .84 * smooth(280, 298, u)
    const burst = rise * (1 - smooth(306, 336, u))
    const lull = smooth(303, 311, u) * (1 - smooth(311, 320, u))
    return intensity * burst * (1 - .42 * lull)
  }
  function cloud(t) {
    const u = phase(t)
    return Math.sqrt(intensity) * smooth(253, 294, u) * (1 - smooth(317, 357, u))
  }
  function runoff(t) {
    const lag = t - (253 + 47 * duration)
    return intensity * duration * smooth(0, 45, lag) * (1 - smooth(105, 180, lag))
  }
  const dx = Math.cos(angle), dz = Math.sin(angle)
  return { offset, duration, intensity, dx, dz, speed, width, rain, cloud, runoff, leaf: reservoir(rain, 5.5, .031), ground: reservoir(rain, 14, .0085) }
}

// Offline solvers, matched benchmarks and explicit verification retain
// the reference hydrograph on their seekable six-minute clock.
const reference = { ...front(0, 1, 1), preset: true }
let active = reference, draining = false
export function replayWeather() {
  active = reference
  draining = false
}
function local(t) {
  return active === reference ? t - 360 * Math.floor((t - 180) / 360) : t - active.offset
}
// Each site sees the same finite pulse at its own arrival time. The
// creek gauge remains at the origin. Delayed storage travels with the
// footprint so a dry site never inherits the observer's leaf film.
export function rainFront(t) {
  if (!active) return null
  const age = local(t)
  if (age < 180 || age >= 540) return null
  return active
}
export function frontTime(t) { return active ? local(t) : 0 }
function sample(t, x, z, channel) {
  if (!active) return 0
  const { dx, dz, speed, width } = active
  const across = (z * dx - x * dz) / width
  if (Math.abs(across) >= 1) return 0
  const age = local(t)
  const phase = age - (x * dx + z * dz) / speed
  return active[channel](phase) * (1 - smooth(.26, 1, Math.abs(across))) * life(age)
}
function life(age) {
  return smooth(active.preset ? 187 : 253, active.preset ? 213 : 258, age) *
    (1 - smooth(active.preset ? 450 : 491, active.preset ? 480 : 532, age))
}
export const showerAt = (t, x = 0, z = 0) => sample(t, x, z, 'rain')
export const stormCloud = (t, x = 0, z = 0) => sample(t, x, z, 'cloud')
export function runoffAt(t) {
  const fresh = active ? active.runoff(local(t)) : 0
  // The headwaters already hold water when a normal visit opens. Keep
  // the original recession under a clear sky. If an early shower arrives,
  // fill only the spare capacity as the old supply recedes.
  return draining && t < 120 ? fresh + (1 - fresh) * reference.runoff(t + 360) : fresh
}
export const leafLoad = (t, x = 0, z = 0) => sample(t, x, z, 'leaf')
export const groundLoad = (t, x = 0, z = 0) => sample(t, x, z, 'ground')
export const flowFraction = t => .16 + .84 * runoffAt(t)

// Entry links select one instant in a passing storm. No saved override.
export function rainStart(name, fallback) {
  switch (name) {
    case 'approach': return 241
    case 'drizzle': return 275
    case 'medium': return 288
    case 'heavy': return 295
    case 'downpour': return 300
    case 'after': return 340
    default: return fallback
  }
}

function passingCloud(seed, index) {
  const random = rng(Math.imul(index + 1, 0x9e3779b1) ^ Math.imul(seed, 0x85ebca6b))
  const at = index * 480 + 18 + 102 * random()
  return { at, random }
}

function develop({ at, random }, hour) {
  const dawn = smooth(4.5, 5.8, hour) * (1 - smooth(7, 8.2, hour))
  const dusk = smooth(16, 17.1, hour) * (1 - smooth(18.8, 20, hour))
  const supply = .65 * vapourBand(at) + .35 * cloudBand(at)
  // Favor sunshine. Many windows pass with no shower, even by the sea.
  if (random() >= (dawn + dusk) * (.07 + .29 * supply)) return null
  const duration = .31 + .37 * random()
  const intensity = clamp(.16 + .66 * random() + .24 * (supply - .35))
  // Onshore component through the open mouth of the cove, with seeded variation
  // in heading, translation speed and the breadth of the rain core.
  return front(at - 253, duration, intensity, 1.03 + .96 * random(),
    7.5 + 4 * random(), 100 + 90 * random() + 55 * intensity)
}

// One visit owns the weather shared by the walker, water, sound and
// rendering. Decide only when a new cloud arrives. Moving the sky slider
// cannot restart a passing shower, or dry a puddle in a single frame.
export function visitWeather(seed, start, rain) {
  const preset = rainStart(rain, null) !== null || ['approach', 'shower', 'rainforest', 'rainpool', 'leafdrip'].includes(start)
  let opening = preset ? { ...reference } : null
  let slot, cloud, current, last
  return (t, hour, reset = false) => {
    // A game reset (including a new benchmark) leaves the launch pose.
    // Retire its requested weather too, even if both times share a slot.
    if (reset) {
      opening = start = slot = null
    }
    const next = Math.floor(t / 480)
    if (slot !== next || t < last) {
      slot = next
      cloud = passingCloud(seed, slot)
      current = slot === 0 ? opening : null
      if (current || (slot === 0 && start === 'ribbons')) cloud = null
    }
    if (cloud && t >= cloud.at) {
      // A frame or seek can cross the arrival. Evaluate the solar hour
      // at the crossing, independently of the renderer's tick cadence.
      current = develop(cloud, wrapHour(hour - (t - cloud.at) * 1000 / hourMs))
      cloud = null
    }
    last = t
    draining = !opening
    active = current
  }
}
