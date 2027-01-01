// An accelerated storm hydrograph, in simulation seconds. The visit starts
// in the draining phase of an earlier downpour. Independent of render rate,
// sky slider, player position and whether the pool solver was asleep.
const cycle = 360
const phase = t => t - cycle * Math.floor(t / cycle)
function ramp(a, b, t) {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)))
  return x * x * (3 - 2 * x)
}

export function showerAt(t) {
  const u = phase(t)
  if (u <= 270 || u >= 336) return 0
  // A fine leading fringe, a short convective core and a thinning tail.
  const rise = .16 * ramp(270, 282, u) + .84 * ramp(280, 298, u)
  const burst = rise * (1 - ramp(306, 336, u))
  const lull = ramp(303, 311, u) * (1 - ramp(311, 320, u))
  return burst * (1 - .42 * lull)
}

export function runoffAt(t) {
  const u = phase(t)
  // Catchment storage delays and smooths the rain pulse. The source
  // remains full across the loop boundary, then recedes more slowly.
  return u < 200 ? 1 - ramp(45, 120, u) : ramp(300, 345, u)
}

export function flowFraction(t) {
  return .16 + .84 * runoffAt(t)
}

// Optical cover leads the first drops and closes over the short lull.
// Keep this separate from a humid but bright day with scattered clouds.
export function stormCloud(t) {
  const u = phase(t)
  return ramp(253, 294, u) * (1 - ramp(317, 357, u))
}

// Integrate intercepted water on the same accelerated clock as the creek.
// Both reservoirs dry completely before the next pulse. Starting at the
// dry point gives an exact periodic replay even when seeking across t=0.
// The soil index drives storage in local depressions, not a uniform depth.
function reservoir(capacity, loss) {
  const samples = new Float32Array(cycle * 4 + 1)
  for (let i = 1; i < samples.length; i++) {
    const supply = showerAt(180 + (i - .5) / 4) / capacity
    const previous = samples[i - 1]
    const drain = loss * (.15 + .85 * ramp(0, .14, previous))
    samples[i] = Math.min(1, Math.max(0, previous + .25 * (supply - drain)))
  }
  return t => {
    const index = phase(t - 180) * 4
    const i = Math.floor(index)
    return samples[i] + (samples[i + 1] - samples[i]) * (index - i)
  }
}
export const leafLoad = reservoir(5.5, .031)
export const groundLoad = reservoir(14, .0085)

// Entry links select one instant in the live cycle. No separate storm
// timer or persistent weather override when returning to the island.
export function rainStart(name, fallback) {
  switch (name) {
    case 'drizzle': return 275
    case 'medium': return 288
    case 'heavy': return 295
    case 'downpour': return 300
    case 'after': return 340
    default: return fallback
  }
}
