import { Euler, Quaternion, Vector3 } from 'three'
import { clamp, smooth } from './coast.js'
import { tanager } from './canopy-bird-action.js'
import { perchingBird, wingPose } from './perching-bird.js'
import { between, contour, feather, finishWing, section, surface } from './sanderling-model.js'

// Original adult Todirostrum cinereum. Stations in mm, joints in metres.
// Costa Rican adult markings and 95 mm length from Aves de Costa Rica.
// https://www.avesdecostarica.com/Todirostrum-cinereum.html
// Wing, tail, bill and tarsus proportions follow AVONET species means
// (Tobias et al. 2022, doi:10.1111/ele.13898, CC BY 4.0) via
// https://watchbirds.org/en/species/common-tody-flycatcher
const { abs, sin, cos, PI } = Math
const mix = (a, b, t) => a + (b - a) * t
const blend = (a, b, t) => a.map((v, i) => mix(v, b[i], clamp(t)))
const tint = (rgb, t) => rgb.map(v => v * t)
const black = [0.008, 0.009, 0.011], slate = [0.053, 0.065, 0.077]
const olive = [0.087, 0.112, 0.029], gold = [0.96, 0.68, 0.012]
const straw = [0.65, 0.57, 0.109], ivory = [0.84, 0.823, 0.705]
const spec = { shoulder: [8, 4, 9], arm: 24, hand: 41.6 }
const bind = {
  body: [0, 0.024], head: [0, 0.039, 0.013], neck: [0, 0.03, 0.008],
  tail: [0, 0.003, -0.0162], jaw: [0, -0.002, 0.007], bill: [0, -0.002, 0.024],
  eye: [0, 0.001, 0.003], stance: 0.0048,
}
const trunk = [
  [-26, 0, 3, 3], [-23, 5, -1, 6], [-17, 8, -6, 8], [-10, 10.5, -10, 10],
  [-4, 11.7, -11.7, 11], [3, 11.9, -12.4, 11.2], [9, 11, -11.6, 11],
  [14, 9, -9.2, 10], [18, 6, -6, 8], [20, 0, 1, 1],
]

function mantle() {
  const g = surface()
  contour(g, trunk, 20, (c, z) =>
    blend(tint(gold, 0.93 + z * 0.006), olive, (c + 0.21) * 3.8))
  for (let i = 0; i < 4; i++) {
    for (let j = -2; j <= 2; j++) {
      const noise = sin(5.9 * i + 4.3 * j)
      feather(g, [0, 0.53, 0.86, 1], (t, d) => {
        const z = 13 - i * 7 - (13 + noise) * t
        const a = j * 0.31 + 0.13 * (i % 2) + 0.21 * d
        const p = section(between(trunk, z), a, t * (0.91 - 0.48 * abs(d)) - 0.1)
        return [p, tint(olive, 0.84 + 0.17 * noise + 0.42 * abs(d))]
      })
    }
  }
  return g.finish()
}

function face() {
  const g = surface(), lids = surface(), lower = surface()
  contour(g, [
    [-13, 0, 0, 0], [-11, 6.5, -5, 6], [-8, 9.1, -8, 8.9], [-4, 10.2, -9, 10],
    [0, 10.4, -9.4, 10.4], [4, 9.9, -9, 9.8], [8, 8.1, -8, 7],
    [10, 5.7, -6, 4.1], [12, 0, -2, -2],
  ], 24, (c, z) => {
    const cap = blend(black, slate, (2 - z) * 0.083)
    return blend(gold, cap, (c + 0.51 - z * 0.011) * 6)
  })
  // The flattened bill widens just before its blunt tip. Keep the upper
  // surface anchored at the strike point while the lower jaw opens.
  // Flatten the meeting faces so the shut bill has no daylight at
  // the sides. Heights are relative to the gape, in each joint frame.
  const bill = rows => rows.map(([z, width, h]) => [z, width, -h, h])
  contour(g, bill([[6, 0, 0], [9, 4, 3.1], [12, 3.04, 2.1], [14.1, 2.4, 1.6],
    [18, 2.23, 1.23], [21, 2.3, 1.08], [23, 1.57, 0.82], [23.8, 0.75, 0.4], [24, 0, 0]]),
  12, c => tint(black, 1.6 + c), 0, ([x, y, z]) => [x, Math.max(0, y) - 2, z])
  contour(lower, bill([[0, 0, 0], [2, 3.9, 2.54], [5, 2.97, 1.82], [7.1, 2.36, 1.44],
    [11, 2.13, 1.16], [14, 2.19, 0.89], [16, 1.49, 0.61], [16.8, 0, 0]]),
  12, (c, z) => c > 0.15 ? [0.15, 0.037, 0.009]
    : z < 4 || z > 16 ? tint(ivory, 0.51) : tint(black, 1.8), 0,
  ([x, y, z]) => [x, Math.min(0, y) + 0.04, z])
  for (const s of [-1, 1]) {
    // Pale iris with a warm upper arc around the black pupil.
    const side = ([x, y, z]) => [s * (z - x * 0.18), y, x]
    contour(g, [[9, 2.55, -2.55, 2.55], [10.57, 2.35, -2.35, 2.35],
      [10.77, 2.09, -2.09, 2.09], [11.1, 1.5, -1.5, 1.5],
      [11.17, 1.3, -1.3, 1.3], [11.35, 0, 0, 0]], 16, (c, z) =>
      z < 10.7 || z > 11.12 ? tint(black, 0.43) : blend([0.95, 0.79, 0.39],
        [0.44, 0.127, 0.031], 2.5 * (c - 0.64)), -1,
    p => side(p).map((v, i) => v + bind.eye[i] * 1000))
    contour(lids, [[9.95, 2.65, -2.65, 2.65], [11.3, 1.97, -1.97, 1.97],
      [11.58, 0, 0, 0]], 12, () => tint(slate, 0.51), 0, side)
  }
  return { head: g.finish(), lower: lower.finish(), lids: lids.finish() }
}

