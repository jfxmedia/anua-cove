import { strides } from './stride.js'
import { swimmer } from './swim-pose.js'
import * as T from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { land, clamp, smooth } from './coast.js'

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
    bend.set(sign * 0.057, 0, -1)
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
  const swimPose = swimmer(actor, joints, legs, root)
  const { Spine, Neck, Locks } = joints
  let lastHeading = 0,
    lastTime = -Infinity,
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
    capsule(leg.elbow, leg.fingers, 0.068)
    capsule(leg.thigh, leg.knee, 0.095)
    capsule(leg.knee, leg.foot, 0.073)
    capsule(leg.foot, leg.toe, 0.069)
  }
  function update(p, time, show) {
    actor.visible = show
    const soles = u.soles.value
    soles.set(100, 100, 100, 100)
    const y = land(p.x, p.z)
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
    place(p, time, y, soles)
    const landWeight = 1 - p.swimBlend
    const fly = smooth(0, 0.24, p.lift)
    const brace = p.landing
    const gait = p.stride * (1 - fly) * landWeight
    const phi = (tau * p.gaitDistance) / 1.5
    const jog = p.running * gait,
      wade = smooth(0.04, 0.82, p.depth) * gait
    const sway = sin(phi - 0.09) * gait
    const swing = cos(phi - 0.19) * gait
    const swayIdle = sin(time * 1.14) * 0.008 * (1 - gait)
    const breath = sin(time * 1.87 + 0.23 * sin(time * 0.61))
    const toss = p.throwTime
    const cock = smooth(0, 0.078, toss) * (1 - smooth(0.078, 0.212, toss))
    const release = smooth(0.081, 0.223, toss) * (1 - smooth(0.225, 0.64, toss))
    // When the camera orbits to the front, ease back to looking ahead.
    // Crossing the +/- pi seam must not snap the neck to the other side.
    const gaze = atan2(sin(p.yaw - heading), cos(p.yaw - heading))
    const view = clamp(gaze, -1.34, 1.34) * (1 - smooth(1.55, 2.93, Math.abs(gaze)))
    const pitch = clamp(p.pitch, -0.95, 0.95)
    const bank = turn * min(1, pace * 0.39) * landWeight
    const lean =
      (0.04 * gait + 0.109 * jog + 0.24 * brace + 0.171 * fly + 0.007 * acceleration) * landWeight
    const twist = 0.13 * swing + 0.24 * cock - 0.26 * release
    // Carry weight over the support leg. Counter-rotate the rib cage
    // against the pelvis and split gaze between the neck and skull.
    Hips.position.copy(root)
    Hips.position.x += 0.033 * sway + swayIdle
    Hips.rotation.set(-0.018 - 0.21 * lean, 0.107 * swing, -0.045 * sway + 0.019 * bank)
    Spine.rotation.set(
      -0.43 * lean + 0.006 * breath,
      -0.89 * twist + 0.097 * view,
      0.066 * sway + 0.014 * bank,
    )
    Chest.rotation.set(-0.36 * lean + 0.008 * breath, -twist + 0.062 * view, 0.014 * sway + 0.012 * bank)
    Neck.rotation.set(
      0.28 * lean + 0.055 * pitch,
      0.21 * view + 0.047 * swing,
      -0.009 * bank - 0.014 * sway,
    )
    Head.rotation.set(
      0.028 + 0.39 * lean + 0.22 * pitch + 0.009 * sin(time * 1.54),
      0.36 * view + 0.038 * swing + 0.041 * turn,
      -0.024 * bank - 0.018 * sway,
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
    const strideDrop = 0.038 + 0.03 * cos(2 * phi - 0.24)
    let pelvis =
      root.y -
      0.012 +
      0.0025 * breath -
      strideDrop * gait -
      0.015 * jog -
      0.125 * brace -
      0.029 * fly +
      0.78 * bed
    // Limit extension using the actual displaced hip on each side, in 3D.
    // A small reserve prevents the knee from snapping completely straight.
    for (const leg of legs) {
      const { sign, thigh, ankle, arm, elbow, hand, clavicle, fingers, tips } = leg
      delta.copy(thigh.position).applyQuaternion(Hips.quaternion)
      const dx = ankle.x - Hips.position.x - delta.x,
        dz = ankle.z - Hips.position.z - delta.z
      const reach = leg.a + leg.b - 0.003
      pelvis = min(pelvis, ankle.y - delta.y + sqrt(max(0.19, reach * reach - dx * dx - dz * dz)))

      // Elbow flexion trails shoulder reversal. Fingers curl into a loose
      // fist during a sprint and open on release and when paddling.
      const drive = -sign * cos(phi - 0.32) * (0.398 * gait + 0.207 * jog - 0.11 * wade)
      const reachArm = sign > 0 ? 1 : 0
      const lift = fly * (0.62 + 0.37 * clamp((p.vy + 2) / 4))
      const throwArm = reachArm * (1.33 * release - 0.76 * cock)
      clavicle.rotation.set(
        (drive * 0.104 + throwArm * 0.11) * landWeight,
        sign * (0.16 * drive + 0.11 * throwArm) * landWeight,
        sign * (0.07 * lift + 0.04 * wade + 0.04 * brace + 0.021 * breath) * landWeight,
      )
      arm.rotation.set(
        -0.09 +
          drive +
          throwArm +
          lift * (sign < 0 ? -0.34 : 1.02) -
          0.51 * brace -
          0.11 * lean +
          0.02 * breath,
        -sign * (0.106 + 0.155 * jog) + reachArm * 0.27 * release,
        sign *
          (-0.444 +
            0.21 * wade +
            0.14 * brace +
            0.43 * fly +
            0.088 * jog +
            0.018 * Math.abs(bank) +
            reachArm * (0.59 * cock + 0.164 * release)),
        'XZY',
      )
      const flex = -sign * sin(phi + 0.72)
      elbow.rotation.set(
        -0.565 +
          0.178 * gait +
          0.586 * jog +
          0.074 * wade +
          0.14 * flex * gait +
          0.404 * lift +
          reachArm * (0.99 * cock - 0.17 * release),
        sign * (0.041 + 0.234 * jog),
        -sign * (0.15 + 0.128 * jog),
      )
      hand.rotation.set(
        -0.152 + 0.099 * drive + 0.135 * fly,
        sign * (0.15 + 0.085 * flex * gait),
        sign * 0.073,
      )
      const curl =
        (0.45 + 0.29 * jog + 0.02 * breath - 0.156 * fly + reachArm * (0.23 * cock - 0.2 * release)) *
        landWeight
      fingers.rotation.set(0.22 * curl, sign * 0.6 * curl, -sign * 0.67 * curl)
      tips.rotation.set(0.32 * curl, sign * 0.71 * curl, -sign * 0.81 * curl)
    }
    Hips.position.y = pelvis
    legs.forEach(solve)
    if (p.swimBlend > 0) {
      swimPose(p, y)
      soles.set(100, 100, 100, 100)
    }
    if (!show) soles.set(100, 100, 100, 100)
    actor.updateMatrixWorld(true)
    for (const part of body) {
      part.a.setFromMatrixPosition(part.from.matrixWorld)
      part.b.setFromMatrixPosition(part.to.matrixWorld)
    }
  }
  return {
    update,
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
