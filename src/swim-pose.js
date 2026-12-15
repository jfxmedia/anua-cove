import * as T from 'three'
import { clamp, smooth } from './coast.js'
import { arms, axis, legs as kick } from './breaststroke.js'

const { sin, cos, PI } = Math
const mix = (a, b, w) => a + (b - a) * w

// Re-rig the bind-space bones as two linked arm frames. A direction
// alone leaves roll undefined, particularly when reaching overhead.
// Carry an elbow flexion plane even while the arm is straight.
export function swimmer(actor, joints, limbs, root) {
  const x = new T.Vector3(),
    y = new T.Vector3(),
    z = new T.Vector3()
  const frame = new T.Matrix4()
  function aim(q, direction, pole) {
    y.copy(direction).normalize()
    x.crossVectors(y, pole).normalize()
    z.crossVectors(x, y)
    return q.setFromRotationMatrix(frame.makeBasis(x, y, z))
  }
  const bind = limbs.map(({ elbow, hand, fingers }) => ({
    humerus: aim(new T.Quaternion(), elbow.position, hand.position).invert(),
    radius: hand.position.clone().normalize(),
    wrist: new T.Quaternion().setFromUnitVectors(
      fingers.position.clone().normalize(),
      hand.position.clone().normalize(),
    ),
  }))
  const upper = new T.Quaternion(),
    parent = new T.Quaternion(),
    lower = new T.Quaternion(),
    target = new T.Quaternion()
  const pivot = new T.Vector3(),
    direction = new T.Vector3(),
    hint = new T.Vector3()
  const angles = new T.Euler()
  const a = new Float64Array(8),
    torso = new Float64Array(4),
    leg = new Float64Array(6)
  const { Hips, Spine, Chest, Neck, Head } = joints
  let weight
  function turn(bone, rx, ry, rz, order = 'XYZ') {
    bone.quaternion.slerp(target.setFromEuler(angles.set(rx, ry, rz, order)), weight)
  }

  return function swimPose(p, bed, time) {
    weight = p.swimBlend
    const t = p.stroke % 1,
      phase = p.swimTime * 2.52
    arms(t, a)
    axis(t, torso)
    kick(t, leg)
    const deep = p.submersion
    const swim = Math.max(smooth(0.21, 1.21, -p.swimTilt), deep)
    const idle = 1 - swim
    const breathe = 1 - deep
    // The eye remains damped while the breastbone lifts on the pull.
    // Use a separate hip anchor and follow the rising bed when treading.
    const tilt = p.swimTilt + torso[0] * swim * breathe
    const tread = 0.652 * cos(tilt) - 0.131 * sin(tilt)
    const dip = mix(torso[3] + 0.18, 0.045, deep)
    const hipY = Math.max(bed + 0.38, p.y - mix(tread, dip, swim))
    const roll = 0.026 * sin(phase - 0.32) * idle + 0.012 * sin(t * 2 * PI) * swim
    actor.rotation.set(tilt * weight, p.heading, roll * weight, 'YXZ')
    pivot.copy(root).applyQuaternion(actor.quaternion)
    actor.position.set(p.x - pivot.x, mix(bed, hipY - pivot.y, weight), p.z - pivot.z)
    Hips.position.lerp(root, weight)
    turn(Hips, idle * (0.05 + 0.03 * cos(phase)), idle * 0.049 * sin(phase), -roll * 0.5)
    const back = mix(0.1, mix(torso[1], 0.08, deep), swim)
    turn(Spine, back * 0.45, 0, 0)
    turn(Chest, back * 0.55, 0.05 * cos(phase) * idle, -roll * 0.55)
    const look = mix(0.15, mix(-tilt - back - 0.19 + torso[2], 0.28, deep), swim) + 0.065 * p.pitch
    turn(Neck, look * 0.43, 0, 0)
    turn(Head, look * 0.57, idle * 0.07 * sin(phase), 0)

    // Follow the local crest at the beard, up to 0.7 m ahead of the
    // buoyancy sample. Evaluate only this chain before the skin pass.
    // Ease into the clearance constraint in the last 4 cm of freeboard.
    if (deep < 1) {
      pivot.set(0, -0.055, -0.12)
      for (let b = Head; b !== actor; b = b.parent) pivot.applyQuaternion(b.quaternion).add(b.position)
      pivot.applyQuaternion(actor.quaternion).add(actor.position)
      const clearance = p.surface(pivot.x, pivot.z, time) + 0.033 - pivot.y
      const k = clamp((clearance + 0.02) / 0.04)
      actor.position.y += (clearance > 0.02 ? clearance : 0.02 * k * k) * breathe
    }

    const slope = -(tilt + PI / 2 + 0.185) * swim * breathe
    const gather = smooth(0.245, 0.37, t) * (1 - smooth(0.44, 0.6, t))
    const tuck = clamp((0.99 - (hipY - bed)) * 2.1)
    for (let i = 0; i < 2; i++) {
      const { sign: s, arm, elbow, hand, clavicle, fingers, tips, thigh, knee, foot, toe } = limbs[i]
      const { humerus, radius, wrist } = bind[i]
      const scull = s * sin(phase),
        float = s * cos(phase)
      const shrug = swim * a[6]
      turn(clavicle, 0, s * (0.105 * shrug - 0.034), s * (0.26 * shrug - 0.045))
      parent
        .copy(Hips.quaternion)
        .multiply(Spine.quaternion)
        .multiply(Chest.quaternion)
        .multiply(clavicle.quaternion)
      // The elbow tracks just below the surface. Pitch the forearm
      // independently so that it catches water before the insweep.
      direction.set(
        s * mix(0.78 + 0.2 * scull, a[0], swim),
        mix(-0.31 - 0.12 * float, a[1], swim),
        mix(-0.51 + 0.1 * float, a[2], swim),
      )
      hint.set(-s * (1 + 0.46 * gather), 0.18 + 0.55 * gather, -0.82 + 0.72 * gather)
      aim(upper, direction, hint).multiply(humerus)
      const pitch = target.setFromEuler(angles.set(slope, 0, 0))
      upper.premultiply(pitch)
      arm.quaternion.slerp(parent.invert().multiply(upper), weight)
      direction.set(
        s * mix(0.23 + 0.4 * scull, a[3], swim),
        mix(-0.19 + 0.13 * float, a[4], swim),
        mix(-0.92, a[5], swim),
      )
      direction.normalize().applyQuaternion(pitch).applyQuaternion(upper.invert())
      lower.setFromUnitVectors(radius, direction)
      elbow.quaternion.slerp(lower, weight)
      target.setFromAxisAngle(radius, s * (swim * a[7] + idle * 0.25 * float)).multiply(wrist)
      hand.quaternion.slerp(target, weight)
      turn(fingers, 0.03, s * 0.05, -s * 0.06)
      turn(tips, 0.02, s * 0.04, -s * 0.04)

      // Fold both heels, expose the soles, then close. Treading keeps
      // the slower alternating scull and folds the feet over a rising bed.
      turn(
        thigh,
        mix(0.51 + 0.24 * scull + tuck * 0.34, leg[0], swim),
        s * mix(0.08, leg[2], swim),
        s * mix(0.24 + 0.09 * float, leg[1], swim),
        'ZXY',
      )
      turn(knee, -mix(0.92 + 0.32 * sin(phase - 0.69) * s + tuck * 0.57, leg[3], swim), 0, 0)
      turn(foot, mix(-0.53 + 0.18 * scull, leg[4], swim), -s * mix(0.24, leg[5], swim), s * 0.045, 'YXZ')
      turn(toe, 0.11 * swim * leg[5], 0, 0)
    }
  }
}
