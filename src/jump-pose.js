import { clamp, smooth } from './coast.js'

// Both the foot placement solver and physical footprints land here.
// In motion the next support foot reaches out in front of the hips.
// At rest both feet return to their relaxed stance with no extra step.
export function landingZ(p, side) {
  const support = (p.step % 2 ? -1 : 1) === side
  const idle = side * 0.036 - 0.045
  return idle + ((support ? -0.178 : 0.075) - idle) * smooth(0.1, 2.05, Math.hypot(p.vx, p.vz))
}

// Time two different halves of a leap. Velocity tells us how long since
// release. Height and velocity predict when the soles will meet the local
// ground, including early contacts uphill and extra air time downhill.
export function jumpPose(p, out) {
  const loading = p.launchIn > 0
  if (!p.pushTime || (!loading && !p.airborne && p.landedAgo >= 0.26)) {
    out.load = out.swing = out.drive = out.reach = out.tuck = out.lift = out.roll = 0
    return
  }
  const age = loading ? -p.launchIn : p.airborne ? (p.launchSpeed - p.vy) / 9.81 : 1
  const remaining = loading
    ? 1
    : p.airborne
      ? (p.vy + Math.sqrt(p.vy * p.vy + 19.62 * p.lift)) / 9.81
      : -p.landedAgo
  const peak = -0.51 * p.pushTime
  // A runner can use the existing bent knee. A standing jump loads both.
  // Quadratic-to-cubic extension reaches launch speed at toe-off.
  // The arm backswing trails the hips by a few frames.
  const compression = smooth(-p.pushTime, peak, age) * (1 - 0.63 * p.approach)
  const rise = clamp(1 - age / peak)
  out.load = compression * (1 - rise * rise * (1.5 - 0.5 * rise))
  out.swing = compression * (1 - smooth(peak, 0.039, age))
  out.roll = smooth(peak, 0.062, age) * (1 - smooth(0.062, 0.21, age)) * smooth(0, 0.12, remaining)
  out.lift = smooth(0, 0.145, age) * smooth(0, 0.215, remaining)
  out.tuck = smooth(0.034, 0.263, age) * smooth(0.008, 0.305, remaining)
  out.drive = smooth(peak, 0.199, age) * smooth(-0.052, 0.515, remaining)
  // Arms keep moving through the instant of impact. Ease the shoulders
  // back into stride after the legs have taken the weight.
  out.reach = smooth(peak, 0.128, age) * smooth(-0.26, -0.008, remaining)
}
