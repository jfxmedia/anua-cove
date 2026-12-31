import { land, rng } from './coast.js'
import { moistureAt } from './forest-climate.js'

// Prosthechea cochleata. The lip stays uppermost. The other five parts
// of the flower reflex down from a single point on the short pedicel.
function flower(leaf, root, a, random, stem) {
  const eye = leaf(root, 'air', a, 0.028, 0.002, 0.4, 0.25, [1.5, 1.05, 0.74], stem)
  for (let i = -2; i <= 2; i++) {
    const side = i / 2
    leaf(
      eye,
      'air',
      a + 1.46 * side,
      0.026 + 0.015 * random(),
      0.0024,
      -0.96 + 1.24 * Math.abs(side),
      1.23 + random() * 0.36,
      [2.36, 1.53, 1.06],
      { ...stem, steps: 4, twist: 1.3 * side, shape: (t) => 1 - 0.85 * t ** 3 },
    )
  }
  leaf(eye, 'air', a, 0.017, 0.011, 2.18, 1.38, [0.78, 0.055, 0.92], {
    axis: stem.axis,
    steps: 4,
    wind: 0,
    fold: -0.46,
    baseTint: [3.2, 1.81, 1.15],
    shape: (t) => 0.16 + 0.88 * Math.sin(2.98 * t),
  })
}

// Draw independently of the fern and bromeliad stream. Place the orchid
// on a shoulder of the fork, clear of the larger rosette on its face.
export function shellOrchid({ leaf, pivot }, host, pick, face) {
  const { x, y, z, h } = host
  if (host.bark || h < 9) return
  const random = rng(Math.imul(Math.round(x * 100), 83492791) ^ Math.imul(Math.round(z * 100), 19349663))
  if (random() > 0.34) return
  const ground = land(x, z)
  if (moistureAt(x, z, ground) < 0.6) return
  const a = face + (random() < 0.5 ? -1 : 1) * (1.26 + 0.66 * random())
  const root = pick(host, ground - y + 2 + 0.48 * random(), a)
  if (!root) return

  const axis = pivot(root, 0.46)
  const stem = { axis, wind: 0, steps: 2, cols: 1, fold: 0 }
  const green = [1.67, 1.18, 0.92]
  const neck = leaf(root, 'strap', a, 0.075 + 0.043 * random(), 0.021, 0.63, -0.81, green, {
    axis,
    steps: 5,
    fold: 0.57,
    shape: (t) => 0.21 + 0.8 * Math.sin(Math.PI * t ** 0.65),
    wind: 0,
  })
  const count = random() < 0.74 ? 2 : 3
  for (let i = 0; i < count; i++) {
    leaf(
      neck,
      'strap',
      a + (i === 2 ? 0 : i ? 1.15 : -1.15),
      0.2 + 0.13 * random(),
      0.017 + 0.008 * random(),
      1.24 + 0.32 * random(),
      0.74 + 1.26 * random(),
      green,
      { axis, steps: 6, twist: random() - 0.5, fold: 0.24, shape: (t) => 0.87 - 0.83 * t ** 6 },
    )
  }
  if (random() > 0.61) return 0
  let node = leaf(neck, 'strap', a, 0.17 + 0.072 * random(), 0.003, 1.38, 0.24, green, stem)
  const flowers = 1 + Math.floor(3 * random())
  for (let i = 0; i < flowers; i++) {
    node = leaf(node, 'strap', a, 0.038, 0.002, 1.12 - 0.14 * i, 0.14, green, stem)
    flower(leaf, node, a + (i % 2 ? -0.77 : 0.77) * random(), random, stem)
  }
  return flowers
}