function throat() {
  const g = surface()
  contour(g, [[-4, 0, 0, 0], [0, 8.7, -8, 9], [5, 9.7, -9.6, 9.6],
    [10, 9.4, -9.5, 9.4], [14, 8, -8, 8], [18, 0, 0, 0]], 16,
  c => blend(gold, olive, c * 2.7 + 0.24), 0.015, ([x, y, z]) => [x, z, -y])
  return g.finish()
}

// Span and chord coordinates drive both the open airfoil and the folded
// flank. Transform the latter into the shoulder / wrist bind frame.
function wing(s, outer) {
  const g = surface(), folded = []
  const [x, y, z] = spec.shoulder
  const origin = new Vector3(s * x, y, z), p = new Vector3()
  const inverse = new Quaternion().setFromEuler(new Euler(0, s * 1.34, -s * 1.28, 'ZYX')).invert()
  function point(u, v, h) {
    const span = clamp(u)
    const along = outer ? -11 - 22 * u - 5 * v * (1 - span) : 12 - 23 * u - 5 * v
    const angle = outer ? 1.74 - 0.85 * v : 2.03 - 1.43 * v - 0.29 * span
    p.fromArray(section(between(trunk, along), angle, 0.74 + h))
    if (outer) {
      const tip = smooth(15, 25, -along)
      p.x = mix(p.x, 9 - 4 * span - 2.9 * v + h, tip)
      p.y = mix(p.y, 1 + 4.1 * v + 1.82 * span + h * 0.38, tip)
    }
    p.x *= s
    p.sub(origin).applyQuaternion(inverse)
    if (outer) p.x -= s * spec.arm
    folded.push(p.x * 0.001, p.y * 0.001, p.z * 0.001)
    const front = 4 + 3 * sin(PI * span) - (outer ? 12 * span : 0)
    const chord = outer ? 2 + 33.9 * (1 - span * span) : 35.9 + 2 * sin(PI * span)
    return [s * (outer ? spec.hand : spec.arm) * u, 1.8 * sin(PI * v) + h - v, front - chord * v]
  }
  let previous
  for (let i = 0; i <= 6; i++) {
    const u = (outer ? 0.91 : 1.04) * i / 6 - 0.02
    const row = [[0.21, -1.2], [0.03, -0.7], [0, -0.22], [0.09, 0], [0.4, 0], [0.75, -0.51]]
      .map(([v, h]) => g.vertex(point(u, v, h), tint(black, 2)))
    if (previous) g.stitch(previous, row, false)
    previous = row
  }
  for (let i = 0; i < 10; i++) {
    const a = (i + 0.5) / 10
    feather(g, [0, 0.4, 0.75, 0.93, 1], (t, d) => {
      const u = outer ? mix(0.1 * a, 0.1 + i * 0.1, t) + 0.075 * d * (1 - a)
        : a + 0.047 * t + d * 0.074
      const end = 1 - 0.8 * clamp((a - 0.69) / 0.26) ** 2
      const v = outer ? mix(0.53 - 0.41 * a, end, t) - d * (0.048 + 0.115 * a) : 0.2 + 0.8 * t
      return [point(u, v, 0.4 - 0.16 * d + 0.06 * sin(i * 4)),
        blend(black, straw, Math.max(d, 0) * (outer ? 0.46 : 0.69))]
    })
  }
  // Two pale bars follow the terminal edges of the overlapping coverts.
  for (let r = 0; r < 2; r++) {
    const n = outer ? 3 : 7
    for (let i = 0; i < n; i++) {
      feather(g, [0, 0.63, 0.81, 0.94, 1], (t, d) => {
        const u = (i + 0.28 + 0.53 * t + 0.66 * d) / n * (outer ? 0.44 : 1)
        const v = (r ? 0.031 : 0.29) + t * (0.39 + 0.014 * cos(i + r))
        const lift = 0.84 + 0.37 * r + 0.43 * t - 0.23 * abs(d)
        return [point(u, v, lift), t > 0.8 ? straw : blend(black, olive, 0.3 + 0.6 * abs(d))]
      })
    }
  }
  return finishWing(g, folded)
}

