import { clamp } from './coast.js'
import { frigatebird } from './seabird-action.js'

const { abs, sin, cos, floor, PI } = Math
const mix = (a, b, t) => a + (b - a) * t

// The outer wing stays under load through long glides. Blend the sampled
// shoulder and wrist angles into this trim only while the bird is rowing.
export function poseFrigatebird(rig, b, t) {
  const { root, body, head, jaw, blink, tail, fork, wings } = rig
  const bank = b.bank ?? 0, pitch = b.pitch ?? 0
  // Tail and inside wrist initiate the turn before the body banks.
  const rudder = (b.steer ?? bank) - bank
  const power = clamp(b.flap ?? 0), unload = 1 - clamp(b.open ?? 1)
  const phase = b.phase ?? 0
  const sample = phase / (2 * PI)
  const index = (sample - floor(sample)) * frigatebird.length
  const frame = floor(index)
  const a = frigatebird[frame], next = frigatebird[(frame + 1) % frigatebird.length]
  const angle = (k, trim) => mix(trim, 0.001 * mix(a[k], next[k], index - frame), power)
  const gust = 0.65 * sin(1.27 * t) + 0.35 * sin(2.16 * t + 1.2)
  root.position.set(b.x, b.y, b.z)
  root.rotation.set(pitch, b.yaw, bank, 'YXZ')
  body.position.y = -0.023 * power * cos(phase)
  body.rotation.x = 0.028 * power * sin(phase)
  head.rotation.set(0.092 + (b.nod ?? 0) - 0.72 * pitch - body.rotation.x,
    b.look ?? 0, -0.74 * bank, 'YXZ')
  jaw.rotation.x = 0.16 * clamp(b.gape ?? 0)
  blink.visible = (b.blink ?? 0) > 0.03
  blink.scale.y = clamp(b.blink ?? 0, 0.03, 1)

  for (const { s, shoulder, hand, fold } of wings) {
    const relief = clamp(unload + 0.13 * s * bank + 0.08 * s * rudder + 0.038 * gust)
    fold(1 - relief)
    shoulder.rotation.set(angle(0, -0.017 + 0.016 * gust),
      s * angle(1, 0.019 + 0.06 * relief),
      s * angle(2, 0.082 + 0.024 * gust) - 0.07 * bank, 'ZYX')
    hand.rotation.set(angle(3, 0.029 - 0.022 * gust),
      s * angle(4, 0.022 + 0.11 * relief),
      s * angle(5, -0.091 + 0.032 * gust - 0.075 * relief), 'ZYX')
  }

  // The two banks of rectrices spread into turns and scissor together
  // on a straight run. Rotate about their shared base to keep the vanes rigid.
  const spread = 0.053 + 0.205 * abs(bank) + 0.114 * abs(rudder) + 0.038 * gust + 0.086 * power
  tail.rotation.set(-0.052 - 0.42 * pitch + 0.055 * power * sin(phase + 0.5),
    -0.23 * bank - 0.15 * rudder, -0.28 * bank, 'YXZ')
  for (const { s, vane } of fork) {
    vane.rotation.set(s * bank * 0.099, -s * spread, 0)
  }
}
