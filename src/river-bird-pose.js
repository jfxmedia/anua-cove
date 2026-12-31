import { Vector3 } from 'three'
import { clamp, smooth } from './coast.js'
import { kingfisher, kiskadee } from './river-bird-action.js'

const up = new Vector3(0, 1, 0), axis = new Vector3()
const mix = (a, b, t) => a + t * (b - a)

function wingPose(rig, phase, open, bank) {
  const track = rig.king ? kingfisher : kiskadee
  const cycle = phase / (2 * Math.PI)
  const sample = (cycle - Math.floor(cycle)) * track.length
  const frame = Math.floor(sample)
  const a = track[frame], b = track[(frame + 1) % track.length]
  const angle = k => 0.001 * mix(a[k], b[k], sample - frame)
  // The elbow opens first. Carry the wing above the feet for partial
  // downstrokes at lift-off and on the last approach to a perch.
  const lift = smooth(0, 0.49, open)
  const reach = smooth(0.17, 1, open)
  for (const { s, shoulder, hand, fold } of rig.wings) {
    const elevation = mix(0.59, angle(2), reach) - 0.17 * s * bank
    fold(open)
    shoulder.rotation.set(
      angle(0) * reach,
      s * mix(1.34, angle(1), reach),
      s * mix(-1.28, elevation, lift),
      'ZYX',
    )
    hand.rotation.set(angle(3) * reach, s * angle(4) * reach, s * angle(5) * reach, 'ZYX')
  }
}

function legPose(leg, king, height, tuck, b) {
  const { s, foot, shin } = leg
  const site = b.site ?? b.perch
  let px = s * 0.0105, py = 0, pz = 0, splay = 0
  if (site && tuck < 1) {
    const delta = (site.yaw ?? b.yaw) - b.yaw
    if (site.tx != null && site.radius > 0) {
      // The stream forks point along their branch. Stagger the feet
      // toe-to-heel for a lengthwise grip on its tapered hexagonal top.
      const c = Math.cos(delta), d = Math.sin(delta)
      const along = s * (0.0105 * d + 0.005 * Math.exp(-18 * d * d))
      const across = s * 0.0034 * c
      px = along * d + across * c
      pz = along * c - across * d
      py = -Math.abs(across) / Math.sqrt(3) - along * site.radius / 0.95
      splay = s * 0.91 * c * c
    } else {
      // Existing canopy anchors give the normal to the branch.
      py = -px * Math.cos(delta) * (site.slope ?? 0)
    }
  }
  const pitch = clamp(b.pitch ?? 0, -0.4, 0.4)
  const pad = (py + pz * Math.sin(pitch)) / Math.cos(pitch)
  const ankleY = mix(pad + 0.002, height - (king ? 0.012 : 0.016), tuck)
  const ankleZ = mix(pz, king ? -0.037 : -0.047, tuck)
  const x = mix(px, s * 0.0105, tuck)
  foot.position.set(x, ankleY - 0.002, ankleZ)
  foot.rotation.set(mix(-pitch, -2.87, tuck), splay * (1 - tuck), 0)
  // Keep the grasp anchored while the hock rotates into the belly.
  // The upper leg remains covered by the breast and flank.
  const hockY = mix(height - (king ? 0.017 : 0.020), ankleY + 0.002, tuck)
  const hockZ = mix(king ? -0.012 : -0.016, ankleZ + (king ? 0.019 : 0.025), tuck)
  shin.position.set(x, ankleY, ankleZ)
  axis.set(s * 0.0105 - x, hockY - ankleY, hockZ - ankleZ)
  shin.scale.y = axis.length() / 0.020
  shin.quaternion.setFromUnitVectors(up, axis.normalize())
}

// The upper bill is independent of gape and wing phase. During a dive
// the kingfisher's grasp remains (0, 50, 100) mm relative to the root.
// Folded wings are compatible with both a perched bird and a diving bird.
export function poseRiverBird(rig, b, t) {
  const { king, root, body, tail, head, jaw, neck, blink } = rig
  const air = clamp(b.air ?? 0), perch = 1 - air
  const tuck = smooth(0.1, 0.87, air)
  const open = clamp(b.open ?? 0), phase = b.phase ?? 0
  const bank = b.bank ?? 0
  const crouch = clamp(b.crouch ?? 0) * perch
  const breathe = Math.sin(t * (king ? 5.5 : 4.9) + 1.8 * (b.id ?? 0))
  const shake = clamp(b.shake ?? 0)
  const shiver = shake * Math.sin(t * 74)
  const beat = open * Math.sin(phase)
  root.position.set(b.x, b.y, b.z)
  root.rotation.set(b.pitch ?? 0, b.yaw, bank, 'YXZ')
  // Pitching up to brake should not drive the long folded primaries
  // through a branch. Settle the rump before releasing the shoulders.
  const brake = clamp(-(b.pitch ?? 0), 0, 0.4) * perch
  const height = mix(king ? 0.038 : 0.052, king ? 0.048 : 0.058, air)
    - 0.010 * crouch + 0.00065 * breathe * perch + 0.0017 * beat + brake * 0.022
  body.position.set(0, height, (0.003 + 0.006 * crouch) * perch)
  const tilt = (king ? -0.51 : -0.59) * perch + 0.32 * crouch + brake + 0.22 * shake
  body.rotation.set(tilt + 0.016 * breathe * perch + 0.02 * beat, 0, 0.17 * shiver)
  const flare = 1 + shake * (0.049 + 0.031 * Math.cos(t * 74)) - 0.022 * (b.wet ?? 0)
  body.scale.set(flare, flare, 1)
  const perchSite = b.site ?? b.perch
  const along = perchSite?.tx != null ? Math.cos((perchSite.yaw ?? b.yaw) - b.yaw) : 0
  const raiseTail = king ? 0.15 : 0.075 + 0.34 * along * along
  tail.rotation.set(raiseTail * perch + 0.062 * beat - 0.15 * crouch
    + 0.075 * Math.cos(t * 57) * shake, -0.53 * bank - 0.13 * shiver, 0)
  for (const leg of rig.legs) legPose(leg, king, height, tuck, b)
  wingPose(rig, phase, open, bank)

  const strike = clamp(b.strike ?? 0) * perch
  const look = b.look ?? 0
  head.position.set(
    0,
    mix(king ? 0.074 : 0.090, king ? 0.054 : 0.067, air) - 0.025 * crouch - 0.012 * strike,
    mix(king ? 0.030 : 0.034, king ? 0.042 : 0.052, air) + 0.014 * crouch,
  )
  head.rotation.set(b.nod ?? 0, look + 0.25 * shiver, 0.38 * shake * Math.cos(t * 74), 'YXZ')
  jaw.rotation.x = clamp(b.gape ?? 0) * (king ? 0.32 : 0.68)
  const close = clamp(b.blink ?? 0)
  blink.visible = close > 0.04
  blink.scale.y = Math.max(0.04, close)
  neck.position.set(0, 0.009, king ? 0.016 : 0.023).applyQuaternion(body.quaternion).add(body.position)
  axis.subVectors(head.position, neck.position)
  const pulse = 1 + 0.124 * clamp(b.swallow ?? 0)
  neck.scale.set(pulse, axis.length() / 0.030, pulse)
  neck.quaternion.setFromUnitVectors(up, axis.normalize())
}
