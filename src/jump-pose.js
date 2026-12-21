import * as T from 'three'
import { clamp, smooth } from './coast.js'

// Both the skinned soles and physical contacts reach for these points.
// Keep the driven knee forward until ground contact on a running leap.
export function landingZ(p, side) {
  const support = (p.launchSpeed > 0 && p.approach > 0.23 ? p.lead : p.step % 2 ? -1 : 1) === side
  const idle = side * 0.036 - 0.045
  return idle + ((support ? -0.22 : 0.095) - idle) * smooth(0.1, 2.05, Math.hypot(p.vx, p.vz))
}

// Time opposing parts of the body separately. Use ballistic age on the
// way up, then remaining flight time so a low ledge can interrupt the tuck.
export function jumpPose(p, out) {
  const loading = p.launchIn > 0
  if (!loading && !p.airborne && p.landedAgo >= 0.34) {
    out.prepare = 0
    out.load = out.swing = out.drive = out.reach = out.tuck = out.lift = out.roll = 0
    out.grip = out.catch = out.brace = out.flare = out.recover = out.trail = out.air = 0
    return
  }
  const age = loading
    ? -p.launchIn
    : p.airborne
      ? (p.launchSpeed - p.vy) / 9.81
      : p.launchSpeed
        ? 1
        : (p.landingSpeed || 0) / 9.81
  const remaining = loading
    ? 1
    : p.airborne
      ? (p.vy + Math.sqrt(p.vy * p.vy + 19.62 * Math.max(0, p.lift))) / 9.81
      : -p.landedAgo
  const leap = loading || p.launchSpeed > 0
  const launch = loading ? 1 : clamp(p.launchSpeed / 3.1)
  const drop = smooth(0.417, 0.741, age)
  const shape = leap ? launch * (1 - drop * 0.7) : 0.45
  const prep = loading ? 1 - p.launchIn / p.pushTime : 1
  // Close during the push, hold through flight and yield after impact.
  // A step off a ledge needs open hands for balance.
  const release = 1 - smooth(0.014, 0.312, p.landedAgo)
  // Include the early ascent in a running push. Never delay the physics launch.
  const close = smooth(0, Math.max(.158, p.pushTime), age + p.pushTime)
  out.grip = loading
    ? Math.max(close, p.launchSpeed > 0 ? release : 0)
    : p.launchSpeed > 0 ? (p.airborne ? close * (1 - .065 * Math.sin(Math.PI * clamp(age / .62)) ** 2) : release) : 0
  // Lead with the sit-back. The shoulders reverse before the legs leave
  // the ground, then the ankles extend to finish the push through the toes.
  const crouch = smooth(0, 0.46, prep) * (1 - 0.83 * p.approach)
  const rise = clamp((prep - 0.46) / 0.54)
  out.load = loading ? crouch * (1 - rise * rise * (1.5 - 0.5 * rise)) : 0
  out.swing = leap ? crouch * (1 - smooth(-0.59 * p.pushTime, 0.072, age)) : 0
  out.roll =
    launch *
    smooth(-0.38 * p.pushTime, 0.052, age) *
    (1 - smooth(0.052, 0.18, age)) *
    smooth(0, 0.12, remaining)
  const moving = leap
    ? smooth(-0.87 * p.pushTime, 0.112 + p.approach * 0.061, age)
    : smooth(0, 0.16, age)
  out.reach = moving * smooth(-0.312 + 0.125 * p.running, -0.018, remaining)
  out.air = launch * smooth(-0.3 * p.pushTime, 0.1, age) * smooth(0, 0.12, remaining)
  out.lift = shape * smooth(0, 0.178, age) * smooth(0.012, 0.205, remaining)
  out.trail = shape * smooth(0.026, 0.235, age) * smooth(0, 0.162, remaining)
  out.tuck = shape * smooth(0.012, 0.262, age) * smooth(0.066, 0.39, remaining)
  out.drive =
    launch *
    (1 - 0.88 * drop) *
    smooth(-0.72 * p.pushTime, 0.162 + 0.062 * p.approach, age) *
    smooth(-0.046, 0.551, remaining)
  out.recover = (1 - drop) * smooth(0.114, 0.44, age) * smooth(0.014, 0.328, remaining)
  // The chest folds before touchdown and continues through the compression.
  // A straight drop has no launch impulse. Open the arms instead to balance.
  out.flare =
    moving *
    smooth(-0.229, 0.07, remaining) *
    (leap ? 1 - (1 - drop) * smooth(0.082, 0.444, remaining) : 1)
  out.catch = moving * smooth(-0.24, 0.018, remaining) * (1 - smooth(0.023, 0.224, remaining))
  // Anticipate the impact from vertical speed at the current support.
  // Continue the same motion across contact as the legs take the weight.
  const impact = p.airborne ? Math.sqrt(p.vy * p.vy + 19.62 * Math.max(0, p.lift)) : p.landingSpeed
  out.prepare = smooth(1.6, 5.6, impact) * smooth(0.235, 0.045, remaining) *
    smooth(-0.215, -0.016, remaining)
  const absorb = Math.min(1.25, (p.landingSpeed ?? 3.32) / 3.32)
  // A soft initial contact lets the legs load before the torso folds.
  const u = Math.min(1, p.landedAgo / 0.108)
  const cushion = u * u * (3 - 2 * u)
  out.brace =
    absorb * (1 - 0.35 * p.running) * (0.55 * u * (1.5 - 0.5 * u * u) + 0.45 * cushion) * (1 - smooth(0.108, 0.279 + .039 * p.approach, p.landedAgo))
  // A second jump can start while the first is still settling. Keep the
  // residual arm spread and fold, and use the bend already in the knees.
  if (p.landedAgo < 0.34 && (loading || p.airborne)) {
    out.load *= 1 - Math.min(1, out.brace)
    out.swing *= 1 - 0.5 * out.brace
    out.reach = Math.max(out.reach, smooth(-0.312 + 0.125 * p.running, -0.018, -p.landedAgo))
    out.flare = Math.max(out.flare, smooth(-0.229, 0.07, -p.landedAgo))
    out.catch = Math.max(out.catch, smooth(-0.24, 0.018, -p.landedAgo))
  }
}

