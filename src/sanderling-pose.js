import { Vector3 } from 'three'
import { clamp, smooth } from './coast.js'
import { strideLength } from './sanderling-gait.js'
import { flush, swing } from './sanderling-action.js'

const tau = 2 * Math.PI
const mix = (a, b, w) => a + w * (b - a)
const cycle = (x) => x - Math.floor(x)
const up = new Vector3(0, 1, 0)
const neckAxis = new Vector3()

// The swing ends at the forward reach, then the planted ankle moves
// backwards in body space by exactly the distance travelled. The stance
// becomes shorter in a dash. The toe rolls back before the foot passes
// under the belly, then reaches forward just above the sand.
function legPose(leg, b, bed, sin, cos, phase, move, hip, ground, balance) {
  const { s, thigh, shin, foot } = leg
  const step = cycle(phase + (s > 0 ? 0.5 : 0))
  const stride = strideLength(b.speed)
  const span = 0.056 + 0.014 * smooth(0.4, 1.85, b.speed)
  const stance = span / stride
  let reach = 0.5 * span - step * stride, lift = 0, pitch = 0
  if (step > stance) {
    const frame = (step - stance) / (1 - stance) * (swing.length - 1)
    const i = Math.min(swing.length - 2, Math.floor(frame))
    const a = swing[i], c = swing[i + 1], w = frame - i
    reach = mix(a[0], c[0], w) * 0.0001 * span / 0.056
    lift = mix(a[1], c[1], w) * 0.0001 * move
    pitch = mix(a[2], c[2], w) * 0.001 * move
  }
  reach = mix(0.004 * s, reach, move)
  const z = 0.004 + reach, x = 0.011 * s
  let height = 0, roll = 0
  const tuck = smooth(0.06, 0.85, b.flight)
  if (tuck < 1) {
    // Fit the stance to the local tangent plane, including the forward
    // toe. The ankle can move up the beach while the opposite foot plants.
    const ax = b.x + sin * z + cos * x, az = b.z + cos * z - sin * x
    height = bed(ax, az) - ground
    const slope = (bed(ax + sin * 0.0195, az + cos * 0.0195) - ground - height) / 0.0195
    roll = Math.atan(clamp((height - z * slope) / x, -0.35, 0.35))
    pitch -= Math.atan(slope) * (1 - smooth(0, 0.012, lift))
    // Even a half stride from a standing start has to clear the uphill tip.
    const sp = Math.sin(pitch), cp = Math.cos(pitch)
    lift = Math.max(lift, 0.0195 * (sp + slope * cp) + 0.002 * (cp - slope * sp - 1))
    roll *= 1 - tuck
  }
  // The thigh pivots inside the feathers. Solve the backwards hock at
  // the measured segment lengths. Keep the foot level through the bend.
  const upper = 0.031, lower = 0.026
  // Fold the lifted foot into the belly, toes angled up. Solve
  // the bearing foot on its original slope through the entire transfer.
  const fold = s === b.raised ? smooth(0.27, 1, balance) * (1 - tuck) : 0
  thigh.position.x = x - 0.009 * s * fold
  const dz = mix(mix(reach * 0.78, -0.016, fold), -0.053, tuck)
  const goal = mix(mix(height + 0.002 + lift, hip, fold), hip - 0.008, tuck)
  const drop = Math.min(hip - goal, Math.sqrt((upper + lower) ** 2 - dz * dz))
  thigh.position.y = goal + drop
  thigh.position.z = 0.004 + reach * 0.22
  const r = Math.hypot(drop, dz)
  const a = Math.atan2(-dz, drop) + Math.acos(clamp((upper ** 2 + r ** 2 - lower ** 2) / (2 * upper * r), -1, 1))
  const bend = -Math.acos(clamp((r ** 2 - upper ** 2 - lower ** 2) / (2 * upper * lower), -1, 1))
  thigh.rotation.x = a
  shin.rotation.x = bend
  foot.rotation.set(mix(mix(pitch, -0.68, fold), 2.95, tuck) - a - bend, 0, roll)
}

function wingPose(wings, phase, open, bank, air) {
  const frame = cycle(phase / tau) * flush.length
  const i = Math.floor(frame)
  const a = flush[i], c = flush[(i + 1) % flush.length]
  const sample = k => mix(a[k], c[k], frame - i) * 0.001
  // Raise the elbow before extending the primaries. The first and last
  // downstrokes sit higher to clear the sloping beach.
  const unfold = smooth(0.18, 0.98, open)
  const correct = 1 - smooth(0.015, 0.145, air)
  for (const { s, shoulder, hand, fold } of wings) {
    const elevation = sample(2) * (1 - 0.68 * correct) + 0.27 * correct - s * bank * correct
    fold(open)
    shoulder.rotation.set(
      sample(0) * unfold, s * mix(1.36, sample(1), unfold),
      s * mix(-1.32, elevation, smooth(0, 0.45, open)), 'ZYX',
    )
    hand.rotation.set(sample(3) * unfold, s * sample(4) * unfold, s * sample(5) * unfold, 'ZYX')
  }
}

