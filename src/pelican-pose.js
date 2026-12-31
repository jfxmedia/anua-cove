import { Quaternion, Vector3 } from 'three'
import { clamp, smooth } from './coast.js'
import { wingPose } from './perching-bird.js'
import { pelican } from './seabird-action.js'

const { abs, cos, sin, PI } = Math
const mix = (a, b, t) => a + (b - a) * t
const up = new Vector3(0, 1, 0), axis = new Vector3(), pad = new Vector3()
const upright = new Quaternion(), yaw = new Quaternion()

// Keep both webs planted throughout the launch crouch. Lift the heel
// before sweeping the toes back against the underside of the tail.
function legs(rig, b, tuck) {
  upright.copy(rig.root.quaternion).invert().multiply(yaw.setFromAxisAngle(up, b.yaw))
  for (const { s, foot, shin } of rig.legs) {
    pad.set(s * rig.stance, 0, -0.041).applyQuaternion(upright)
    foot.position.set(s * 0.057, 0.142, -0.226).lerp(pad, 1 - tuck)
    foot.quaternion.copy(upright)
    foot.rotateX(-2.97 * tuck)
    shin.position.set(0, 0.009, 0).applyQuaternion(foot.quaternion).add(foot.position)
    axis.set(s * rig.stance, rig.body.position.y - 0.103, mix(-0.077, -0.142, tuck))
    axis.sub(shin.position)
    shin.scale.y = axis.length() / 0.108
    shin.quaternion.setFromUnitVectors(up, axis.normalize())
  }
}

function wings(rig, b, open, phase) {
  const glide = clamp(b.glide ?? 0) * smooth(0.35, 0.94, open)
  wingPose(rig, pelican, phase, open, b.bank ?? 0)
  // Hold a slight dihedral and extend the wrist between powered bouts.
  // A braking bird can lift its arm clear without a full downstroke.
  const lift = (1 - smooth(0.13, 0.56, b.air ?? 0)) * smooth(0.13, 0.7, open)
  for (const { s, shoulder, hand } of rig.wings) {
    shoulder.rotation.x = mix(shoulder.rotation.x, -0.055, glide)
    shoulder.rotation.y = mix(shoulder.rotation.y, s * 0.024, glide)
    shoulder.rotation.z = mix(mix(shoulder.rotation.z, s * 0.048, glide), s * 0.45, lift)
    hand.rotation.x = mix(hand.rotation.x, 0.026, glide)
    hand.rotation.y = mix(hand.rotation.y, s * 0.025, glide)
    hand.rotation.z = mix(hand.rotation.z, -s * 0.089, glide)
  }
}

export function posePelican(rig, b, t) {
  const { root, body, head, neck, tail, jaw, blink } = rig
  const air = clamp(b.air ?? 0), stand = 1 - air
  const phase = b.phase ?? 0, bank = b.bank ?? 0
  const open = clamp(b.open ?? 0)
  const beat = open * (1 - clamp(b.glide ?? 0)) * sin(phase)
  const crouch = stand * clamp(b.crouch ?? 0)
  const preen = stand * clamp(b.preen ?? 0)
  const stretch = stand * clamp(b.stretch ?? 0)
  const alert = stand * clamp(b.alert ?? 0)
  const breath = sin(2.43 * t) * stand
  root.position.set(b.x, b.y, b.z)
  root.rotation.set(b.pitch ?? 0, b.yaw, bank, 'YXZ')
  const height = mix(0.261, 0.226, air) + 0.004 * breath - 0.050 * crouch + 0.009 * beat
  body.position.set(0, height, -0.008 + 0.042 * crouch)
  body.rotation.x = -0.21 * stand + 0.14 * crouch + 0.017 * breath + 0.015 * beat - 0.063 * stretch
  tail.rotation.set(0.12 * stand + 0.072 * beat - 0.21 * crouch + 0.14 * stretch, -0.43 * bank, 0)
  tail.scale.x = 0.76 + 0.46 * open + 0.36 * abs(bank)
  legs(rig, b, smooth(0.12, 0.86, air))
  wings(rig, b, open, phase)

  // The bill clears the shoulder on the outward sweep. Bring the tip
  // down only at the end of the turn to comb the folded scapulars.
  const turn = smooth(0, 0.79, preen)
  const comb = smooth(0.68, 1, preen)
  const stroke = comb * sin(7.2 * t)
  const look = clamp(b.look ?? 0, -1.3, 1.3) * (1 - stretch)
  const nod = clamp(b.nod ?? 0, -0.3, 0.51)
  const pitch = mix(mix(0.52 + nod, -1.89, stretch), 0.046 + 0.34 * nod, air)
  head.rotation.set(mix(pitch, 0.135, turn) + 0.63 * comb + 0.016 * stroke,
    mix(look, 3.19, turn) + 0.014 * stroke, -0.62 * bank, 'YXZ')
  head.position.set(
    mix(0.053 * sin(look), 0.143, turn),
    height + mix(0.449, 0.212, air) - 0.042 * crouch - 0.099 * comb + 0.003 * breath
      + 0.088 * stretch + 0.036 * alert,
    mix(0.15 + 0.07 * nod, 0.181, air) - 0.092 * turn + 0.062 * crouch - 0.12 * stretch,
  )
  jaw.rotation.x = 0.36 * clamp(b.gape ?? 0) + 0.043 * (comb + stroke)
  blink.visible = (b.blink ?? 0) > 0.025
  blink.scale.y = clamp(b.blink ?? 0, 0.025, 1)

  // Retract the curved neck into the breast in level flight, keeping
  // both the nape and the breast buried in adjoining feather tracts.
  neck.position.set(0, 0.071, 0.168).applyQuaternion(body.quaternion).add(body.position)
  axis.set(0, -0.015, -0.031).applyQuaternion(head.quaternion)
    .add(head.position).sub(neck.position)
  neck.scale.set(1 + 0.12 * air, axis.length() / 0.348, 1 + 0.15 * air)
  neck.quaternion.setFromUnitVectors(up, axis.normalize())
}