function tailFan() {
  const g = surface()
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const band = 0.977 - i * 0.038
      feather(g, [0, 0.39, band - 0.023, band, 0.988, 1], (t, d) => {
        const x = s * (0.45 + (0.6 + 0.68 * t) * i + d * 2.48)
        const y = 0.62 - i * 0.31 + 0.44 * (1 - abs(d)) + 0.62 * t * t
        return [[x, y, -t * (33.8 - 0.31 * i * i)], t >= band ? ivory : tint(black, 1.6 + 0.9 * abs(d))]
      })
    }
  }
  return g.finish()
}

function legs() {
  const toes = surface(), shin = surface()
  for (const [reach, spread] of [[-5.3, 0], [5.3, -2.1], [6.6, 0], [5.3, 2.1]]) {
    contour(toes, [[-0.16, 0, 1, 1], [0, 0.88, 0, 1.8], [0.46, 0.67, -0.45, 1],
      [0.82, 0.6, -2.1, -0.56], [1, 0.49, -3.5, -2.27], [0.84, 0, -5, -5]],
    6, (c, t) => t > 0.82 ? black : tint(slate, 0.81 + c * 0.15), 0,
    ([x, y, t]) => [x + spread * clamp(t), y, reach * t])
  }
  contour(shin, [[-1, 0, 0, 0], [0, 0.97, -1, 1], [3, 0.68, -0.7, 0.7],
    [10, 0.85, -0.8, 0.8], [13, 1.38, -1.4, 1.4], [14, 0, 0, 0]], 8,
  c => tint(slate, 0.7 + c * 0.2), 0, ([x, y, z]) => [x, z, -y])
  return { toes: toes.finish(), shin: shin.finish() }
}

let shared
export function todyModel(group, body, b) {
  shared ??= {
    body: mantle(), neck: throat(), tail: tailFan(), ...face(), ...legs(),
    wings: [-1, 1].map(s => ({ s, arm: wing(s, false), hand: wing(s, true) })),
  }
  return { ...perchingBird(group, body, shared, spec, bind), species: b.species, stance: bind.stance }
}

const up = new Vector3(0, 1, 0), axis = new Vector3(), pad = new Vector3()
const grip = new Quaternion(), orientation = new Quaternion(), rotation = new Euler()
const tucked = new Quaternion().setFromEuler(new Euler(-2.62, 0, 0))

function gripTwig(rig, b, tuck) {
  const yaw = b.support?.yaw ?? b.site?.yaw ?? b.yaw
  // Keep both feet on the twig, even as a turned bird looks down or
  // counterbalances with its tail. Swap ends when facing the other way.
  const side = cos(yaw - b.yaw) < 0 ? -1 : 1
  const slope = (b.support?.slope ?? b.site?.slope ?? 0) * side
  const angle = yaw + (side < 0 ? PI : 0)
  grip.copy(rig.root.quaternion).invert()
    .multiply(orientation.setFromEuler(rotation.set(0, angle, -Math.atan(slope), 'YXZ')))
  const radius = b.support?.radius ?? b.site?.radius ?? 0.005
  const reach = mix(clamp(radius / 0.005, 0.59, 1.27), 0.68, tuck)
  // Splay flat on a blade, curl under a cylindrical vine.
  const curl = (b.support?.kind ?? b.site?.kind) === 'leaf' ? mix(0.21, 1, tuck) : 1
  // A blade can tip nearly vertical under contact before take-off.
  const spacing = Math.hypot(1, clamp(slope, -0.81, 0.81))
  for (const { s, foot, shin } of rig.legs) {
    const x = s * rig.stance, h = rig.body.position.y
    pad.set(x * spacing, 0, 0).applyQuaternion(grip)
    foot.position.set(x, h - 0.009, -0.017).lerp(pad, 1 - tuck)
    foot.quaternion.copy(grip).slerp(tucked, tuck)
    foot.scale.set(1, curl, reach)
    shin.position.set(0, 0.001 * curl, 0).applyQuaternion(foot.quaternion).add(foot.position)
    // The proximal joint slips under the belly feathers in a crouch.
    // Keep the bone length constant through the tuck and landing.
    axis.set(x, h - 0.006, -0.006 + 0.007 * tuck).sub(shin.position)
    shin.scale.y = 0.0191 / 0.013
    shin.quaternion.setFromUnitVectors(up, axis.normalize())
  }
}