// A frame is a pure function of the fixed-step bird state and bed. Repeated
// renders while inspecting a paused bird cannot advance any joint.
export function poseSanderling(rig, b, t, bed) {
  const { root, body, head, tail, neck } = rig
  const air = b.flight
  const reach = b.probe * (1 - air)
  const move = smooth(0, 0.20, b.speed) * (1 - air)
  const sprint = smooth(0.32, 1.55, b.speed)
  const phase = b.stridePhase ?? b.travel / 0.112
  const step = cycle(phase * 2)
  const sin = Math.sin(b.yaw), cos = Math.cos(b.yaw)
  const breath = Math.sin(t * 5.2 + 2.7 * b.id) * (1 - move) * (1 - air)
  const balance = (b.balance ?? 0) * (1 - air)
  const rest = smooth(0, 0.88, balance)
  const shift = -0.0105 * (b.raised ?? 1) * rest
  const sleep = smooth(0, 1, b.sleep ?? 0) * (1 - air)
  const bob = Math.sin(step * tau) * move
  const duck = 0.013 * reach + 0.004 * move - 0.0018 * b.alert * (1 - air)
  const bank = air * b.bank
  root.position.set(b.x, b.y, b.z)
  root.rotation.y = b.yaw
  body.position.set(
    shift, 0.070 - 0.004 * rest - duck - 0.0024 * bob + 0.00065 * breath + 0.002 * air * Math.sin(b.wingPhase),
    0.006 * reach + 0.002 * move,
  )
  body.rotation.set(
    -0.095 + 0.17 * move + 0.45 * reach - 0.07 * b.alert + 0.055 * air + 0.017 * bob,
    0.03 * move * Math.cos(phase * tau), bank + 0.022 * move * Math.sin(phase * tau),
  )
  tail.rotation.set(0.095 + 0.015 * breath + 0.055 * bob + 0.12 * reach, -0.42 * bank, 0)
  const hip = body.position.y - 0.021
  const ground = air ? bed(b.x, b.z) : b.y
  for (const leg of rig.legs) legPose(leg, b, bed, sin, cos, phase, move, hip, ground, balance)
  wingPose(rig.wings, b.wingPhase, air, bank, b.y - ground)

  // Hold and thrust as the body passes under the head. Flatten this
  // movement at running pace. A successful capture gets a short chin lift.
  const hold = (smooth(0.48, 0.94, step) - step) * 0.033 * (1 - sprint) * move
  const turn = b.look * (1 - reach) * (1 - 0.7 * air)
  const pitch = mix(0.21 - 0.13 * b.alert - 0.45 * b.swallow + 0.04 * move, b.deep ? 1.42 : 1.19, reach)
  head.rotation.set(pitch, turn, -0.16 * turn + 0.2 * bank, 'YXZ')
  head.position.set(
    shift + 0.008 * Math.sin(turn),
    0.102 - 0.004 * rest - 0.009 * move + 0.009 * b.alert + 0.003 * b.swallow + 0.0004 * breath - 0.015 * air,
    0.045 + hold + 0.009 * move + 0.016 * air,
  )
  if (sleep > 0) {
    // Lift and turn over the shoulder before settling the bill into
    // the scapular feathers. Keep the neck attached through the turn.
    const side = b.raised ?? 1
    const arc = Math.sin(Math.PI * sleep)
    head.rotation.set(mix(pitch, 0.5, sleep) - 0.34 * arc,
      mix(turn, side * 2.9, sleep), mix(-0.16 * turn, -0.14 * side, sleep), 'YXZ')
    head.position.set(mix(head.position.x, shift + side * 0.005, sleep) + side * 0.009 * arc,
      mix(head.position.y, 0.105 + 0.00065 * breath, sleep) + 0.009 * arc,
      mix(head.position.z, 0.016, sleep))
  }
  if (reach > 0) {
    // Upper bill tip is (0, -6, 42) mm from the skull pivot. A peck
    // touches the surface, a probe enters nine millimetres of sediment.
    const depth = bed(b.x + 0.08 * sin, b.z + 0.08 * cos) - b.y - (b.deep ? 0.009 : 0)
    const sy = Math.sin(pitch), cy = Math.cos(pitch)
    head.position.y = mix(head.position.y, depth + 0.006 * cy + 0.042 * sy, reach)
    head.position.z = mix(head.position.z, 0.08 + 0.006 * sy - 0.042 * cy, reach)
  }
  neck.position.set(0, 0.009, 0.025).applyQuaternion(body.quaternion).add(body.position)
  neckAxis.subVectors(head.position, neck.position)
  neck.scale.y = neckAxis.length() / 0.04
  neck.quaternion.setFromUnitVectors(up, neckAxis.normalize())
  rig.blink(Math.max(b.blink, smooth(0.48, 0.94, sleep)))
}
