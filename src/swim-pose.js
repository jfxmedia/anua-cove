import * as T from 'three'
import { strokeClips } from './stroke-clips.js'
import { clamp, smooth } from './coast.js'
import { arms, axis, legs as kick } from './breaststroke.js'

const { sin, cos, PI } = Math
const mix = (a, b, w) => a + (b - a) * w

// Re-rig the bind-space bones as two linked arm frames. A direction
// alone leaves roll undefined, particularly when reaching overhead.
// Carry an elbow flexion plane even while the arm is straight.
export function swimmer(actor, joints, limbs, root, clips) {
  const sample = strokeClips(joints, clips)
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
  const down = new T.Vector3(0, -1, 0)
  const bind = limbs.map(({ elbow, hand, fingers, upper, lower }) => ({
    femur: new T.Quaternion().setFromUnitVectors(upper, down),
    tibia: new T.Quaternion().setFromUnitVectors(lower, down),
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
    forearm = new T.Vector3(),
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

  return function swimPose(p, bed, time, turnRate = 0) {
    weight = smooth(0, 1, p.swimBlend)
    const t = p.stroke % 1,
      phase = p.swimTime * 2.52
    axis(t, torso)
    const deep = p.submersion
    const swim = Math.max(smooth(0.21, 1.21, -p.swimTilt), deep)
    // Releasing movement underwater settles into a long, balanced
    // float with small sculling corrections instead of a stationary kick.
    const drift = deep * (1 - smooth(0.04, 0.58, p.effort))
    const idle = 1 - swim
    const strength = sample ? smooth(0.58, 0.995, swim * weight) * (1 - drift) : 0
    if (strength < 1) {
      arms(t, a)
      kick(t, leg)
    }
    if (drift > 0) {
      a[0] = mix(a[0], 0.36 + 0.11 * sin(phase), drift)
      a[1] = mix(a[1], 0.9, drift)
      a[2] = mix(a[2], -0.18, drift)
      a[3] = mix(a[3], -0.056 + 0.32 * sin(phase - 0.52), drift)
      a[4] = mix(a[4], 0.94, drift)
      a[5] = mix(a[5], -0.26 + 0.11 * cos(phase), drift)
      a[6] = mix(a[6], 0.69, drift)
      a[7] = mix(a[7], 0.25 * cos(phase - 0.29), drift)
      leg[0] = mix(leg[0], 0.125 + 0.037 * cos(phase), drift)
      leg[1] = mix(leg[1], 0.149, drift)
      leg[2] = mix(leg[2], -0.201 - 0.055 * cos(phase), drift)
      leg[3] = mix(leg[3], 0.175, drift)
      leg[4] = mix(leg[4], -0.93 + 0.1 * sin(phase), drift)
      leg[5] = mix(leg[5], 0.16, drift)
    }
    const breathe = 1 - deep
    // The eye remains damped while the breastbone lifts on the pull.
    // Use a separate hip anchor and follow the rising bed when treading.
    // Below the surface, the pelvis dips as the chest rises. The spine
    // then unrolls as the hands reach, ahead of the outward kick.
    const wave = (torso[1] - 0.305) * (1 - drift)
    const tilt = p.swimTilt + swim * mix(torso[0], 0.18 * wave + 0.021 * sin(phase) * drift, deep)
    const tread = 0.652 * cos(tilt) - 0.131 * sin(tilt)
    const dip = mix(
      torso[3] + 0.18,
      0.04 + (torso[3] - 0.157) * (1 - drift) + 0.012 * cos(phase) * drift,
      deep,
    )
    // Let the camera rise to standing height independently on exit.
    // Rotate around the pelvis even during the partial blend.
    const floatEye = Math.min(p.y, p.waterY + 0.3)
    const hipY = Math.max(bed + 0.38, floatEye - mix(tread, dip, swim))
    const roll = 0.026 * sin(phase - 0.32) * idle + 0.012 * sin(t * 2 * PI) * swim
    actor.rotation.set(tilt * weight, p.heading, roll * weight, 'YXZ')
    // Bank about the swimmer's long axis. The head leads the turn and
    // the hips trail. Fade steering as the feet drop into a tread.
    const steer = clamp(turnRate / 3.6, -1, 1) * swim * p.effort
    actor.rotateY(-0.24 * steer * weight)
    pivot.copy(root).applyQuaternion(actor.quaternion)
    actor.position.set(p.x - pivot.x, mix(bed + root.y + (p.entryLift || 0), hipY, weight) - pivot.y, p.z - pivot.z)
    Hips.position.lerp(root, weight)
    turn(Hips, idle * (0.05 + 0.03 * cos(phase)), idle * 0.049 * sin(phase), -roll * 0.5 - 0.09 * steer)
    const back = mix(0.1, mix(torso[1], 0.042 + 0.56 * wave, deep), swim)
    turn(Spine, back * 0.45, 0, 0)
    turn(Chest, back * 0.55, 0.05 * cos(phase) * idle, -roll * 0.55 + 0.18 * steer)
    const look =
      mix(
        0.15,
        mix(-tilt - back - 0.19 + torso[2], 0.224 + 0.53 * wave + 0.04 * cos(phase) * drift, deep),
        swim,
      ) +
      0.065 * p.pitch
    turn(Neck, look * 0.43, 0, 0)
    turn(Head, look * 0.57, idle * 0.07 * sin(phase), 0.24 * steer)

    // Follow the local crest at the beard, up to 0.7 m ahead of the
    // buoyancy sample. Evaluate only this chain before the skin pass.
    // Ease into the clearance constraint in the last 4 cm of freeboard.
    if (deep < 1) {
      pivot.set(0, -0.055, -0.12)
      for (let b = Head; b !== actor; b = b.parent) pivot.applyQuaternion(b.quaternion).add(b.position)
      pivot.applyQuaternion(actor.quaternion).add(actor.position)
      const clearance = p.surface(pivot.x, pivot.z, time) + 0.033 - pivot.y
      const k = clamp((clearance + 0.02) / 0.04)
      // Gradually introduce freeboard as the suspended pose becomes
      // a swimmer. Correcting it at full strength on frame one pops
      // the hips and all the limbs above their actual water entry.
      actor.position.y += (clearance > 0.02 ? clearance : 0.02 * k * k) * breathe * (p.hangRelease ? weight : 1)
    }

    // Cruise uses only the Blender limb tracks. Keep the analytic solve for
    // wading, sculling, transitions and builds without the optional clips.
    if (strength === 1) {
      sample(t, deep, 1)
      steerStroke(steer, t, weight)
      return
    }
    const slope = -(tilt + PI / 2 + 0.185) * swim * breathe
    const gather = smooth(0.23, 0.41, t) * (1 - smooth(0.53, 0.79, t))
    const tuck = clamp((0.99 - (hipY - bed)) * 2.1)
    for (let i = 0; i < 2; i++) {
      const { sign: s, arm, elbow, hand, clavicle, thigh, knee, foot, toe } = limbs[i]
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
      forearm
        .set(
          s * mix(0.23 + 0.4 * scull, a[3], swim),
          mix(-0.19 + 0.13 * float, a[4], swim),
          mix(-0.92, a[5], swim),
        )
        .normalize()
      // A bent elbow defines its own hinge plane. Rotate the upper arm
      // into it. Only use a stable pole close to full extension, where
      // nearly parallel directions would otherwise flip the sleeve.
      const bent = 1 - direction.normalize().dot(forearm)
      hint.set(-s * (1 + 0.46 * gather), 0.18 + 0.55 * gather, -0.53 + 1.31 * gather)
      hint.normalize().lerp(forearm, smooth(0.05, 0.57, bent))
      aim(upper, direction, hint).multiply(humerus)
      const pitch = target.setFromEuler(angles.set(slope, 0, 0))
      upper.premultiply(pitch)
      arm.quaternion.slerp(parent.invert().multiply(upper), weight)
      forearm.applyQuaternion(pitch).applyQuaternion(upper.invert())
      lower.setFromUnitVectors(radius, forearm)
      elbow.quaternion.slerp(lower, weight)
      target.setFromAxisAngle(radius, s * (swim * a[7] + idle * 0.25 * float)).multiply(wrist)
      hand.quaternion.slerp(target, weight)
      // Solve each segment from its lateral displacement and sagittal
      // pitch. Using the actual link lengths keeps the knees in control
      // of the fold even as the ankles go from inside to outside.
      const limb = limbs[i]
      const kneeSplay = Math.asin((s * leg[1] - thigh.position.x) / limb.a)
      const shinSplay = Math.asin((s * (leg[3] - leg[1])) / limb.b)
      const open = 0.67 * kneeSplay - 0.41 * shinSplay
      upper.setFromEuler(angles.set(leg[0], -open, kneeSplay, 'XZY')).multiply(bind[i].femur)
      lower.setFromEuler(angles.set(leg[2], -0.6 * open, shinSplay, 'XZY')).multiply(bind[i].tibia)
      // Keep the instep trailing the shin. Turn the sole as the heel
      // finishes drawing up, and point the toes only after the press.
      parent.setFromEuler(angles.set(leg[2], -s * leg[5], shinSplay, 'XZY'))
      parent.multiply(target.setFromEuler(angles.set(leg[4], 0, 0)))
      target.setFromEuler(
        angles.set(0.56 + 0.18 * scull + 0.34 * tuck, s * 0.08, s * (0.21 + 0.06 * float), 'ZXY'),
      )
      thigh.quaternion.slerp(target.slerp(upper, swim), weight)
      target.setFromEuler(angles.set(-(0.97 + 0.21 * sin(phase - 0.69) * s + 0.57 * tuck), 0, 0))
      knee.quaternion.slerp(target.slerp(upper.invert().multiply(lower), swim), weight)
      target.setFromEuler(angles.set(-0.56 + 0.085 * scull, -s * 0.23, s * 0.045))
      foot.quaternion.slerp(target.slerp(lower.invert().multiply(parent), swim), weight)
      turn(toe, 0.055 * swim * leg[5], 0, 0)
    }
    if (strength > 0) sample(t, deep, strength)
    steerStroke(steer, t, weight)
  }

  // Keep propulsion and wake timing locked to the authored stroke.
  // Shorten the inside pull and let the feet trail outside the turn.
  function steerStroke(steer, t, blend) {
    const pull = smooth(0.02, 0.21, t) * (1 - smooth(0.28, 0.52, t))
    const press = smooth(0.32, 0.54, t) * (1 - smooth(0.64, 0.92, t))
    for (const limb of limbs) {
      const inside = Math.max(0, -limb.sign * steer)
      limb.clavicle.rotateZ(-0.15 * steer * pull * blend)
      limb.elbow.rotateX(0.19 * inside * pull * blend)
      limb.hand.rotateY(-0.22 * steer * pull * blend)
      limb.thigh.rotateZ(0.12 * steer * press * blend)
    }
  }
}
