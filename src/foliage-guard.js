import { Matrix4, Quaternion, Vector3, Vector4 } from 'three'
import { clamp, smooth } from './coast.js'

// Survey the corridor once, then let each arm catch and release independently.
export function foliageGuard(brush, joints, limbs, binds) {
  if (!brush) return () => 0
  const left = new Vector4(), right = new Vector4()
  const arms = limbs.map((limb, i) => clearingArm(joints, limb, binds[i]))
  let lastTime = -Infinity, lastX, lastZ
  return (p, time, floor) => {
    const dt = time - lastTime
    const distance = Math.hypot(p.x - lastX, p.z - lastZ)
    const reset = dt < 0 || dt > 0.28 || distance > 1.1
    const busy = p.swimming || p.climb || p.airborne || p.launchIn > 0 || p.throwTime < 0.55
    if (dt !== 0) {
      lastTime = time
      lastX = p.x
      lastZ = p.z
      const speed = Math.min(3.6, distance / dt)
      left.w = right.w = 0
      if (!reset && !busy && speed > 0.08)
        brush.obstruction(p, floor, speed, left, right)
    }
    // Keep alternating the leading hand through a continuous thicket.
    const swing = Math.cos(p.gaitDistance * Math.PI * 2 / 1.5) * p.stride
    const l = arms[0](left, dt, busy, reset, swing)
    const r = arms[1](right, dt, busy, reset, -swing)
    return Math.max(l, r)
  }
}

function clearingArm(joints, limb, bind) {
  const { arm, elbow, hand, fingers, clavicle, sign } = limb
  const id = sign < 0 ? 'L' : 'R'
  const a = elbow.position.length(),
    b = hand.position.length()
  const axis = new Vector3(),
    up = new Vector3(),
    back = new Vector3()
  const frame = new Matrix4(),
    target = new Quaternion(),
    parent = new Quaternion()
  const delta = new Vector3(),
    pole = new Vector3(),
    shoulder = new Vector3()
  const wrist = new Vector3(),
    goal = new Vector3()
  const forearm = hand.position.clone().normalize()
  const twist = new Quaternion(),
    identity = new Quaternion(),
    basis = new Quaternion()
  // Bind the palm to the middle metacarpal and the row of knuckles.
  up.copy(fingers.position).normalize()
  back.subVectors(joints['Index1' + id].position, joints['Little1' + id].position)
    .cross(up)
    .multiplyScalar(-sign)
    .normalize()
  axis.crossVectors(up, back)
  const palm = new Quaternion().setFromRotationMatrix(frame.makeBasis(axis, up, back)).invert()
  let weight = 0,
    velocity = 0,
    hold = 0
  return function guard(hit, dt, busy, reset, swing) {
    if (reset) {
      weight = velocity = hold = 0
      return 0
    }
    if (dt !== 0) {
      const score = hit.w
      let demand = smooth(0.075, 0.5, score)
      if (score > 0.075) {
        // Lead with the palm, then sweep the branch outboard and let the
        // elbow fold as the shoulder catches up. Don't chase it behind us.
        const push = smooth(0.65, 0.22, hit.z)
        goal.set(
          sign * (clamp(sign * hit.x - 0.045, 0.065, 0.3) + 0.21 * push),
          clamp(hit.y - 0.068, 1.1, 1.51),
          -0.45 + 0.11 * push - 0.036 * swing,
        )
        // Limit retargeting speed when the strongest crossing changes.
        if (weight < 0.01) wrist.copy(goal)
        else
          wrist.add(
            goal
              .sub(wrist)
              .multiplyScalar(1 - Math.exp(-10 * dt))
              .clampLength(0, 1.45 * dt),
          )
        hold = 0.085
      } else hold -= dt
      if (hold > 0 && !busy) demand = Math.max(weight, demand)
      // Exact critically damped response. Stay up across small gaps but
      // give a jump, mantle, throw or swim priority over the guard.
      const rate = busy ? 28 : demand > weight ? 15 : 10
      const decay = Math.exp(-rate * dt)
      const drift = velocity + rate * (weight - demand)
      weight = clamp(demand + (weight - demand + drift * dt) * decay)
      velocity = (velocity - rate * drift * dt) * decay
    }
    if (weight < 0.001) return 0
    // Solve the actual shoulder after torso lean, gait and clavicle lift.
    clavicle.rotation.y += sign * 0.17 * weight
    clavicle.rotation.z += sign * 0.12 * weight
    shoulder.copy(arm.position)
    parent.identity()
    for (let bone = clavicle; bone !== joints.Hips.parent; bone = bone.parent) {
      shoulder.applyQuaternion(bone.quaternion).add(bone.position)
      parent.premultiply(bone.quaternion)
    }
    delta.subVectors(wrist, shoulder)
    const length = clamp(delta.length(), 0.22, a + b - 0.018)
    delta.normalize()
    const along = (length * length + a * a - b * b) / (2 * length)
    // Keep the elbow outside the ribs with a little bend at full reach.
    pole.set(sign * 0.66, -1, 0.32)
    pole.addScaledVector(delta, -pole.dot(delta)).normalize()
    up.copy(delta)
      .multiplyScalar(-along)
      .addScaledVector(pole, -Math.sqrt(a * a - along * along))
      .normalize()
    axis.crossVectors(pole, delta).normalize()
    back.crossVectors(axis, up)
    target.setFromRotationMatrix(frame.makeBasis(axis, up, back)).multiply(bind.arm)
    arm.quaternion.slerp(parent.invert().multiply(target), weight)
    const flex = Math.acos(clamp((length * length - a * a - b * b) / (2 * a * b), -1, 1))
    parent.setFromAxisAngle(bind.x, flex - bind.flex)
    // Extend the fingers above the wrist with the palm facing forward.
    // The remaining rotation is local to the solved forearm.
    target.multiply(parent).invert()
    up.set(-sign * 0.18, 0.41 + 0.61 * smooth(1.1, 1.48, wrist.y), -0.48).normalize()
    axis.crossVectors(up, back.set(-sign * 0.62, 0, 1)).normalize()
    back.crossVectors(axis, up)
    target.multiply(basis.setFromRotationMatrix(frame.makeBasis(axis, up, back))).multiply(palm)
    // Share axial rotation with the forearm. Rotating around its own
    // long axis keeps the wrist in place without winding up the hand.
    const projection = forearm.dot(target)
    twist.set(forearm.x * projection, forearm.y * projection, forearm.z * projection, target.w)
    twist.normalize().slerp(identity, 0.45)
    elbow.quaternion.slerp(parent.multiply(twist), weight)
    target.premultiply(twist.invert())
    const angle = target.angleTo(identity)
    if (angle > 1.15) target.slerp(identity, 1 - 1.15 / angle)
    hand.quaternion.slerp(target, weight)
    limb.poseHand(0.075, weight)
    return weight * smooth(1.22, 1.49, wrist.y)
  }
}
