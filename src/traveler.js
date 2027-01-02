import { armCarry } from './arm-carry.js'
import { capture } from './capture.js'
import { articulate } from './hands.js'
import { armTakes } from './arm-takes.js'
import { foliageGuard } from './foliage-guard.js'
import { motionBlend } from './motion-blend.js'
import { climber } from './climb-pose.js'
import { armAxes, jumpArms, jumpPose } from './jump-pose.js'
import { turnPose } from './turn-pose.js'
import { strides } from './stride.js'
import { swimmer } from './swim-pose.js'
import * as T from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { standingHeight } from './rock-floor.js'
import { clamp, smooth } from './coast.js'

const { cos, sin, PI, max, min, atan2, sqrt } = Math
const tau = 2 * PI
const V = T.Vector3,
  Q = T.Quaternion
// Mesh local forward is -Z. The exported skeleton has identity bind rotations.
export function traveler(world, env, loaded, u) {
  const actor = clone(loaded.traveler)
  const joints = {},
    skins = new Set()
  actor.traverse((o) => {
    if (o.isSkinnedMesh) {
      o.material = env.material(o.name, ['TRAVELER', 'DOUBLE', 'PART_' + o.name.toUpperCase()])
      o.layers.enable(1)
      o.layers.enable(2)
      o.frustumCulled = false
      skins.add(o.skeleton)
    }
    if (o.isBone) joints[o.name] = o
  })
  world.add(actor)
  const { Hips, Chest, Head } = joints
  const root = Hips.position.clone()
  const legs = ['L', 'R'].map((id, i) => {
    const thigh = joints['Thigh' + id],
      knee = joints['Knee' + id],
      foot = joints['Foot' + id]
    return {
      sign: i * 2 - 1,
      thigh,
      knee,
      foot,
      toe: joints['Toe' + id],
      clavicle: joints['Clavicle' + id],
      poseHand: articulate(joints,id),
      fingers: joints['Fingers' + id],
      tips: joints['Tips' + id],
      arm: joints['Arm' + id],
      elbow: joints['Elbow' + id],
      hand: joints['Hand' + id],
      a: knee.position.length(),
      b: foot.position.length(),
      upper: knee.position.clone().normalize(),
      lower: foot.position.clone().normalize(),
      ankle: new V(),
      q: new Q(),
      angles: new T.Euler(),
    }
  })
  const delta = new V(),
    bend = new V(),
    down = new V(),
    rot = new Q(),
    inv = new Q()
  const rotate = (bone, parent, abs) => {
    bone.quaternion.copy(inv.copy(parent).invert()).multiply(abs)
  }
  // Solve a two-link knee to a terrain-aware ankle. Project the bend hint
  // onto the plane perpendicular to the hip-to-ankle direction.
  function solve(leg) {
    const { thigh, knee, foot, upper, lower, a, b, ankle, angles, sign } = leg
    delta.copy(thigh.position).applyQuaternion(Hips.quaternion).add(Hips.position)
    delta.subVectors(ankle, delta)
    const d = clamp(delta.length(), 0.3, a + b - 0.0005)
    delta.normalize()
    const projection = (a * a - b * b + d * d) / (2 * d)
    // Turn the knee with the free shoe; the ankle target stays authoritative.
    bend.set(sign * (0.057 + leg.kneeOut * 0.68), 0, -1 + leg.kneeOut * 0.34)
    bend
      .addScaledVector(delta, -bend.dot(delta))
      .normalize()
      .multiplyScalar(sqrt(max(0, a * a - projection * projection)))
    down
      .copy(delta)
      .multiplyScalar(d - projection)
      .sub(bend)
      .normalize()
    bend.addScaledVector(delta, projection).normalize()
    rot.setFromUnitVectors(upper, bend)
    rotate(thigh, Hips.quaternion, rot)
    const thighQ = leg.q.copy(rot)
    rot.setFromUnitVectors(lower, down)
    rotate(knee, thighQ, rot)
    foot.quaternion.copy(rot).invert().multiply(inv.setFromEuler(angles))
  }
  const place = strides(world, legs)
  const followTurn = turnPose()
  const jump = {}
  const axes = armAxes(legs)
  const guard = foliageGuard(env.brush, joints, legs, axes)
  const swingArms = jumpArms(legs, axes)
  const applyTake = armTakes(legs)
  const carry = armCarry(legs)
  const armTarget = new Q(),
    armAngle = new T.Euler()
  const shoulder = new Q()
  const transition = motionBlend(joints)
  const climbPose = climber(joints, legs)
  const swimPose = swimmer(actor, joints, legs, root, loaded.strokes)
  const { Spine, Neck, Locks } = joints
  // The camera can jump between samples. Let the neck acquire a new
  // sightline before the rib cage catches up. Integrate the critically
  // damped response analytically; never feed it back to aim or controls.
  const track = (rate) => {
    let angle = 0, velocity = 0
    return (target, dt, reset) => {
      if (reset) {
        velocity = 0
        angle = target
      } else if (dt > 0) {
        const offset = angle - target
        const drift = velocity + rate * offset
        const decay = Math.exp(-rate * dt)
        angle = target + (offset + dt * drift) * decay
        velocity = (velocity - rate * dt * drift) * decay
      }
      return angle
    }
  }
  const scan = track(32), glance = track(32), followLook = track(17)
  let lastHeading = 0,
    lastTime = -Infinity,
    hipHeight = 0,
    hipTarget = 0,
    hipSpeed = 0,
    turn = 0,
    speed = 0,
    acceleration = 0
  // Drive foliage from the same pose in either camera. Each pair of
  // endpoints is sampled once, before any of the render passes.
  const body = []
  function capsule(from, to, radius) {
    body.push({ from, to, radius, a: new V(), b: new V() })
  }
  capsule(Hips, Chest, 0.183)
  capsule(Chest, Neck, 0.155)
  capsule(Head, Head, 0.143)
  for (const leg of legs) {
    capsule(leg.arm, leg.elbow, 0.082)
    // A raised palm bends at the wrist. Sweep the hand separately so the
    // leaves meet the actual fingers and the inside of the bend stays clear.
    capsule(leg.elbow, leg.hand, 0.068)
    capsule(leg.hand, leg.tips, 0.055)
    capsule(leg.thigh, leg.knee, 0.095)
    capsule(leg.knee, leg.foot, 0.073)
    capsule(leg.foot, leg.toe, 0.069)
  }
  // In first person, keep the complete local pose for instant camera
  // changes. Only propagate world matrices along swept contact chains.
  const needed = new Set()
  for (const { from, to } of body) {
    for (let bone of [from, to]) {
      while (bone && bone !== world) {
        needed.add(bone)
        bone = bone.parent
      }
    }
  }
  const contactBones = []
  actor.traverse(bone => {
    if (needed.has(bone)) contactBones.push(bone)
  })
  // A long running stride can leave the rear foot over half a metre
  // behind the brace. Blending joint rotations alone cuts through the
  // ground as the hips sink. Bring each shoe in on its own short arc.
  const entry = legs.map(() => ({ from: new V(), start: new Q(), duration: 0 }))
  const local = new Q(), shoeQ = new Q(), thighQ = new Q(), kneeQ = new Q(), footQ = new Q()
  const up = new V(0, 1, 0), wallToActor = new Q()
  const arcDuration = 0.183
  let approach
  function braceFeet(r, heading, dt, distance) {
    if (r !== approach) {
      approach = r
      for (let i = 0; i < 2; i++) {
        const shoe = r.points[3 + i], e = entry[i]
        e.duration = 0
        if (!(dt > 0 && dt < 0.15 && distance < 0.85)) continue
        // The previous contact frame is still in world space until
        // contacts() propagates this pose, even in first person.
        legs[i].foot.matrixWorld.decompose(e.from, e.start, delta)
        delta.set(r.x + r.dx * shoe[0] - r.dz * shoe[2], r.base + shoe[1], r.z + r.dz * shoe[0] + r.dx * shoe[2])
        const gap = e.from.distanceTo(delta)
        e.duration = clamp(gap * 0.24, 0.099, arcDuration)
        e.lift = 0.06 * smooth(0.11, 0.53, gap)
      }
    }
    // A quick retreat ends when the stride has settled and the rock
    // animation has unwound. Finish the arc within that shorter window.
    const start = (r.age + r.time) * 0.5
    const finish = max(r.walkBlend, 2 * start)
    const retreat = r.reverse ? clamp((r.age - start) / (finish - start)) : 0
    const [d, y, x] = r.body
    // The scanned knee guide takes precedence at an undercut face.
    const free = smooth(0.02, 0.18, r.front) * smooth(0, 0.047, r.age)
    local.copy(actor.quaternion).invert()
    wallToActor.setFromAxisAngle(up, r.aim - heading)
    for (let i = 0; i < 2; i++) {
      const e = entry[i]
      if (r.age >= e.duration) continue
      const v = r.age / e.duration
      const w = free * smooth(1, 0.68, v) * smooth(1, 0.64, retreat)
      if (!w) continue
      const leg = legs[i], shoe = r.points[3 + i]
      const u = smooth(0, 1, v + retreat * max(0, 1 - finish / e.duration))
      leg.ankle.copy(e.from).sub(actor.position).applyQuaternion(local)
      leg.ankle.lerp(delta.set(shoe[2] - x, 0.92 + shoe[1] - y, d - shoe[0]).applyQuaternion(wallToActor), u)
      leg.ankle.y += e.lift * 4 * u * (1 - u)
      leg.angles.set(shoe[3], -leg.sign * 0.12, 0)
      rot.setFromEuler(leg.angles).premultiply(wallToActor)
      shoeQ.copy(e.start).premultiply(local).slerp(rot, u)
      leg.angles.setFromQuaternion(shoeQ)
      thighQ.copy(leg.thigh.quaternion)
      kneeQ.copy(leg.knee.quaternion)
      footQ.copy(leg.foot.quaternion)
      solve(leg)
      leg.thigh.quaternion.slerp(thighQ, 1 - w)
      leg.knee.quaternion.slerp(kneeQ, 1 - w)
      leg.foot.quaternion.slerp(footQ, 1 - w)
    }
  }
  function pose(p, time) {
    const distance = Math.hypot(actor.position.x - p.x, actor.position.z - p.z)
    transition.begin(p, time - lastTime, distance)
    const soles = u.soles.value
    soles.set(100, 100, 100, 100)
    const y = standingHeight(p)
    const heading = p.heading,
      dt = time - lastTime
    const pace = Math.hypot(p.vx, p.vz)
    if (dt > 0 && dt < 0.19) {
      const ease = 1 - Math.exp(-dt * 9)
      turn +=
        (clamp(atan2(sin(heading - lastHeading), cos(heading - lastHeading)) / dt, -5, 5) - turn) * ease
      acceleration += (clamp((pace - speed) / dt, -9, 9) - acceleration) * ease
    } else if (dt !== 0) turn = acceleration = 0
    lastTime = time
    lastHeading = heading
    speed = pace
    actor.position.set(p.x, y + p.lift, p.z)
    actor.rotation.set(0, heading, 0, 'YXZ')
    jumpPose(p, jump)
    place(p, time, y, soles, jump)
    const pivot = followTurn(p, dt, distance, legs[0], legs[1], pace)
    const freeLook = 1 - pivot.weight
    const landWeight = 1 - p.swimBlend
    const { load, drive: thrust, reach, tuck } = jump
    const brace = jump.brace
    const surge = (p.surge || 0) * (1 - reach) * landWeight
    // Fade the last fraction before physics recenters the resting foot clock.
    const gait = p.stride * (1 - reach) * landWeight * smooth(0.12, 0.38, p.stride)
    const phi = (tau * p.gaitDistance) / 1.5
    const jog = p.running * gait,
      wade = smooth(0.04, 0.82, p.depth) * gait
    // Midstance happens sooner on a run. Absorb the landing, then
    // extend through push-off while the other heel recovers.
    const compression = cos(2 * phi - 1.72)
    const sway = sin(phi + 0.12 + 0.47 * p.running) * gait
    const swing = cos(phi - 0.19) * gait
    const rest = (1 - gait) * (1 - reach) * landWeight
    const weight = sin(time * 0.72 + 0.67 * sin(time * 0.33)) * rest
    const swayIdle = 0.032 * weight + .004 * rest * sin(time * 1.4)
    const breath = sin(time * 1.87 + 0.23 * sin(time * 0.61))
    const toss = p.throwTime
    // Take ownership once, not twice. Dropping the windup weight before
    // release used to pull the running arm back into the middle of a throw.
    const throwing = smooth(0, 0.104, toss) * (1 - smooth(0.242, 0.64, toss))
    const cock = smooth(0, 0.102, toss) * (1 - smooth(0.067, 0.216, toss))
    const release = smooth(0.089, 0.232, toss) * (1 - smooth(0.232, 0.64, toss))
    // When the camera orbits to the front, ease back to looking ahead.
    // Crossing the +/- pi seam must not snap the neck to the other side.
    const gaze = atan2(sin(p.yaw - heading), cos(p.yaw - heading))
    const sight = clamp(gaze, -1.34, 1.34) * (1 - smooth(1.55, 2.93, Math.abs(gaze)))
    const resetLook = dt < 0 || dt >= 0.19 || distance > 0.76
    const view = scan(sight, dt, resetLook)
    const ribs = followLook(sight, dt, resetLook)
    const pitch = glance(clamp(p.pitch, -0.95, 0.95), dt, resetLook)
    const bank = turn * min(1, pace * 0.39) * landWeight * (1 - .55 * reach)
    const cycle = p.gaitDistance / 1.5
    const natural = gait * (1 - .72 * wade) * (1 - throwing)
    const pelvisYaw = capture('pelvis', cycle, p.running)
    const chestYaw = capture('torso', cycle, p.running)
    const settle = smooth(.09,.2,p.landedAgo) * (1-smooth(.2,.39,p.landedAgo)) * landWeight
    const lag = sin(phi - .32) * gait
    // Let the hands keep traveling past foot contact and ease back
    // into the stride after the knees have taken the load.
    const follow = p.launchSpeed > 0 && !p.airborne
      ? (1 - smooth(.035,.285,p.landedAgo)) * (1 - reach) : 0
    const armReach = reach + .61 * follow
    const push = thrust * p.approach
    // Incline loads the hip extensors. On a descent keep the torso
    // nearer vertical, sink back and let the support knee do the braking.
    const uphill = smooth(0.045, 0.48, p.grade) * gait
    const downhill = smooth(0.045, 0.48, -p.grade) * gait
    const stepUp = smooth(0.035, 0.31, p.stepUp) * gait
    const stepDown = smooth(0.035, 0.31, p.stepDown) * gait
    const climbLoad = max(uphill, stepUp)
    const brake = max(downhill, stepDown)
    const lean =
      (0.078 -
        0.042 * rest +
        (0.019 + 0.022 * cos(2 * phi - 0.72)) * gait +
        (0.204 + 0.048 * compression - 0.025 * sin(2 * phi + 0.66)) * jog +
        0.385 * jump.swing +
        0.335 * brace +
        0.058 * reach +
        0.218 * tuck +
        0.069 * push +
        0.15 * jump.catch + 0.14 * jump.prepare +
        0.025 * wade + 0.115 * surge - .036 * settle + 0.007 * acceleration +
        0.009 * acceleration * gait + 0.265 * climbLoad - 0.102 * brake) *
      landWeight
    const twist =
      0.12 * swing + .19 * (pelvisYaw - chestYaw - .12 * cos(phi)) * natural +
      0.013 * jog * cos(phi + 0.35) +
      0.24 * cock -
      0.26 * release +
      0.155 * p.lead * (push + 0.24 * thrust - 0.34 * jump.flare)
    // Carry weight over the support leg. Counter-rotate the rib cage
    // against the pelvis and split gaze between the neck and skull.
    Hips.position.copy(root)
    Hips.position.x +=
      (0.037 - 0.021 * p.running) * sway + swayIdle + 0.027 * p.lead * (load - push + 0.56 * brace)
    Hips.position.z +=
      -0.011 * rest + 0.115 * load + 0.096 * brace - 0.021 * gait - 0.041 * jog - 0.042 * jump.air
    Hips.position.z += 0.047 * brake - 0.029 * climbLoad
    Hips.rotation.set(
      -0.015 - 0.28 * lean,
      0.111 * swing + .31 * (pelvisYaw - .085 * cos(phi)) * natural - 0.042 * jog * cos(phi - 0.56) + 0.178 * p.lead * push + 0.028 * weight,
      -0.056 * sway + 0.019 * bank - 0.025 * weight + 0.061 * p.lead * push,
    )
    Spine.rotation.set(
      -0.42 * lean + 0.012 * breath,
      (-0.89 * twist + 0.097 * ribs) * freeLook + 0.47 * pivot.chest,
      0.084 * sway + 0.020 * bank + 0.041 * weight,
    )
    Chest.rotation.set(
      -0.3 * lean + 0.017 * breath,
      (-twist + 0.062 * ribs) * freeLook + 0.53 * pivot.chest,
      0.014 * sway + 0.016 * bank - 0.09 * p.lead * push,
    )
    Neck.rotation.set(
      0.28 * lean + 0.055 * pitch - 0.047 * brace - 0.068 * brake - 0.044 * stepUp,
      (0.21 * view + 0.047 * swing) * freeLook + 0.37 * pivot.neck,
      -0.009 * bank - 0.014 * sway,
    )
    Head.rotation.set(
      0.028 + 0.44 * lean + 0.22 * pitch + 0.009 * sin(time * 1.54) - 0.072 * tuck - 0.16 * jump.prepare,
      (0.36 * view + 0.052 * swing + 0.032 * turn + .009 * lag) * freeLook + 0.63 * pivot.neck,
      -0.033 * bank - 0.027 * sway - .013 * weight,
    )
    // The ends carry a little momentum while the roots stay on the head.
    Locks.rotation.set(
      (0.022 * sin(time * 3.81) +
        0.053 * sin(2 * phi - 0.74) * gait +
        0.012 * acceleration +
        0.1 * brace -
        0.029 * p.vy) *
        landWeight -
        0.14 * p.swimBlend,
      0.031 * sin(time * 2.54) - 0.033 * turn,
      0.026 * sin(time * 3.16 + 0.3) + 0.035 * sway,
    )

    const left = legs[0],
      right = legs[1]
    const support = 1 - left.lift,
      other = 1 - right.lift
    const bed = (support * (left.pose.y - y) + other * (right.pose.y - y)) / max(1, support + other)
    const heightGap = clamp(right.pose.y - left.pose.y, -0.19, 0.19) * min(support, other)
    Hips.rotation.z += heightGap * 0.35
    Chest.rotation.z -= heightGap * 0.25
    const strideDrop = 0.021 + 0.022 * cos(2 * phi - 0.26)
    const runDrop = 0.035 + 0.037 * compression
    let pelvis =
      root.y -
      0.022 +
      0.024 * rest +
      0.004 * breath -
      strideDrop * gait -
      (runDrop - strideDrop) * jog -
      0.182 * brace - 0.076 * surge -
      0.147 * load -
      0.042 * tuck +
      0.046 * jump.roll -
      0.022 * jump.catch - 0.042 * jump.prepare +
      bed - 0.032 * climbLoad - 0.067 * brake - pivot.drop
    // Reach down progressively while the upper foot is still loaded.
    // Work in world heights so crossing a triangle edge doesn't instantly
    // move the pelvis. The trailing leg is free to fold after toe-off.
    for (const leg of legs) {
      if (!leg.active || p.airborne || p.swimming) continue
      const stance = leg === left ? right : left
      const drop = stance.pose.y - leg.goal.y
      if (drop > 0.05 && !stance.active) {
        const lower = drop * smooth(0.28, 0.97, leg.progress)
        pelvis = min(pelvis, stance.pose.y - y + root.y - 0.046 - lower)
      }
    }
    const grounded =
      !p.airborne && !p.climb && !p.launchIn && !p.swimming && !p.swimBlend && p.landedAgo > 0.32
    const origin = y + p.lift
    const falling = p.airborne && !p.launchSpeed
    const continuing =
      (grounded || falling) && dt >= 0 && dt < 0.15 && Math.abs(pelvis + origin - hipHeight) < 0.5
    // Bound the transfer in world space before adjusting the swing leg.
    // Otherwise a rapid release of the reach ceiling at toe-off can
    // raise the recovering ankle with a single frame of false hip lift.
    if (continuing) {
      const up = falling ? 0 : min(2.1, max(0, hipSpeed) + 24 * dt)
      const down = falling ? max(2.35, -p.vy + 1) : 2.35
      // A redraw of the same instant must start the IK solve from the
      // same input, including the clearance allowance at the knee.
      pelvis =
        dt === 0
          ? hipTarget
          : clamp(pelvis, hipHeight - origin - down * dt, hipHeight - origin + up * dt)
    }
    hipTarget = pelvis
    // Limit extension using the actual displaced hip on each side, in 3D.
    // A small reserve prevents the knee from snapping completely straight.
    for (let i = 0; i < 2; i++) {
      const leg = legs[i]
      const { sign, thigh, ankle, arm, elbow, hand, clavicle } = leg
      delta.copy(thigh.position).applyQuaternion(Hips.quaternion)
      const dx = ankle.x - Hips.position.x - delta.x,
        dz = ankle.z - Hips.position.z - delta.z
      const extension = leg.a + leg.b - 0.004
      const available = sqrt(max(0.19, extension * extension - dx * dx - dz * dz))
      // In recovery let the ankle follow the hip. A foot that has
      // already lifted should never pull the head down over a slope.
      const limit = ankle.y - delta.y + available
      if (leg.lift > 0) {
        const release = 0.23 + 0.24 * climbLoad * (1 - leg.progress)
        ankle.y += max(0, pelvis + 0.009 - limit) * smooth(0, release, leg.lift)
      }
      const ceiling = ankle.y - delta.y + available
      const reserve = max(0, 0.036 - Math.abs(pelvis - ceiling))
      pelvis = min(pelvis, ceiling) - (reserve * reserve) / 0.144

      // Elbow flexion trails shoulder reversal. Fingers curl into a loose
      // fist during a sprint and open on release and when paddling.
      const drive = -sign * cos(phi - 0.32) * (0.398 * gait + 0.207 * jog - 0.11 * wade)
      const reachArm = sign > 0 ? 1 : 0
      const lift = 0.33 * reach + thrust * (0.78 - 0.51 * p.lead * sign * p.approach)
      const throwArm = reachArm * (1.33 * release - 0.76 * cock)
      clavicle.rotation.set(
        (drive * 0.104 + throwArm * 0.11) * landWeight,
        sign * (0.185 * drive + .028 * lag + 0.11 * throwArm) * landWeight,
        sign * (0.07 * lift + 0.04 * wade + 0.04 * brace + 0.021 * breath) * landWeight,
      )
      arm.rotation.set(
        -0.09 + drive + throwArm - 0.38 * jump.swing + 0.39 * lean + 0.02 * breath,
        -sign * (0.106 + 0.155 * jog) + reachArm * 0.27 * release,
        sign *
          (-0.444 +
            0.024 * rest +
            0.21 * wade +
            0.088 * jog +
            0.018 * Math.abs(bank) +
            reachArm * (0.59 * cock + 0.164 * release)),
        'XZY',
      )
      const flex = -sign * sin(phi + 0.72)
      elbow.rotation.set(
        -0.47 +
          0.019 * rest * breath + .035 * rest * sign * weight +
          0.11 * gait +
          0.586 * jog +
          0.074 * wade +
          0.14 * flex * gait +
          reachArm * (0.99 * cock - 0.17 * release),
        sign * (0.041 + 0.234 * jog),
        -sign * (0.15 + 0.128 * jog),
      )
      hand.rotation.set(
        -0.152 + 0.099 * drive + 0.047 * flex * gait + 0.105 * reach - 0.059 * thrust,
        sign * (0.15 + .105 * rest + 0.085 * flex * gait),
        sign * (0.073 - .05 * rest + .036 * sign * lag + .02 * rest * breath),
      )
      // Calibrate against this rig's bent rest arms. Work relative to the
      // trunk so the forward hand can sweep inward as the elbow draws back.
      const free = 1 - reachArm * throwing
      if (gait * free > 0) {
        const axis = axes[i]
        const armPhase = sign * cos(phi + 0.14 - 0.36 * p.running)
        const baseDrive = -0.135 - 0.282 * armPhase + p.running * (-0.305 - 0.202 * armPhase)
        const baseFlex =
          0.48 - 0.092 * armPhase + 0.116 * flex + p.running * (1.073 - 0.046 * armPhase - 0.027 * flex)
        const captured = capture(i ? 'Rswing' : 'Lswing',cycle,p.running)
        const bend = capture(i ? 'Rbend' : 'Lbend',cycle,p.running)
        const share = (.46 + .22 * p.running) * (1 - .72 * wade)
        const driveAngle = baseDrive + share * (captured - baseDrive) - .055 * wade
        const flexion = baseFlex + share * (bend - baseFlex) + .13 * wade
        const across = sign * (0.08 + 0.18 * p.running - 0.046 * armPhase)
        const out = sign * (0.159 + 0.068 * p.running + 0.17 * wade + 0.013 * Math.abs(bank))
        shoulder
          .copy(Hips.quaternion)
          .multiply(Spine.quaternion)
          .multiply(Chest.quaternion)
          .multiply(clavicle.quaternion)
          .invert()
        armTarget
          .setFromEuler(armAngle.set(driveAngle, across, out, 'XZY'))
          .multiply(axis.arm)
          .premultiply(shoulder)
        arm.quaternion.slerp(armTarget, gait * free)
        elbow.quaternion.slerp(armTarget.setFromAxisAngle(axis.x, flexion - axis.flex), gait * free)
      }
      swingArms(p, i, jump, lean, armReach * landWeight * free)
      applyTake(p, i, gait * (1 - follow), free, jump, landWeight)
      // Free the arms a little for lateral balance on the way down.
      arm.rotateZ(sign * (0.12 * brake + 0.37 * surge) * free)
      elbow.rotateX(0.28 * surge * free)
      // Small delayed wrist response survives the mocap layer.
      hand.rotateX(free * (sign * .047 * lag - .082 * brace + .05 * settle + .012 * rest * breath))
      // Let the fingertips lead the grip. The right hand opens as the
      // pebble leaves it, even if the player is running or jumping.
      const loose = 0.444 + 0.010 * breath + .006 * sign + gait * (0.041 + 0.031 * flex) + 0.147 * jog - 0.1 * wade
      const grip = loose + (1 - loose) * max(jump.grip, reachArm * cock * 0.8)
      const curl = grip + (0.08 - grip) * reachArm * release
      if (p.swimBlend < 1 || p.climb) leg.poseHand(curl)
    }
    if (!continuing) hipSpeed = 0
    else if (dt > 0) hipSpeed = (pelvis + origin - hipHeight) / dt
    hipHeight = pelvis + origin
    Hips.position.y = pelvis
    legs.forEach(solve)
    carry(p, dt, distance)
    const shield = guard(p, time, y)
    Neck.rotateX(-0.12 * shield)
    Head.rotateX(-0.09 * shield)
    if (p.climb) {
      climbPose(p.climb, p.heading)
      soles.set(100, 100, 100, 100)
    } else if (p.swimBlend > 0) {
      swimPose(p, y, time, turn)
      // Existing stroke tracks have two shared hinges. Supply all digits
      // at the same stroke phase, including during a transition into a dive.
      const t = p.stroke % 1
      const scoop = smooth(0.05,0.22,t) * (1-smooth(0.3,0.52,t))
      for (const leg of legs) leg.poseHand(.034+.157*scoop+.074*(1-p.effort),smooth(0,1,p.swimBlend))
      soles.set(100, 100, 100, 100)
    }
    transition.apply()
    const r = p.climb
    if (r?.walkBlend && !r.cascade && r.age < arcDuration && (r.kind === 'mantle' || r.kind === 'wall'))
      braceFeet(r, heading, dt, distance)
    else approach = null
  }

  function contacts(show) {
    if (show) actor.updateMatrixWorld(true)
    else for (const bone of contactBones) bone.updateWorldMatrix(false, false)
    for (const part of body) {
      part.a.setFromMatrixPosition(part.from.matrixWorld)
      part.b.setFromMatrixPosition(part.to.matrixWorld)
    }
  }

  // The creek ticks before the chase camera decides whether to display
  // the rig. Solve this frame's gait and climb grips once in either view.
  let prepared
  function contactPose(p, time) {
    pose(p, time)
    contacts(false)
    prepared = p
    return body
  }

  function update(p, time, show) {
    if (prepared === p && lastTime === time) {
      if (show) actor.updateMatrixWorld(true)
    } else {
      pose(p, time)
      contacts(show)
    }
    prepared = null
    actor.visible = show
    if (!show || p.support) u.soles.value.set(100, 100, 100, 100)
    // Track the moving heel even on the swing leg. The locked sole
    // separately controls whether there is a contact on the sand.
    if (u.heels) {
      for (let i = 0; i < 2; i++) {
        const heel = u.heels.value[i]
        if (show) heel.set(0, -0.023, 0.022).applyMatrix4(legs[i].foot.matrixWorld)
        else heel.set(0, -100, 0)
      }
    }
  }
  return {
    update, contactPose,
    actor,
    body,
    // Blend the rendered stone from the closing fingers to its ballistic
    // path. Physics, impact time and the first-person trajectory are shared.
    followGrip(p, position) {
      if (!actor.visible || p.swimming || p.throwTime >= 0.26) return
      joints.FingersR.getWorldPosition(delta)
      position.lerp(delta, 1 - smooth(0.133, 0.26, p.throwTime))
    },
    dispose() {
      skins.forEach((s) => s.dispose())
    },
  }
}
