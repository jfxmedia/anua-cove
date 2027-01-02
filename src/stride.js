import { capture } from './capture.js'
import { recovery, projectedStep, footLead, footWidth } from './gait.js'
import * as T from 'three'
import { clamp, smooth } from './coast.js'
import { contactOffset, kneeSpace, stepHeight } from './rock-floor.js'
import { walkingSurface } from './trail-stones.js'
import { landingZ } from './jump-pose.js'
import { footholds, seat } from './footing.js'

const { sin, cos, atan2, min, max, PI, hypot } = Math
const angle = (a) => atan2(sin(a), cos(a))
const turnSearch = [0.4, -0.4, 0.95, -0.95, 1.2, -1.2]
const mix = (a, b, t) => a + (b - a) * t
function blend(out, a, b, t) {
  out.x = mix(a.x, b.x, t)
  out.z = mix(a.z, b.z, t)
  out.y = mix(a.y, b.y, t)
  out.pitch = mix(a.pitch, b.pitch, t)
  out.roll = mix(a.roll, b.roll, t)
  out.heading = a.heading + angle(b.heading - a.heading) * t
}

// Probe along the free foot's path. Each high point asks for clearance
// before the toe reaches it and until the heel passes it. Start and end
// exactly on the contacts, even if both are below a rock in between.
function sweep(leg, height) {
  const { depart, goal, profile } = leg
  const length = hypot(goal.x - depart.x, goal.z - depart.z)
  const n = clamp(Math.ceil(length / 0.115), 1, profile.length - 1)
  leg.samples = n
  let rise = 0,
    drop = 0
  let edge = 0
  profile[0] = depart.y
  for (let i = 1; i <= n; i++) {
    const f = i / n
    const h = i === n ? goal.y : height(mix(depart.x, goal.x, f), mix(depart.z, goal.z, f))
    profile[i] = h
    const dy = h - profile[i - 1]
    rise = max(rise, dy)
    if (-dy > drop) {
      drop = -dy
      edge = f
    }
  }
  goal.edge = smooth(0.049, 0.19, max(rise, drop))
  goal.delay = 0.98 * smooth(0.049, 0.19, rise)
  // Only the leading leg must reach far out past a drop. Let the
  // trailing foot come down behind the knee before passing it.
  goal.advance = mix(0.22, 0.96, smooth(0.12, 0.65, edge)) * smooth(0.049, 0.19, drop)
}

function clearance(leg, t) {
  const { depart, goal, profile, samples } = leg
  let floor = -Infinity
  for (let i = 0; i <= samples; i++) {
    const h = profile[i]
    if (h <= floor) continue
    const f = i / samples
    const up = smooth(0, max(0.22, 0.13 + 0.6 * f), t)
    const down = smooth(0, max(0.22, 0.98 - 0.8 * f), 1 - t)
    floor = max(floor, h - max(0, h - depart.y) * (1 - up) - max(0, h - goal.y) * (1 - down))
  }
  return floor
}

