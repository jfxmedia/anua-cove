import * as T from 'three'
import { clamp, smooth } from './coast.js'

const mix = (a, b, t) => a + t * (b - a)

// Creek and forest birds share the same attachment names and local axes.
// Blender exports the extended wing. At rest its feathers wrap the body.
export function perchingBird(world, material, shape, spec, bind) {
  function joint(parent, x = 0, y = 0, z = 0) {
    const node = new T.Group()
    node.position.set(x, y, z)
    parent.add(node)
    return node
  }
  function mesh(parent, geometry, name) {
    const part = new T.Mesh(geometry, material)
    part.name = name
    part.layers.enable(1)
    part.layers.enable(2)
    part.userData.moving = true
    parent.add(part)
    return part
  }
  const root = joint(world)
  const body = joint(root, ...bind.body)
  const head = joint(root, ...bind.head)
  const neck = joint(root, ...bind.neck)
  const tail = joint(body, ...bind.tail)
  const jaw = joint(head, ...bind.jaw)
  const bill = joint(head, ...bind.bill)
  mesh(body, shape.body, 'Mantle')
  mesh(head, shape.head, 'Head and bill')
  mesh(jaw, shape.lower, 'Mandible')
  mesh(neck, shape.neck, 'Throat')
  mesh(tail, shape.tail, 'Tail')
  const blink = mesh(head, shape.lids, 'Eyelids')
  blink.position.set(...bind.eye)
  blink.visible = false
  const legs = [-1, 1].map(s => {
    const shin = joint(root)
    const foot = joint(root, s * bind.stance)
    mesh(shin, shape.shin, 'Tarsus')
    mesh(foot, shape.toes, 'Claws')
    return { s, shin, foot }
  })
  const wings = shape.wings.map(({ s, arm, hand: primaries }) => {
    const [x, y, z] = spec.shoulder
    const shoulder = joint(body, s * x / 1000, y / 1000, z / 1000)
    const hand = joint(shoulder, s * spec.arm / 1000)
    const inner = mesh(shoulder, arm, 'Secondaries')
    const outer = mesh(hand, primaries, 'Primaries')
    function fold(value) {
      inner.userData.spread = outer.userData.spread = clamp(value)
    }
    fold(1)
    return { s, shoulder, hand, fold }
  })
  return { root, body, head, neck, jaw, bill, tail, blink, legs, wings }
}

export function wingPose(rig, track, phase, open, bank) {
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
