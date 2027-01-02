import { Quaternion, Vector3 } from 'three'
import { smooth } from './coast.js'

// Short, velocity-matched handoffs. Extrapolate the outgoing local pose
// from the last two samples, damping the velocity as the new pose takes
// the weight. Never evaluate a second copy of the departing animation.
export function motionBlend(joints) {
  const tracks = Object.values(joints).map(bone => ({
    bone, previous: new Quaternion(), from: new Quaternion(), velocity: new Vector3(),
    leg: /^(Thigh|Knee|Foot|Toe)/.test(bone.name),
  }))
  // Grounded hands can change jobs before the next footfall. Leave
  // the already solved stance, finger curl and root trajectory alone.
  const arms = tracks.filter(t => /^(Arm|Elbow|Hand|Clavicle)[LR]$/.test(t.bone.name))
  const prior = new Vector3(), hip = new Vector3(), speed = new Vector3()
  const q = new Quaternion(), v = new Vector3()
  let interval = 0, active, duration = 0, age = 0, hangFall = false, wasFloating = false

  let armsOnly = false, loading = false, reaching = false, throwing = false, flying = false

  function begin(p, dt, distance) {
    const next = p.climb || p.kickStem
    const cut = dt < 0 || dt >= 0.25 || distance > 0.85
    // A low hang can enter flotation before any visible free-fall
    // frame; a high drop may have finished blending before splash.
    // Carry either outgoing pose into the first swimming frame.
    if (active?.hang && !next) hangFall = true
    const entry = p.swimming && !wasFloating
    const splash = hangFall && entry
    // A receding crest can restore footing before the entry finishes.
    // Yield to the supported legs immediately, never drag a plant.
    if (wasFloating && !p.swimming && !next && duration) armsOnly = true
    const push = !!p.launchIn || (p.airborne && p.launchSpeed > 0)
    const toss = p.throwTime < 0.64
    const windup = toss && !throwing
    const handoff = !next && !hangFall && !p.swimming &&
      ((push && !loading) || (p.autoGrip && !reaching) || windup || (flying && !p.airborne))
    throwing = toss
    loading = push
    reaching = !!p.autoGrip
    flying = p.airborne
    wasFloating = p.swimming
    if (next || (!p.airborne && !p.swimming)) hangFall = false
    if (next !== active || cut || entry || (handoff && (!duration || armsOnly))) {
      const dismount = active && !next && !p.airborne && !p.swimming
      // A gravity drop has no kick or positive launch speed. Give the
      // hands the same short release without preserving a climbing grip.
      const dropping = splash || ((active?.hang || active?.catchDuration) && !next && p.airborne)
      active = next
      age = 0
      armsOnly = false
      if (cut) duration = 0
      else if (dropping || p.kickStem) duration = 0.185
      else if (entry && !next) duration = 0.14
      else if (handoff || dismount) {
        armsOnly = true
        // Finish the throwing hand's transition before maximum cock.
        duration = windup ? 0.04 : dismount ? 0.14 : 0.095
      } else if (next?.kind === 'vault') duration = 0.125
      else duration = next?.catchDuration || next?.walkBlend || 0
      if (duration) {
        hip.copy(joints.Hips.position)
        const rate = interval > 0 && interval < 0.1 ? 1 / interval : 0
        speed.subVectors(hip, prior).multiplyScalar(rate).clampLength(0, 1.2)
        for (const t of armsOnly ? arms : tracks) {
          t.from.copy(t.bone.quaternion)
          q.copy(t.previous).invert().multiply(t.from)
          // Use the shorter arc even when adjacent keys have opposite signs.
          const angle = 2 * Math.acos(Math.min(1, Math.abs(q.w)))
          t.velocity.set(q.x, q.y, q.z).setLength(Math.min(12, rate * angle) * Math.sign(q.w))
        }
      }
    }
    if (dt !== 0) {
      interval = cut ? 0 : dt
      prior.copy(joints.Hips.position)
      for (const t of tracks) t.previous.copy(t.bone.quaternion)
    }
    if (!duration) return
    if (!active) age += dt
    else age = p.kickStem ? (p.launchSpeed - p.vy) / 9.81 : active.age ?? active.time
    if (age >= duration) duration = 0
  }

  function apply() {
    if (!duration) return
    const travel = 0.038 * (1 - Math.exp(-age / 0.038))
    const weight = 1 - smooth(0, duration, age)
    const legs = 1 - smooth(0, duration * 0.85, age)
    if (!armsOnly) joints.Hips.position.lerp(v.copy(hip).addScaledVector(speed, travel), legs)
    for (const t of armsOnly ? arms : tracks) {
      const length = t.velocity.length()
      q.setFromAxisAngle(v.copy(t.velocity).normalize(), length * travel).premultiply(t.from)
      t.bone.quaternion.slerp(q, t.leg ? legs : weight)
    }
  }
  return { begin, apply }
}