// The physics clock advances in metres. Lock each foot from heel strike
// through push-off, then aim its swing at the next predicted contact.
export function strides(world, legs) {
  const base = footholds(world, walkingSurface)
  let braking = 0,
    lastGripTime = -Infinity,
    lastTime = -Infinity,
    lastX,
    lastZ,
    lastStep,
    lastGround,
    lastSupport,
    lastClimb,
    lastRockLanding,
    lastReset,
    wasSwimming = false,
    wasFlying = false,
    droppedFromHang = false
  const path = [0, 0, 0]
  const pivot = new T.Vector3(),
    orient = new T.Quaternion()
  for (const leg of legs) {
    leg.avoid = 0
    leg.anchor = {}
    leg.goal = {}
    leg.target = {}
    leg.pose = {}
    leg.depart = {}
    leg.landing = {}
    leg.profile = new Float64Array(21)
  }

  return function step(p, time, ground, soles, jump) {
    let height = (x, z) => stepHeight(p, x, z, base, ground)
    const vault = p.climb?.kind === 'vault'
    const rockLanding = p.climb && !vault && !p.climb.stem && p.climb.time > p.climb.duration - 0.14
    // During the stand, sample the two shoes and the next stride from
    // the confirmed landing, not from the shifting pelvis. Moving a sole
    // across a triangle edge here can flip the knee at every redraw.
    const tread = rockLanding && !p.climb.cascade ? p.climb : null
    const x0 = tread ? tread.x + tread.dx * tread.end : p.x
    const z0 = tread ? tread.z + tread.dz * tread.end : p.z
    const y0 = tread ? tread.base + tread.rise : ground
    if (p.climb) {
      const r = p.climb
      // Fade out to the same sloped stance used on the first walking frame.
      height =
        rockLanding
          ? (x, z) => clamp(r.rock.shape.height(x, z), y0 - 0.17, y0 + 0.23)
          : () => ground
    }
    // Reuse repeated probes only on the same support plane, not across
    // climbing, flight, swimming or a changing physical reference height.
    const samePlane = ground === lastGround && p.support === lastSupport &&
      p.climb === lastClimb && rockLanding === lastRockLanding &&
      p.airborne === wasFlying && p.swimming === wasSwimming
    const dt = time - lastTime
    // A water landing has no planted-ground event to replace the
    // elevated anchor from the tree. Reset that hidden stance once,
    // while swimPose independently blends the real entry height.
    if (lastClimb?.hang && !p.climb) droppedFromHang = true
    const hangSplash = droppedFromHang && p.swimming && !wasSwimming
    if (p.climb || (!p.swimming && !p.airborne)) droppedFromHang = false
    // Keep the last grounded pose through the handoff to flotation.
    // Once fully buoyant, refresh hidden contacts for the return.
    const reset =
      hangSplash ||
      dt < 0 ||
      dt > 0.24 ||
      hypot(lastX - p.x, lastZ - p.z) > 0.76 ||
      p.step < lastStep ||
      (!!p.climb && (!vault || p.climb.time < p.climb.landingTime)) ||
      p.swimBlend > 0.98
    const c = cos(p.heading),
      s = sin(p.heading)
    // Velocity passes through zero in a reversal. Starting the idle return
    // there drops a raised foot and restarts the swing on the next frame.
    // Physics returns the distance clock to mid-stance below 0.12
    // even if blocked velocity is still high. Stop the swing before
    // that reset can masquerade as half a metre of forward travel.
    const stopped = p.stride < 0.09 ||
      (!p.steering && (p.stride < 0.12 || (p.stride < 0.82 && hypot(p.vx, p.vz) < 0.33)))
    if (reset || p.airborne || p.swimming) braking = 0
    else if (p.autoGrip) braking = smooth(0, 0.21, p.autoGrip.hold)
    else braking = braking > 0.001 ? braking * Math.exp(-15 * dt) : 0
    if (reset || p.airborne || p.swimming) lastGripTime = -Infinity
    else if (p.autoGrip || (time - lastGripTime < 0.6 && legs.some((leg) => leg.catchUp || leg.lowering)))
      lastGripTime = time
    // Leave ordinary steering alone; this guard spans only the short
    // deceleration and pivot away from the blocked climbing approach.
    const nearGrip = time - lastGripTime < 0.6
    const cycle = p.gaitDistance / 1.5
    const jog = p.running
    const turning = p.pivot ?? 0
    const stride = 2 * projectedStep(p)
    const leadDistance = footLead(p)
    const width = footWidth(p)
    const grade = p.grade ?? 0
    const uphill = smooth(0.06, 0.39, grade)
    const downhill = smooth(0.06, 0.39, -grade)
    const strikeAngle = 0.201 - 0.132 * jog
    const toeAngle = 0.64 + 0.2 * jog - 0.16 * downhill + 0.11 * uphill
    // Flatten an uphill landing, and reach down with the forefoot when
    // the next support drops more than the hill's normal gradient.
    const strike = (y) => {
      const h = y - ground - grade * leadDistance
      return mix(
        strikeAngle * (1 - 0.78 * max(uphill, smooth(0.05, 0.19, h))),
        -0.13,
        smooth(0.055, 0.2, -h),
      )
    }
    for (let i = 0; i < 2; i++) {
      const leg = legs[i]
      const { sign, ankle, angles, anchor, goal, pose, depart, landing } = leg
      const f = (cycle + (i === 0 ? 0.5 : 0)) % 1
      const push = 0.514 - 0.199 * jog
      const plant = p.plants[i]
      let idleX = x0 + sign * 0.123 * c + s * (0.036 * sign - 0.045)
      let idleZ = z0 - sign * 0.123 * s + c * (0.036 * sign - 0.045)
      if (stopped && !p.swimming && !p.airborne && !p.climb) {
        const offset = contactOffset(p, idleX, idleZ, s, c, ground, true)
        idleX -= s * offset
        idleZ -= c * offset
      }
      if (reset) {
        seat(anchor, height, idleX, idleZ, p.heading, lastReset && samePlane)
        Object.assign(pose, anchor)
        leg.plant = plant
        leg.resting = true
        leg.returnTime = -1
        leg.active = false
        leg.kick = leg.roll = leg.bend = 0
        leg.catchUp = false
        leg.lowering = false
        leg.strike = 0
      }
      if (plant && plant !== leg.plant) {
        seat(anchor, height, plant.x, plant.z, plant.heading)
        leg.plant = plant
        leg.strike = leg.active && leg.progress > 0.75 ? leg.touch : strike(anchor.y)
        leg.active = false
        leg.resting = wasFlying && stopped
        leg.returnTime = -1
      }
      const oldX = pose.x,
        oldZ = pose.z,
        oldY = pose.y,
        oldHeading = pose.heading,
        oldPitch = pose.pitch,
        oldRoll = pose.roll
      if (p.swimming) leg.catchUp = leg.lowering = false
      leg.progress = 0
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
          // A cliff changes the physical floor under the actor on this
          // very frame. The actor's lift already accounts for that drop.
          depart.y -= reset ? ground : lastGround
          depart.kick = leg.kick
          depart.footRoll = leg.roll
          depart.swing = reset ? 0 : leg.lift || 0
        }
        const dx = sign * 0.123,
          dz = landingZ(p, sign)
        seat(landing, height, p.x + c * dx + s * dz, p.z + c * dz - s * dx, p.heading, wasFlying && samePlane)
        const lead = sign === p.lead,
          fly = lead ? jump.lift : jump.trail
        const extend = smooth(p.launchSpeed ? -0.36 : 0.45, 1.44, -p.vy)
        Object.assign(pose, depart)
        pose.x += p.x
        pose.z += p.z
        pose.y += ground
        blend(pose, pose, landing, extend)
        // The knee leads while the trailing heel folds up later in flight.
        // Reconstruct an ankle from two opposite sagittal arcs, using the
        // actual femur and tibia lengths. Push through the toes before release.
        const run = p.approach,
          coil = jump.tuck,
          pull = jump.drive,
          recover = jump.recover
        const thigh = lead
          ? 0.216 + 0.792 * coil + 0.285 * run + 0.19 * pull
          : -0.106 + 0.628 * coil - 0.346 * run + 0.313 * recover
        const shin = lead
          ? 0.367 + 0.325 * coil + 0.109 * pull - 0.276 * run - 0.21 * recover
          : 0.29 + 0.54 * coil + 0.48 * run
        const carry = (1 - fly) * (1 - extend)
        // A running jump can leave a shoe in mid-recovery. Its raw target
        // was corrected for leg reach on the previous ground frame. Keep
        // that freedom until the airborne knee takes over.
        lift = depart.swing * carry
        kick = depart.kick * carry
        // Gravity acts on the hips immediately at a high drop. Keep the
        // heel above the departing ledge until it has passed the lip.
        if (!p.launchSpeed && extend < 1) {
          const floor = pose.y + p.lift
          const heel = stepHeight(p, pose.x + 0.13 * s, pose.z + 0.13 * c, base, floor)
          const clearance = min(0.09, heel - floor + 0.006) * (1 - smooth(0.65, 1, extend))
          kick = max(kick, clearance, leg.kick - 1.6 * max(0, dt))
        }
        roll = depart.footRoll * carry - 0.49 * jump.roll
        bend = 0.33 * jump.roll
        leg.flight = fly
        leg.elevation = 0.91 - 0.042 * coil - leg.a * cos(thigh) - leg.b * cos(shin)
        leg.reach = 0.021 - 0.042 * jump.air - leg.a * sin(thigh) + leg.b * sin(shin)
        leg.pitch = lead ? -0.16 - 0.37 * pull + 0.065 * recover : -0.25 - 0.64 * coil - 0.22 * run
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
            Object.assign(depart, pose, { kick: leg.kick, footRoll: leg.roll, bend: leg.bend, lift: leg.lift || 0 })
            // Commit the last placement once. Coasting another centimetre
            // must not switch a returning heel to the other side of a lip.
            seat(goal, height, idleX, idleZ, p.heading)
          }
          if (p.swimming) seat(goal, height, idleX, idleZ, p.heading, wasSwimming && samePlane)
          // At a riser, lift before drawing the foot in. When returning
          // to a lower tread, withdraw the whole shoe before lowering it.
          const gap = goal.y - depart.y
          const edge = p.swimming ? 0 : smooth(0.07, 0.22, Math.abs(gap))
          const t = clamp((time - leg.returnTime) / (0.188 + 0.15 * edge))
          const r = smooth(0, 1, t)
          const up = gap > 0 ? 0.45 * edge : 0
          const down = gap < 0 ? 0.45 * edge : 0
          blend(pose, depart, goal, smooth(up, 1 - down, t))
          pose.y = mix(depart.y, goal.y, smooth(down, 1 - up, t))
          // Keep the free ankle coupled to the hip through the stop.
          lift = depart.lift * (1 - r)
          kick = depart.kick * (1 - r) + 0.049 * sin(t * PI)
          roll = depart.footRoll * (1 - r)
          bend = depart.bend * (1 - r)
          if (t === 1) {
            Object.assign(anchor, goal)
            leg.resting = true
            leg.returnTime = -1
          }
        } else Object.assign(pose, anchor)
        leg.active = false
      } else {
        const interrupted = leg.returnTime >= 0
        if (interrupted) {
          Object.assign(anchor, pose)
          leg.returnTime = -1
        }
        if (!leg.active && f >= push) {
          leg.active = true
          leg.settling = false
          // Restart from the actual shoe, not a point a quarter of the way
          // through the swing. Keep any remaining lift from the interrupted
          // return until the new trajectory overtakes it.
          leg.start = interrupted || wasFlying || leg.resting || f - push > 0.13 ? f : push
          leg.startLift = interrupted ? leg.kick : 0
          leg.startRoll = leg.roll
          leg.landingSwing = p.landedAgo < 0.06
          Object.assign(depart, pose)
          goal.x = NaN
          leg.target.x = NaN
        }
        if (leg.active) {
          const t = clamp((f - leg.start) / (1 - leg.start))
          leg.progress = t
          const travel = leadDistance + stride * (1 - f)
          const aim = p.footAim?.side === sign ? p.footAim : null
          const x = aim?.x ?? x0 + sign * width * c - s * travel,
            z = aim?.z ?? z0 - sign * width * s - c * travel
          const heading = aim?.heading ?? p.heading
          // The same world point can come into reach when the other
          // leg changes supports. Refresh the prediction, never the plant.
          if (
            !Number.isFinite(goal.x) ||
            aim !== leg.aim ||
            hypot(x - leg.aimX, z - leg.aimZ) > 0.006 ||
            Math.abs(ground - leg.aimY) > 0.04 ||
            p.support !== leg.support ||
            Math.abs(angle(heading - goal.heading)) > 0.029
          ) {
            const offset = aim ? 0 : contactOffset(p, x, z, s, c, ground)
            leg.aim = aim
            leg.aimX = x
            leg.aimY = ground
            leg.aimZ = z
            leg.support = p.support
            goal.x = NaN
            seat(goal, height, x - s * offset, z - c * offset, heading)
            sweep(leg, height)
          }
          // Delay the free knee until the heel has folded back. The
          // world-space endpoints remain the physics contacts.
          const arc = leg.landingSwing ? smooth(0, 1, t) : t
          recovery(arc, jog, path)
          // Slowing near a lip can change which tread the next foot
          // reaches. Filter the prediction in flight, leaving the final
          // contact and the stance leg in the physics frame.
          const target = leg.target
          if (!Number.isFinite(target.x)) Object.assign(target, goal)
          const ease = dt > 0 ? 1 - Math.exp(-12 * dt) * (1 - smooth(0.7, 0.96, arc)) : 0
          blend(target, target, goal, ease)
          target.delay = mix(target.delay, goal.delay, ease)
          target.advance = mix(target.advance, goal.advance, ease)
          target.edge = mix(target.edge, goal.edge, ease)
          // Lift before advancing over a riser. On descent advance
          // earlier so the heel clears the top before the knee extends.
          const rise = target.y - depart.y
          const { delay, advance, edge } = target
          const shift = delay - advance + min(delay, advance) * (1 - 2 * smooth(0.23, 0.77, arc))
          blend(pose, depart, target, path[0] - shift * path[0] * (1 - path[0]))
          lift = sin(PI * arc)
          const wade = smooth(0.025, 0.67, p.depth)
          // A partial step after braking has less time to clear the water.
          const fold = leg.landingSwing ? 0.5 : smooth(0, 0.2, 1 - leg.start)
          kick = path[1] * fold + lift * (0.136 * wade + min(0.08, max(0, rise) * 0.22))
          const heelArc = capture(i ? 'Rheel' : 'Lheel', cycle, jog)
          kick += lift * fold * ((0.028 + 0.066 * jog) * (heelArc - 0.38) + 0.04 * wade * (1 - arc))
          const margin = 0.018 + edge * (rise < 0 ? 0.013 : 0.045)
          kick = max(
            kick,
            leg.startLift * (1 - smooth(0, 0.46, t)),
            0.022 * lift,
            clearance(leg, arc) - pose.y + margin * lift,
          )
          // If the body is blocked, the swing clock is frozen. A
          // changed prediction can put an entirely different tread
          // under the swing in one frame. Settle before heel strike.
          if ((p.autoGrip || leg.settling) && t < 0.85 && dt > 0) {
            const cap = dt * 2.5
            leg.settling = Math.abs(kick - leg.kick) > cap
            kick = leg.kick + clamp(kick - leg.kick, -cap, cap)
          } else leg.settling = false
          roll = path[2] + (leg.startRoll + 0.64 + 0.2 * jog) * (1 - smooth(0, 0.39, arc))
          leg.touch = strike(target.y)
          roll += (leg.touch - strikeAngle) * smooth(0.55, 1, arc)
          roll *= 1 - (rise < 0 ? 0.83 : 0.55) * edge * lift
          bend = max(0, -leg.startRoll) * (1 - smooth(0, 0.55, t))
          // A runner can be between supports over a sharp step down.
          // Transfer load to the reaching leg before full extension.
          lift *= 1 - 0.88 * jog * edge * smooth(0.15, 0.35, -rise) * smooth(0.4, 0.78, arc)
        } else {
          Object.assign(pose, anchor)
          const heel = leg.strike * (1 - smooth(0, 0.108, f))
          const toe = toeAngle * smooth(push - 0.159 - 0.049 * uphill, push, f)
          roll = leg.resting ? 0 : heel - toe
          bend = leg.resting ? 0 : toe
        }
        leg.resting = false
      }
      // Keep both the heel and toe on their side of the current body
      // frame. Old world-space anchors, swing targets and stop poses can
      // all be on the wrong side by the time a reversal reaches midstance.
      if (!p.climb && !p.swimming) {
        const turn = angle(pose.heading - p.heading)
        const yaw = clamp(turn, -0.44, 0.44)
        const turnStep = (turning > 0.04 || leg.catchUp || (nearGrip && p.steering && !p.autoGrip && braking > 0.001)) && !reset && !p.airborne
        // Running speed can carry a free shoe, not a planted one. Keep
        // clearance corrections near a climbing grip at their original rate.
        const turnLimit = (4.6 + (leg.active || nearGrip ? 4.6 : 0) * jog) * dt
        // A last-moment change of landing must not teleport the ankle.
        // Finish the adjustment even after the turn signal decays.
        leg.catchUp = false
        if (turnStep) {
          const distance = hypot(pose.x - oldX, pose.z - oldZ)
          if (distance > turnLimit) {
            leg.catchUp = true
            pose.x = mix(oldX, pose.x, turnLimit / distance)
            pose.z = mix(oldZ, pose.z, turnLimit / distance)
          }
        }
        // With a loaded heel, change shoe direction about the ball.
        const swivel = turn !== yaw && !leg.active && !p.airborne && leg.returnTime < 0 ? 0.096 : 0
        const dx = pose.x - p.x + swivel * (sin(p.heading + yaw) - sin(pose.heading))
        const dz = pose.z - p.z + swivel * (cos(p.heading + yaw) - cos(pose.heading))
        const across = sign * (dx * c - dz * s)
        const along = dx * s + dz * c
        // Half width plus the lateral projection of the longer toe end.
        const margin = 0.055 + 0.14 * Math.abs(sin(yaw))
        const side = clamp(across, margin, 0.32)
        const overreach = !leg.active && leg.returnTime < 0 && !p.airborne && Math.abs(pose.y - ground) < 0.06 &&
          hypot(dx, dz) > 0.59
        const reach = turnStep || overreach ? clamp(along, -0.49, 0.52) : along
        if (side !== across || yaw !== turn || reach !== along || leg.catchUp) {
          let x = p.x + sign * side * c + reach * s
          let z = p.z - sign * side * s + reach * c
          // The final lateral correction also needs the turn's speed cap.
          // It follows the first cap above and can otherwise undo it.
          if (turnStep) {
            const d = hypot(x - oldX, z - oldZ)
            if (d > turnLimit) {
              leg.catchUp = true
              x = mix(oldX, x, turnLimit / d)
              z = mix(oldZ, z, turnLimit / d)
            }
          }
          const y = pose.y
          pose.x = NaN // invalidate the cached plane after adjusting a swing
          seat(pose, height, x, z, p.heading + yaw)
          // Preserve clearance over the old tread early in the swing,
          // then settle onto the actual plane before the plant takes over.
          if (p.airborne) pose.y = y
          else if (leg.active) {
            const clearanceY = turnStep && nearGrip ? min(y, oldY + 2.4 * dt) : y
            pose.y += max(0, clearanceY - pose.y) * (1 - smooth(0.55, 1, leg.progress))
          } else if (!nearGrip && leg.returnTime < 0) {
            // Once the sole has swivelled, the old anchor lies outside
            // its permitted turn. Plant the corrected position as soon
            // as it clears the other leg, even during catch-up.
            if (leg.catchUp && turn !== yaw) {
              const lateral = sign * ((x - p.x) * c - (z - p.z) * s)
              const forward = (x - p.x) * s + (z - p.z) * c
              if (lateral >= margin - 1e-6 && lateral <= 0.32 && forward >= -0.49 && forward <= 0.52)
                leg.catchUp = false
            }
            if (!leg.catchUp) Object.assign(anchor, pose)
          }
        }
        // When pivoting away from a grip, avoid instant replanting
        // on a step touched only by the newly rotated shoe. Search
        // around the proposed retreat for the nearest reachable tread.
        if (turnStep && nearGrip && pose.y > oldY + 2.4 * dt) {
          const face = p.heading + yaw
          const dx = pose.x - oldX,
            dz = pose.z - oldZ
          const phi = atan2(dz, dx)
          for (const q of turnSearch) {
            seat(pose, height, oldX + cos(phi + q) * turnLimit, oldZ + sin(phi + q) * turnLimit, face)
            if (pose.y <= oldY + 2.4 * dt) break
          }
          if (pose.y > oldY + 2.4 * dt) {
            // A sharp shelf can block every route at the old level.
            // Lift the foot before taking the next short step.
            seat(pose, height, oldX, oldZ, oldHeading)
            pose.y = oldY + 2.4 * dt
            leg.catchUp = true
          }
        }
        if (nearGrip && !p.airborne && !leg.active && leg.returnTime < 0 && !leg.catchUp) Object.assign(anchor, pose)
        // Pitch and roll cannot change instantaneously at a sharp rim.
        // Clear the old lip horizontally before lowering the shoe.
        if (reset || p.airborne) leg.lowering = false
        else if (((turnStep && nearGrip) || leg.lowering) && dt > 0) {
          pose.pitch = oldPitch + clamp(pose.pitch - oldPitch, -4 * dt, 4 * dt)
          pose.roll = oldRoll + clamp(pose.roll - oldRoll, -4 * dt, 4 * dt)
          const low = oldY - 1.9 * dt
          leg.lowering = pose.y < low
          if (leg.lowering) pose.y = low
        }
      }
      if (!p.airborne && !p.swimming && !p.climb) {
        kick += 0.1 * turning * lift
        roll *= 1 - 0.62 * turning
        bend *= 1 - 0.62 * turning
        // A rear shoe can still carry weight after the hips turn away.
        // Roll onto its ball before an extended leg drags the pelvis down.
        if (turning > 0.001 && roll <= 0) {
          const behind = (pose.x - p.x) * s + (pose.z - p.z) * c
          const heel = 0.68 * turning * smooth(0.18, 0.46, behind) * (1 - lift)
          roll = min(roll, -heel)
          bend = max(bend, heel)
        }
      }
      // Start braking before the climb request. Only redirect the free
      // leg in mid-swing; let the planted heel keep its exact world point.
      const steer =
        leg.active && kick > 0.012 && !p.climb && !p.swimming && !p.airborne && leg.progress < 0.85
          ? kneeSpace(p, s, c, sign, ground)
          : 0
      if (reset || p.airborne || p.swimming) leg.avoid = 0
      else if (leg.avoid !== steer) leg.avoid = mix(leg.avoid, steer, 1 - Math.exp(-dt * 24))
      const free = smooth(0.012, 0.085, kick)
      leg.kneeOut = max(0, leg.avoid) * free
      leg.lift = lift
      leg.kick = kick
      // Save the gait roll before adding heel release. Otherwise the
      // first flight frame would apply the toe pivot twice.
      leg.roll = roll
      leg.bend = bend
      if (p.launchIn > 0) {
        roll -= 0.49 * jump.roll
        bend += 0.33 * jump.roll
      }
      // Roll around the heel or ball, including the ground slope. The toe
      // counter-rotates at push-off so it stays flat while the heel rises.
      const yaw = angle(pose.heading - p.heading) - sign * (0.069 + 0.38 * leg.kneeOut)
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
      ankle.x += sign * 0.083 * leg.kneeOut
      ankle.z += 0.047 * leg.kneeOut + max(0, -leg.avoid) * free * clamp(0.43 - ankle.z, 0, 0.32)
      // Gather a raised sprint heel during the blocked approach,
      // not all at once when the hands take hold. Leave the planted
      // shoe and the first part of toe-off alone.
      if (braking && leg.active && ankle.z > 0.385) {
        const w = braking * smooth(0.385, 0.565, ankle.z) * free * smooth(0.15, 0.22, leg.progress)
        ankle.z -= (ankle.z - 0.385) * w
        ankle.y -= max(0, ankle.y - 0.15) * 0.5 * w
      }
      if (p.airborne) {
        const w = leg.flight
        ankle.x = mix(ankle.x, sign * (0.126 + 0.027 * jump.tuck), w)
        ankle.y = mix(ankle.y, leg.elevation, w)
        ankle.z = mix(ankle.z, leg.reach, w)
        angles.x = mix(angles.x, leg.pitch, w)
      }
      leg.toe.rotation.x = bend * (1 - p.swimBlend)
      if (!p.airborne && !leg.catchUp && kick < 0.022) {
        soles.setComponent(2 * i, pose.x)
        soles.setComponent(2 * i + 1, pose.z)
      }
    }
    lastTime = time
    lastX = p.x
    lastZ = p.z
    lastStep = p.step
    lastGround = ground
    lastSupport = p.support
    lastClimb = p.climb
    lastRockLanding = rockLanding
    lastReset = reset
    wasSwimming = p.swimming
    wasFlying = p.airborne
  }
}
