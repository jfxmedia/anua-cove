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
  const burst = ramp(270, 298, u) * (1 - ramp(306, 336, u))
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
