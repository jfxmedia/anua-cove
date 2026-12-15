import * as T from 'three'
import { clamp, smooth } from './coast.js'
import { landingZ } from './jump-pose.js'
import { footholds, seat } from './footing.js'

const { sin, cos, atan2, min, max, PI, hypot } = Math
const angle = (a) => atan2(sin(a), cos(a))
const mix = (a, b, t) => a + (b - a) * t
function blend(out, a, b, t) {
  out.x = mix(a.x, b.x, t)
  out.z = mix(a.z, b.z, t)
  out.y = mix(a.y, b.y, t)
  out.pitch = mix(a.pitch, b.pitch, t)
  out.roll = mix(a.roll, b.roll, t)
  out.heading = a.heading + angle(b.heading - a.heading) * t
}

// The physics clock advances in metres. Lock each foot from heel strike
// through push-off, then aim its swing at the next predicted contact.
export function strides(world, legs) {
  const height = footholds(world)
  let lastTime = -Infinity,
    lastX,
    lastZ,
    lastStep,
    wasFlying = false
  const pivot = new T.Vector3(),
    orient = new T.Quaternion()
  for (const leg of legs) {
    leg.anchor = {}
    leg.goal = {}
    leg.pose = {}
    leg.depart = {}
    leg.landing = {}
  }

  return function step(p, time, ground, soles, jump) {
    const dt = time - lastTime
    // Keep the last grounded pose through the handoff to flotation.
    // Once fully buoyant, refresh hidden contacts for the return.
    const reset =
      dt < 0 ||
      dt > 0.24 ||
      hypot(lastX - p.x, lastZ - p.z) > 0.76 ||
      p.step < lastStep ||
      p.swimBlend > 0.98
    const c = cos(p.heading),
      s = sin(p.heading)
    const stopped = p.stride < 0.09 || (p.stride < 0.82 && hypot(p.vx, p.vz) < 0.33)
    const fly = jump.lift
    const cycle = p.gaitDistance / 1.5
    for (let i = 0; i < 2; i++) {
      const leg = legs[i]
      const { sign, ankle, angles, anchor, goal, pose, depart, landing } = leg
      const f = (cycle + (i === 0 ? 0.5 : 0)) % 1
      const push = 0.51 - 0.14 * p.running
      const plant = p.plants[i]
      const idleX = p.x + sign * 0.123 * c + s * (0.036 * sign - 0.045)
      const idleZ = p.z - sign * 0.123 * s + c * (0.036 * sign - 0.045)
      if (reset) {
        seat(anchor, height, idleX, idleZ, p.heading)
        Object.assign(pose, anchor)
        leg.plant = plant
        leg.resting = true
        leg.returnTime = -1
        leg.active = false
        leg.kick = leg.roll = 0
      }
      if (plant && plant !== leg.plant) {
        seat(anchor, height, plant.x, plant.z, plant.heading)
        leg.plant = plant
        leg.active = false
        leg.resting = wasFlying && stopped
        leg.returnTime = -1
      }
      let kick = 0,
        roll = 0,
        bend = 0,
        lift = 0
      if (p.airborne) {
        // Carry the take-off pose into flight, then reach for the same
        // staggered two-foot landing used by the collision integrator.
        if (!wasFlying || reset) {
          Object.assign(depart, pose)
          depart.x -= p.x
          depart.z -= p.z
          depart.y -= ground
          depart.kick = leg.kick
          depart.footRoll = leg.roll
        }
        const dx = sign * 0.123,
          dz = landingZ(p, sign)
        seat(landing, height, p.x + c * dx + s * dz, p.z + c * dz - s * dx, p.heading)
        const lead = sign === p.lead
        const extend = smooth(-0.36, 1.44, -p.vy)
        Object.assign(pose, depart)
        pose.x += p.x
        pose.z += p.z
        pose.y += ground
        blend(pose, pose, landing, extend)
        // Let the toes trail first, then drive one knee as the other heel
        // folds up. Unfold before contact instead of hanging in a squat.
        const spread = p.approach
        const forward = lead
          ? -0.12 - 0.175 * spread - 0.069 * jump.tuck
          : 0.087 + 0.215 * spread + 0.094 * jump.tuck
        pose.x = mix(pose.x, p.x + dx * c + forward * s, fly)
        pose.z = mix(pose.z, p.z - dx * s + forward * c, fly)
        pose.y = mix(pose.y, ground, fly)
        const carry = (1 - fly) * (1 - extend)
        kick = depart.kick * carry + jump.tuck * (lead ? 0.32 + 0.029 * spread : 0.127 + 0.034 * spread)
        roll = depart.footRoll * carry - 0.37 * jump.roll - fly * (lead ? 0.24 : 0.67 + 0.23 * spread)
        bend = 0.28 * jump.roll
      } else if (stopped || p.swimming) {
        // Set down the free foot first. Avoid dragging both feet inward
        // simultaneously when stopping halfway through a stride.
        if (
          !leg.resting ||
          hypot(anchor.x - idleX, anchor.z - idleZ) > 0.045 ||
          Math.abs(angle(anchor.heading - p.heading)) > 0.38
        ) {
          if (leg.returnTime < 0) {
            leg.returnTime = time + (f < push && !leg.active ? 0.115 : 0)
            Object.assign(depart, pose, { kick: leg.kick, footRoll: leg.roll })
          }
          seat(goal, height, idleX, idleZ, p.heading)
          const t = clamp((time - leg.returnTime) / 0.188)
          const r = smooth(0, 1, t)
          blend(pose, depart, goal, r)
          kick = depart.kick * (1 - r) + 0.049 * sin(t * PI)
          roll = depart.footRoll * (1 - r)
          if (t === 1) {
            Object.assign(anchor, goal)
            leg.resting = true
            leg.returnTime = -1
          }
        } else Object.assign(pose, anchor)
        leg.active = false
      } else {
        if (leg.returnTime >= 0) {
          Object.assign(anchor, pose)
          leg.returnTime = -1
        }
        // During a hard reversal pivot the loaded foot about the ball
        // until the free foot lands. Never start two walking swings at once.
        const dx = anchor.x - p.x,
          dz = anchor.z - p.z
        const turn = angle(p.heading - anchor.heading)
        if (!leg.active && f < push && (Math.abs(turn) > 0.64 || hypot(dx, dz) > 0.48)) {
          const yaw = anchor.heading + clamp(turn, -14 * dt, 14 * dt)
          const x = dx + 0.081 * (sin(yaw) - sin(anchor.heading))
          const z = dz + 0.081 * (cos(yaw) - cos(anchor.heading))
          const lateral = clamp(sign * (x * c - z * s), 0.055, 0.32) * sign
          const length = clamp(x * s + z * c, -0.415, 0.422)
          const targetX = lateral * c + length * s,
            targetZ = -lateral * s + length * c
          const weight = min(1, (3.7 * dt) / max(0.001, hypot(targetX - dx, targetZ - dz)))
          seat(anchor, height, p.x + mix(dx, targetX, weight), p.z + mix(dz, targetZ, weight), yaw)
        }
        if (!leg.active && f >= push) {
          leg.active = true
          leg.start = leg.resting || f - push > 0.13 ? min(f, 0.95) : push
          leg.startRoll = leg.roll
          leg.landingSwing = p.landedAgo < 0.06
          Object.assign(depart, pose)
        }
        if (leg.active) {
          const t = clamp((f - leg.start) / (1 - leg.start))
          const travel = 0.385 + 1.5 * (1 - f)
          const x = p.x + sign * 0.09 * c - s * travel,
            z = p.z - sign * 0.09 * s - c * travel
          // A straight walk predicts the same landing point over many
          // frames. Reuse it until a turn changes that point by 6 mm.
          if (
            !Number.isFinite(goal.x) ||
            hypot(x - goal.x, z - goal.z) > 0.006 ||
            Math.abs(angle(p.heading - goal.heading)) > 0.029
          )
            seat(goal, height, x, z, p.heading)
          const r = smooth(0, 1, t)
          blend(pose, depart, goal, r)
          // The first, shorter swing after a landing starts on a flat
          // foot. Let the heel rise progressively while the knees flex.
          const arc = leg.landingSwing ? r : t
          lift = sin(PI * arc) * (leg.landingSwing ? 0.64 : 1)
          const wade = smooth(0.025, 0.67, p.depth)
          const obstacle = height(pose.x, pose.z)
          const rise = max(0, goal.y - depart.y)
          kick = lift * (0.1 + 0.09 * p.running + 0.136 * wade + 0.055 * cos(PI * t) + rise * 0.41)
          kick = max(kick, (obstacle - pose.y) * smooth(0, 0.24, lift) + 0.032 * lift)
          roll =
            leg.startRoll * (1 - t) -
            (0.43 + 0.31 * p.running) * sin(PI * min(1, arc * 1.48)) +
            0.19 * smooth(0.65, 0.98, t)
          bend = max(0, -leg.startRoll) * (1 - smooth(0, 0.55, t))
        } else {
          Object.assign(pose, anchor)
          const heel = 0.19 * (1 - smooth(0, 0.125, f))
          const toe = 0.41 * smooth(push - 0.133, push, f)
          roll = leg.resting ? 0 : heel - toe
          bend = leg.resting ? 0 : toe
        }
        leg.resting = false
      }
      leg.lift = lift
      leg.kick = kick
      // Save the gait roll before adding heel release. Otherwise the
      // first flight frame would apply the toe pivot twice.
      leg.roll = roll
      if (p.launchIn > 0) {
        roll -= 0.37 * jump.roll
        bend += 0.28 * jump.roll
      }
      // Roll around the heel or ball, including the ground slope. The toe
      // counter-rotates at push-off so it stays flat while the heel rises.
      const yaw = angle(pose.heading - p.heading) - sign * 0.069
      const axis = roll < 0 ? -0.084 : 0.101
      const px = pose.x - p.x,
        pz = pose.z - p.z
      const pivotZ = axis * cos(pose.pitch)
      ankle.set(
        px * c - pz * s + pivotZ * sin(yaw),
        pose.y - ground + kick - axis * sin(pose.pitch),
        px * s + pz * c + pivotZ * cos(yaw),
      )
      angles.set(pose.pitch + roll, yaw, pose.roll, 'YXZ')
      orient.setFromEuler(angles)
      pivot.set(0, -0.073, axis - 0.062).applyQuaternion(orient)
      ankle.sub(pivot)
      leg.toe.rotation.x = bend * (1 - p.swimBlend)
      if (!p.airborne && kick < 0.022) {
        soles.setComponent(2 * i, pose.x)
        soles.setComponent(2 * i + 1, pose.z)
      }
    }
    lastTime = time
    lastX = p.x
    lastZ = p.z
    lastStep = p.step
    wasFlying = p.airborne
  }
}
