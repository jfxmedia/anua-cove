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
      arm: joints['Arm' + id],
      elbow: joints['Elbow' + id],
      hand: joints['Hand' + id],
      a: knee.position.length(),
      b: foot.position.length(),
      upper: knee.position.clone().normalize(),
      lower: foot.position.clone().normalize(),
      ankle: new V(),
      contact: new V(),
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
  const swimPose = swimmer(actor, joints, legs, root)
  function update(p, time, show) {
    actor.visible = show
    const y = land(p.x, p.z)
    u.soles.value.set(100, 100, 100, 100)
    if (!show) return
    const facing = p.heading
    const c = cos(facing),
      s = sin(facing)
    actor.position.set(p.x, y + p.lift, p.z)
    const fly = smooth(0.0, 0.24, p.lift),
      brace = p.landing
    actor.rotation.set(0, facing, 0, 'YXZ')
    const gait = p.stride * (1 - 0.79 * fly),
      cycle = p.strideMetres / 1.5
    const phi = tau * cycle,
      sway = sin(phi) * gait
    const jog = p.running * gait
    const effort = clamp(p.depth * 1.6)
    const swing = cos(phi - 0.24) * gait
    const toss = p.throwTime
    const release = toss < 0.63 ? sin(PI * (0.24 + (0.76 * toss) / 0.63)) ** 2 : 0
    Hips.position.copy(root)
    Hips.position.x += 0.025 * sway
    Hips.rotation.set(-0.025, 0.11 * swing, -0.042 * sway)
    Chest.rotation.set(
      -0.02 - 0.14 * fly - 0.19 * brace - 0.11 * jog + 0.009 * sin(time * 2.3),
      -0.245 * swing + 0.22 * release,
      0.069 * sway,
    )
    Head.rotation.set(
      0.018 + 0.075 * jog - 0.14 * p.pitch + 0.013 * sin(time * 1.7),
      0.08 * swing +
        clamp(atan2(sin(p.yaw - facing), cos(p.yaw - facing)), -0.75, 0.75) * 0.54 -
        0.2 * release,
      -0.02 * sway,
    )
    let pelvis =
      root.y -
      0.014 -
      0.118 * brace -
      0.035 * fly +
      0.003 * sin(time * 2.4) -
      0.027 * gait -
      0.035 * cos(phi * 2) * gait -
      0.024 * jog
    legs.forEach((leg, i) => {
      const { sign, ankle, angles, contact, arm, elbow, hand } = leg
      const f = (cycle + (i === 0 ? 0.5 : 0)) % 1
      const air = clamp((f - 0.48) / 0.52)
      const lift = sin(PI * air) ** 2 * gait
      const stride =
        (f < 0.48 ? 0.36 - 1.5 * f : -0.36 + 0.72 * smooth(0, 1, air) - 0.035 * sin(tau * air)) * gait
      const ax = sign * (0.124 - 0.034 * gait),
        az = -stride + 0.024 + fly * (i ? 0.19 : -0.07)
      const wx = p.x + c * ax + s * az,
        wz = p.z - s * ax + c * az
      const bed = (1 - fly) * land(wx, wz) + fly * y
      const slope = (land(wx + s * 0.095, wz + c * 0.095) - land(wx - s * 0.095, wz - c * 0.095)) / 0.19
      const roll = (land(wx + c * 0.075, wz - s * 0.075) - land(wx - c * 0.075, wz + s * 0.075)) / 0.15
      const kick = fly * (i ? 0.124 : 0.236) + lift * (0.146 + 0.058 * jog + 0.097 * effort)
      const heel = -0.51 * fly + 0.26 * cos(phi + (i === 0 ? PI : 0)) * gait - 0.47 * lift
      ankle.set(ax, bed - y + 0.073 + kick + max(0, -heel) * 0.104, az)
      angles.set(
        heel - clamp(atan2(slope, 1), -0.37, 0.37),
        -sign * 0.07,
        clamp(atan2(roll, 1), -0.24, 0.24),
      )
      contact.set(wx - 0.05 * s, bed, wz - 0.05 * c)
      if (!p.airborne && kick < 0.055) {
        if (i === 0) {
          u.soles.value.x = contact.x
          u.soles.value.y = contact.z
        } else {
          u.soles.value.z = contact.x
          u.soles.value.w = contact.z
        }
      }
      if (lift < 0.05) {
        const len = leg.a + leg.b - 0.002
        pelvis = min(pelvis, ankle.y + sqrt(max(0.36, len * len - stride * stride)))
      }
      // Fold the A-pose down, then swing opposite the planting foot.
      const follow = -sign * swing * (0.48 + 0.26 * jog) * (1 - 0.32 * effort)
      const flick = i ? release : 0
      arm.rotation.set(
        -0.13 + follow + 1.05 * flick + fly * (i ? -0.38 : 0.43) - 0.35 * brace,
        -sign * 0.09,
        sign * (-0.502 + 0.64 * fly + 0.32 * brace + 0.065 * lift + 0.11 * flick),
        'XZY',
      )
      elbow.rotation.set(
        -0.47 + 0.6 * fly + 0.15 * gait + 0.54 * jog + 0.16 * max(0, follow) + 0.41 * flick,
        sign * 0.026,
        -sign * 0.147,
      )
      hand.rotation.set(-0.24, sign * 0.14, sign * 0.065)
    })
    Hips.position.y = pelvis
    legs.forEach(solve)
    if (p.swimBlend > 0) {
      swimPose(p, y)
      u.soles.value.set(100, 100, 100, 100)
    }
  }
  return {
    update,
    actor,
    dispose() {
      skins.forEach((s) => s.dispose())
    },
  }
}
