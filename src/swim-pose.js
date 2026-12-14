import * as T from 'three'
import { clamp, smooth } from './coast.js'
const { sin, cos, PI } = Math
// Yaw followed by pitch about the hips. Joint targets are directions in
// torso space. The forearm is solved relative to the new upper-arm frame.
export function swimmer(actor, joints, legs, root) {
  const direction = new T.Vector3(),
    upper = new T.Quaternion(),
    lower = new T.Quaternion(),
    target = new T.Quaternion()
  const rotation = new T.Euler(),
    pivot = new T.Vector3()
  const bind = legs.map(({ elbow, hand }) => [
    elbow.position.clone().normalize(),
    hand.position.clone().normalize(),
  ])
  const { Hips, Chest, Head } = joints
  const turn = (bone, x, y, z, w) => bone.quaternion.slerp(target.setFromEuler(rotation.set(x, y, z)), w)
  return function swimPose(p, bed) {
    const mix = p.swimBlend
    if (!mix) return
    const phase = (p.stroke % 1) * 2 * PI,
      pace = p.effort,
      submerged = smooth(-0.04, 0.39, p.waterY - p.y)
    const travel = Math.max(pace, submerged * 0.93),
      tilt = p.swimTilt * mix
    const roll = 0.042 * sin(phase) * travel
    actor.rotation.set(tilt, p.heading, roll, 'YXZ')
    const drop = 0.652 * cos(tilt) - 0.131 * sin(tilt) + 0.036 * pace
    // Keep feet folded under the hips while treading in chest-deep water.
    const hipY = Math.max(bed + 0.38, p.y - drop)
    pivot.copy(root).applyQuaternion(actor.quaternion)
    actor.position.set(p.x - pivot.x, bed + mix * (hipY - pivot.y - bed), p.z - pivot.z)
    Hips.position.lerp(root, mix)
    turn(Hips, 0.06 * travel + 0.042 * cos(phase), 0.042 * sin(phase), -0.03 * sin(phase), mix)
    turn(Chest, 0.08 + 0.12 * pace + 0.108 * sin(phase - 0.4), 0.066 * cos(phase), -0.42 * roll, mix)
    turn(Head, -tilt * (0.72 - 0.38 * submerged) - 0.11 + 0.23 * p.pitch, 0.09 * sin(phase), -roll, mix)
    const sweep = 0.5 - 0.5 * cos(phase),
      reach = 1 - sweep
    const recover = smooth(0.42, 0.86, p.stroke % 1) * (1 - smooth(0.86, 1, p.stroke % 1))
    for (let i = 0; i < 2; i++) {
      const { sign, arm, elbow, hand, thigh, knee, foot } = legs[i]
      const step = phase + i * PI,
        scull = sin(step),
        fan = sin(phase * 0.5) ** 2
      const paddle = 0.46 + 0.32 * scull
      const side = travel * (0.22 + 0.86 * fan - 0.57 * recover) + (1 - travel) * (0.72 + 0.22 * scull)
      const extend = travel * (1.19 * reach - 0.32 * sweep) - (1 - travel) * (0.31 + 0.18 * cos(step))
      const press = -travel * (0.24 + 0.54 * sweep) - (1 - travel) * paddle
      upper.setFromUnitVectors(bind[i][0], direction.set(sign * side, extend, press).normalize())
      arm.quaternion.slerp(upper, mix)
      direction
        .set(
          sign * (travel * (0.17 - 0.86 * fan) + (1 - travel) * (0.29 - 0.33 * scull)),
          travel * (0.95 * reach - 0.64 * sweep + 0.51 * recover) - (1 - travel) * 0.43,
          -travel * (0.22 + 0.7 * sweep) - (1 - travel) * (0.86 + 0.21 * cos(step)),
        )
        .normalize()
      lower.setFromUnitVectors(bind[i][1], direction)
      lower.premultiply(upper.invert())
      elbow.quaternion.slerp(lower, mix)
      turn(hand, 0.08 + 0.21 * cos(step), sign * 0.13, sign * 0.08, mix)
      const kick = sin(2 * phase + i * PI),
        tuck = clamp((0.99 - (hipY - bed)) * 2.1) * (1 - travel)
      turn(
        thigh,
        (1 - travel) * (0.49 + 0.25 * sin(step) + tuck * 0.34) + travel * (0.092 + 0.178 * kick),
        sign * 0.08,
        sign * (0.128 + 0.15 * (1 - travel)),
        mix,
      )
      turn(
        knee,
        -(
          (1 - travel) * (0.84 + 0.32 * sin(step - 0.69) + tuck * 0.57) +
          travel * (0.25 + 0.195 * sin(2 * phase + i * PI - 0.91))
        ),
        0,
        0,
        mix,
      )
      turn(foot, -0.51 - 0.45 * travel + 0.13 * kick, sign * 0.08, sign * 0.055, mix)
    }
  }
}
