import { smooth } from './coast.js'
import { turnMotion } from './turn-motion.js'

// A low but still sliding shoe is not a brace. Ease out over the first
// few centimetres of toe clearance, not halfway through swing.
function pressure(leg) {
  return leg.catchUp ? 0 : (1 - leg.lift) * (1 - smooth(0.008, 0.045, leg.kick ?? 0))
}

// Look through a requested cut while velocity is still braking. A cut
// can start halfway through the curve, stop or reverse on either support.
export function turnPose() {
  const pose = { weight: 0, chest: 0, neck: 0, drop: 0 }
  return function follow(p, dt, distance, left, right, pace) {
    if (dt < 0 || dt >= 0.19 || distance > 0.76 || p.climb) {
      pose.weight = pose.chest = pose.neck = pose.drop = 0
      return pose
    }
    if (!dt) return pose
    const intent = p.cutIntent || 0
    const prepare = smooth(1.2, 2.75, Math.abs(intent)) * (1 - smooth(0.04, 0.6, p.pivot ?? 0))
    const weight = p.airborne || p.swimming || p.launchIn || p.autoGrip || p.throwTime < 0.38
      ? 0
      : Math.max(prepare * 0.64, smooth(0.1, 0.9, p.pivot ?? 0)) * p.stride * (1 - p.swimBlend)
    if (!weight && pose.weight < 0.001) {
      pose.weight = pose.chest = pose.neck = pose.drop = 0
      return pose
    }
    const arc = prepare > 0 ? intent : (p.turnRemaining ?? 0)
    const last = turnMotion.length - 1
    const k = Math.max(prepare, last * Math.max(0, 1 - Math.abs(arc) / Math.PI))
    const i = Math.min(last - 1, Math.floor(k))
    const a = turnMotion[i], b = turnMotion[i + 1]
    const t = k - i
    // Ajian faces +Z, Traveler faces -Z. Apply lead in the direction
    // chosen by the walker and distribute it down the local spine.
    const signed = Math.sign(arc) * weight
    const chest = signed * (a[0] + (b[0] - a[0]) * t)
    const head = signed * (a[1] + (b[1] - a[1]) * t)
    // Scale the sprint crouch to the speed left after braking. The
    // outside leg takes most of the load, with less dip on a free foot.
    const stance = arc > 0 ? right : left
    const inside = arc > 0 ? left : right
    const load = Math.max(pressure(stance), 0.32 * pressure(inside)) * smooth(0.15, 2.1, pace)
    const drop = weight * load * (a[2] + (b[2] - a[2]) * t) * 0.085
    const ease = 1 - Math.exp(-24 * dt)
    pose.weight += (weight - pose.weight) * ease
    pose.chest += (chest - pose.chest) * ease
    pose.neck += (head - chest - pose.neck) * ease
    pose.drop += (drop - pose.drop) * ease
    return pose
  }
}
