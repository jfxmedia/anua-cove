import { Quaternion, Vector3 } from 'three'
import { clamp, smooth } from './coast.js'
import { wingPose } from './perching-bird.js'
import { tanager, trogon } from './canopy-bird-action.js'

const up = new Vector3(0, 1, 0), axis = new Vector3(), pad = new Vector3()
const upright = new Quaternion(), yaw = new Quaternion(), right = new Vector3(1, 0, 0)
const mix = (a, b, t) => a + t * (b - a)

// Shared by the animation and fruit/prey placement. Transform from the
// foot frame after accounting for the bird's heading, bank and pitch.
export function canopyReach(species, air, out) {
  const large = species === 'trogon'
  return out.set(0, mix(-0.009, large ? 0.060 : 0.047, air),
    mix(large ? 0.075 : 0.052, large ? 0.090 : 0.069, air))
}

// Compensate for banking and pitch before folding the feet aft. In the
// support frame the +X foot points down the slope of the chosen twig.
function legs(rig, b, large, tuck) {
  const delta = (b.site?.yaw ?? b.yaw) - b.yaw
  const slope = b.site?.slope ?? 0
  upright.copy(rig.root.quaternion).invert().multiply(yaw.setFromAxisAngle(up, b.yaw))
  const stance = rig.stance, height = rig.body.position.y
  const spread = clamp(Math.sin(delta), -0.6, 0.6) * Math.sign(Math.cos(delta))
  for (const { foot, shin, s } of rig.legs) {
    const x = s * stance
    const across = x * Math.sqrt(1 - spread ** 2)
    const forward = -x * spread
    pad.set(across, -slope * (across * Math.cos(delta) - forward * Math.sin(delta)), forward)
      .applyQuaternion(upright)
    foot.position.set(x, height - (large ? 0.019 : 0.014), large ? -0.043 : -0.030).lerp(pad, 1 - tuck)
    foot.quaternion.copy(upright)
    foot.rotateX(-2.78 * tuck)
    foot.rotateZ(-Math.atan(slope * Math.cos(delta)) * (1 - tuck))
    shin.position.set(0, 0.002, 0).applyQuaternion(foot.quaternion).add(foot.position)
    axis.set(x, height - (large ? 0.017 : 0.014), (large ? -0.014 : -0.010) * (1 + 0.64 * tuck))
      .sub(shin.position)
    shin.scale.y = axis.length() / 0.020
    shin.quaternion.setFromUnitVectors(up, axis.normalize())
  }
}

export function poseCanopyBird(rig, b, t) {
  const { root, body, tail, head, blink, jaw, bill, neck } = rig
  const large = rig.species === 'trogon'
  const air = clamp(b.air ?? 0), perched = 1 - air
  const open = clamp(b.open ?? 0), phase = b.phase ?? 0
  const bank = b.bank ?? 0, pitch = b.pitch ?? 0
  const feed = clamp(b.feed ?? 0), lean = feed * perched
  const aim = (b.aim ?? 0) * perched
  const bite = (b.bite ?? 0) * perched
  const crouch = clamp(b.crouch ?? 0) * perched * (1 - feed)
  const beat = open * Math.sin(phase)
  const breath = Math.sin((large ? 4.1 : 6.7) * t + 2.3 * (b.id ?? 0)) * perched * (1 - feed)
  root.position.set(b.x, b.y, b.z)
  root.rotation.set(pitch, b.yaw, bank, 'YXZ')

  // Trogons sit upright with a hanging, square-ended tail. A tanager
  // balances much closer to horizontal and lifts its tail as it feeds.
  // On a steep grip the trogon stands a little taller so the uphill
  // wing stays clear of the wood even in a deep crouch.
  const brace = large ? 0.007 * smooth(0.21, 0.7, Math.abs(b.site?.slope ?? 0)) * perched : 0
  const height = brace + mix(large ? 0.046 : 0.039, large ? 0.056 : 0.043, air)
    - 0.008 * crouch - 0.007 * lean + 0.00057 * breath + 0.00165 * beat
  body.position.set(0, height, (large ? 0.014 : 0.009) * lean + 0.004 * crouch + 0.004 * aim)
  const tilt = mix(large ? -0.97 : -0.47, 0.34, feed) * perched
  body.rotation.x = tilt + 0.24 * crouch + 0.012 * breath + 0.023 * beat + 0.16 * aim + 0.052 * bite
  tail.rotation.set((large ? -0.21 : 0.093) * perched + 0.11 * lean + 0.073 * beat
    - 0.13 * crouch + 0.31 * Math.max(0, -pitch), -0.48 * bank, -0.16 * bank)
  tail.scale.x = 1 + 0.32 * Math.abs(bank) + 0.52 * open * perched + 0.14 * lean + 0.12 * aim
  legs(rig, b, large, smooth(0.1, 0.83, air))
  // Steady a tanager's reach below a twig with a small shoulder lift.
  // Keep the planted toes and exact contact point independent of balance.
  const balance = large ? 0 : lean * (0.11 + 0.13 * Math.abs(b.site?.slope ?? 0))
  wingPose(rig, large ? trogon : tanager, phase, Math.max(open, balance), bank)

  // The upper bill, rather than the moving mandible, defines the contact
  // point for the fig cluster and for an insect taken on the wing.
  const nod = (b.nod ?? 0) * (1 - feed) + 1.28 * lean
  const look = (b.look ?? 0) * (1 - feed)
  head.rotation.set(nod, look, -0.43 * bank * (1 - feed) + 0.18 * bite, 'YXZ')
  head.position.set(0,
    brace + mix(large ? 0.095 : 0.064, large ? 0.067 : 0.051, air) - 0.018 * crouch + 0.0004 * breath,
    mix(large ? 0.018 : 0.025, large ? 0.047 : 0.034, air) + 0.012 * crouch + 0.011 * aim)
  if (feed) {
    canopyReach(rig.species, air, axis)
    pad.copy(bill.position).applyAxisAngle(right, 1.28 * perched)
    head.position.lerp(axis.sub(pad), feed)
  }
  jaw.rotation.x = clamp(b.gape ?? 0) * (large ? 0.71 : 0.58)
  blink.visible = (b.blink ?? 0) > 0.04
  blink.scale.y = clamp(b.blink ?? 0, 0.04, 1)
  neck.position.set(0, 0.006, large ? 0.024 : 0.017).applyQuaternion(body.quaternion).add(body.position)
  axis.subVectors(head.position, neck.position)
  const pulse = 1 + 0.135 * Math.sin(Math.PI * clamp(b.gulp ?? 0))
  neck.scale.set(pulse, axis.length() / 0.030, pulse)
  neck.quaternion.setFromUnitVectors(up, axis.normalize())
}
