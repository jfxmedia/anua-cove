import { Quaternion } from 'three'

// Follow a moving joint target, not a series of held frames. Integrating
// the exponential over a linear ramp gives the weights of the old pose,
// previous target and new target. Use short arcs in each bone's own frame.
export function armCarry(legs) {
  const chains = legs.map(({ clavicle, arm, elbow, hand }) => {
    const bones = [clavicle, arm, elbow, hand]
    return bones.map((bone) => ({
      joint: bone.quaternion,
      target: new Quaternion(),
      pose: new Quaternion(),
    }))
  })
  const ramp = new Quaternion()
  // Distal joints finish a change in drive a little after the shoulder.
  const lag = [0.016, 0.024, 0.034, 0.042]
  let active = false
  return function follow(p, dt, distance) {
    // Contact-specific solvers own their unfiltered targets. Never feed
    // a brush correction, a stone grip or a swim stroke back into a run.
    if (p.climb || p.swimBlend || p.swimming || p.airborne || p.launchIn ||
        p.autoGrip || p.throwTime < 0.64 || p.landedAgo < 0.28) {
      active = false
      return
    }
    const reset = !active || dt < 0 || dt >= 0.15 || distance > 0.76
    for (let i = 0; i < lag.length; i++) {
      const u = reset || !dt ? 1 : dt / lag[i]
      const blend = -Math.expm1(-u)
      const end = 1 / blend - 1 / u
      for (const chain of chains) {
        const { joint, target, pose } = chain[i]
        if (reset) pose.copy(joint)
        else if (dt > 0) pose.slerp(ramp.slerpQuaternions(target, joint, end), blend)
        if (reset || dt > 0) target.copy(joint)
        joint.copy(pose)
      }
    }
    active = true
  }
}