// Calibrate the shoulder and hinge axes once from the actual mesh. Shoulder
// flexion now sweeps about the ribcage, elbow flexion about the upper arm.
// The wrist trails each reversal and the leading arm softens at apex.
export function armAxes(legs) {
  return legs.map(({ elbow, hand }) => {
    const axis = elbow.position.clone().normalize()
    const radial = hand.position.clone().normalize()
    const x = axis.clone().cross(radial).normalize()
    const basis = new T.Matrix4().makeBasis(x, axis.clone().negate(), x.clone().cross(axis).negate())
    const arm = new T.Quaternion().setFromRotationMatrix(basis).invert()
    return { arm, x, flex: axis.angleTo(radial) }
  })
}
export function jumpArms(legs, neutral = armAxes(legs)) {
  const target = new T.Quaternion()
  const angles = new T.Euler()
  return (p, i, jump, lean, weight) => {
    if (weight <= 0) return
    const { arm, elbow, hand, sign: s } = legs[i]
    const bind = neutral[i]
    const running = p.approach
    const opposite = -s * p.lead
    const swing = jump.drive
    const balance = jump.flare + 0.48 * jump.prepare
    const backswing = jump.swing
    const lag = jump.recover
    // A standing takeoff has a two-arm throw. At speed, the arm beside
    // the high knee sweeps back, then overtakes the knee on contact.
    const trailing = (1 - opposite) * 0.5
    const forward =
      0.11 +
      0.9 * lean -
      0.64 * backswing +
      (1.171 + 0.124 * opposite - running * (0.218 + 2.115 * trailing)) * swing +
      0.125 * lag +
      (0.24 - 0.4 * running * opposite) * balance -
      0.24 * jump.brace + 0.26 * jump.prepare
    const outward = 0.214 + 0.157 * swing + 0.088 * lag + balance * (0.418 + 0.122 * opposite)
    const twist = -s * (0.11 + 0.27 * lag + 0.045 * swing - 0.19 * running * opposite * swing)
    const flexion =
      0.34 +
      0.14 * backswing +
      0.08 * jump.grip +
      (0.515 + (0.455 - 0.279 * trailing) * running) * swing +
      0.312 * lag +
      0.324 * balance
    target.setFromEuler(angles.set(forward, twist, s * outward, 'XZY')).multiply(bind.arm)
    arm.quaternion.slerp(target, weight)
    elbow.quaternion.slerp(target.setFromAxisAngle(bind.x, flexion - bind.flex), weight)
    hand.quaternion.slerp(
      target.setFromEuler(
        angles.set(-0.15 - 0.12 * swing + 0.18 * lag + 0.08 * jump.grip, s * 0.12, s * (0.075 + 0.084 * balance)),
      ),
      weight,
    )
  }
}