export function poseTody(rig, b, t) {
  const { root, body, head, neck, tail, jaw, blink } = rig
  const lift = clamp(b.air ?? 0), hopping = b.state === 'hop'
  const air = hopping ? 0.17 * lift : lift, perch = 1 - air
  const bank = b.bank ?? 0, phase = b.phase ?? 0, open = clamp(b.open ?? 0)
  const feed = clamp(b.feed ?? 0), reach = feed * perch
  const crouch = clamp(b.crouch ?? 0) * perch * (1 - feed)
  const cock = clamp(b.tail ?? 0) * perch, wag = clamp(b.wag ?? 0, -1, 1) * perch
  const breath = sin(9.3 * t + (b.id ?? 0) * 2.3) * perch * (1 - feed)
  const beat = sin(phase) * open
  const brace = 0.004 * smooth(0.21, 0.88, abs(b.support?.slope ?? b.site?.slope ?? 0)) * perch
  root.position.set(b.x, b.y, b.z)
  root.rotation.set(b.pitch ?? 0, b.yaw, bank, 'YXZ')
  const height = mix(0.024, 0.027, air) + brace - 0.005 * crouch - 0.003 * reach
  body.position.set(-0.00086 * wag, height + 0.00031 * breath + 0.00085 * beat,
    0.003 * crouch + 0.005 * reach)
  body.rotation.set(-0.51 * perch + 0.28 * crouch + 0.68 * reach + 0.026 * beat,
    0.051 * wag, -0.074 * wag)
  // Lift and lateral sweeps are independent. The body counterbalances
  // over fixed toes. In flight the tail flattens and fans into a bank.
  tail.rotation.set(0.74 * perch + 0.69 * cock - 0.38 * reach - 0.17 * crouch + 0.055 * beat,
    -0.53 * wag - 0.51 * bank, -0.23 * bank, 'YXZ')
  tail.scale.x = 1 + 0.25 * cock + 0.32 * abs(wag) + 0.56 * abs(bank) + 0.38 * open * perch
  gripTwig(rig, b, smooth(0.07, 0.78, lift) * (hopping ? 0.31 : 1))
  // Reuse the rigged small passerine's shoulder/wrist cycle at the
  // flycatcher's own phase. Partial strokes also balance a lateral hop.
  wingPose(rig, tanager, phase, open, bank)

  // Stabilise the eyes while the body bobs. Project the head ahead of
  // the breast into a sally and angle down for a perched strike.
  const look = (b.look ?? 0) * (1 - feed)
  head.rotation.set((b.nod ?? 0) * (1 - feed) + 0.64 * reach, look, -0.55 * bank, 'YXZ')
  head.position.set(0.002 * sin(look), mix(0.039, 0.032, air) + brace
    - 0.009 * crouch - 0.011 * reach + 0.00014 * breath,
    mix(0.013, 0.021, air) + 0.006 * crouch + 0.009 * reach + 0.005 * feed * air)
  // At roost, tuck the bill into the scapular feathers on one side.
  if (b.state === 'sleep') {
    const side = b.id % 2 ? -1 : 1
    head.rotation.set(0.65, 2.72 * side, -0.18 * side, 'YXZ')
    head.position.set(0.002 * side, height + 0.017 + 0.00014 * breath, 0.004)
  }
  jaw.rotation.x = 0.57 * clamp(Math.max(b.gape ?? 0, 0.35 * feed))
  blink.visible = (b.blink ?? 0) > 0.04
  blink.scale.y = clamp(b.blink ?? 0, 0.04, 1)
  neck.position.set(0, 0.003, 0.009).applyQuaternion(body.quaternion).add(body.position)
  axis.subVectors(head.position, neck.position)
  neck.scale.y = axis.length() / 0.014
  neck.quaternion.setFromUnitVectors(up, axis.normalize())
}
