// Original palm material plates. The pixels run from petiole to tip in +V.
// Project each folded leaflet along its own axis; vein and transmission maps
// are painted with the same stroke. Coordinates and plate layout in palms.js.
import { plate } from './leaf-plate.mjs'
import { rng, clamp, smooth } from '../src/coast.js'
const { sin, cos, PI, abs, max, min, sqrt, floor, exp } = Math
const bell = (x) => exp(-x * x)
const wave = (t) => sin(2 * PI * t)
const size = 4096
const scale = size / 2048
// Keep the plant shape independent of texel density.
const rand = rng(663511)
const grain = rng(96581)
// Cocos pinnae have a stiff midvein, a narrow valley and attenuate,
// occasionally bifid ends. Chamaedorea has far fewer lanceolate pinnae.
function feather(map, center, height, width, variant, small) {
  const count = small ? (variant ? 10 : 13) : variant ? 90 : 98
  const start = small ? 0.208 : 0.17
  const seed = rand() * 6.28
  for (const sign of [-1, 1]) {
    const stagger = rand() * 0.62
    for (let j = 0; j < count; j++) {
      const f = (j + stagger + rand() * 0.21) / count
      const attach = start + (0.939 - start) * f
      const part = sin(PI * (f * 0.94 + 0.044))
      const phase = rand() * 6.28
      const reach = width * (0.13 + 0.82 * part ** 0.51) * (1 - 0.09 * f) * (0.86 + 0.17 * rand())
      const pitch = min(
        0.985 - attach,
        (small ? 0.113 : 0.037) +
          (0.06 + 0.13 * f) * part ** 0.66 +
          0.022 * sin(f * 36 + seed) +
          0.016 * rand(),
      )
      const arch = (small ? 0.029 : 0.014) * (0.6 + 0.65 * rand()) * part
      const rib = scale * (small ? 1.34 : 0.82)
      const w = scale * (small ? 24 + 14 * rand() : 7.8 + 4.3 * rand()) * (0.6 + 0.4 * part)
      const fall = rand()
      const breakAt = fall < (small ? 0.03 : variant ? 0.157 : 0.043) ? 0.42 + 0.51 * rand() : 1
      const dry = rand() < (variant ? 0.29 : 0.09)
      const bleach = (dry ? 0.55 : 0.005) * rand()
      const gain = (0.76 + 0.32 * rand()) * (1 - 0.1 * cos(f * 53 + seed))
      const tilt = 0.49 * (rand() - 0.5)
      // Encode a constant blade choice in the tangent scale. The scan
      // bake normalizes the direction after selecting a sample.
      const sample = 1 + (Math.floor(phase * 3) % 4)
      // A few missing or broken leaflets interrupt the edge, never the rib.
      if (!small && variant && rand() < 0.042) continue
      for (let xx = 0; xx <= reach * breakAt; xx++) {
        const a = xx / reach
        const y =
          height * (attach + a * pitch - arch * sin(PI * a) * (0.65 + 0.35 * a)) +
          scale * 0.55 * sin(a * 14 + phase)
        const dy =
          (height / reach) * (pitch - arch * (PI * cos(PI * a) * (0.65 + 0.35 * a) + 0.35 * sin(PI * a)))
        const spread =
          w *
          (small ? 0.09 + 0.91 * sin(PI * a ** 0.86) ** 0.68 : 0.52 + 0.56 * sin(PI * a) ** 0.52) *
          (1 - smooth(small ? 0.82 : 0.76, 1, a) ** 2)
        const tw = tilt + 0.14 * sin(phase + a * 6)
        for (let row = max(0, floor(y - spread - 1)); row <= min(height - 1, y + spread + 1); row++) {
          const delta = row - y,
            u = delta / max(0.01, spread)
          const rim = abs(u)
          const n = grain() - 0.5
          if (a > breakAt - 0.022 * (1 - u * u) * (0.5 + 0.5 * sin(u * 15 + phase)) && breakAt < 1)
            continue
          const m = bell(delta / rib)
          const vein = wave((small ? 15 : 5) * u + 0.09 * sin(phase + 4 * a))
          const edge = smooth(0.74, 1, rim)
          const fade = dry ? smooth(0.57, 0.97, a + 0.025 * sin(u * 51 + phase) + n * 0.07) : 0
          const yellow = bleach + 0.61 * fade + 0.11 * edge
          const light =
            gain *
            (0.84 +
              0.13 * a +
              0.14 * sin(4 * a + phase) +
              0.1 * sin(u * 18 + phase) +
              0.04 * vein + 0.12 * n +
              0.24 * m)
          const fold =
            0.21 * Math.tanh(2.3 * delta / scale) + tw + 0.14 * delta * m / scale +
            0.054 * vein + 0.053 * n
          const rgb = small ? [64, 117, 50] : [94, 126, 48]
          map.ink(
            center + xx * sign,
            row,
            clamp(0.5 + spread - abs(delta)),
            rgb[0] * light + 75 * yellow + 24 * m,
            rgb[1] * light + 20 * yellow - 26 * fade + 16 * m,
            rgb[2] * light - 17 * yellow + 5 * m,
            sign * fold * dy,
            -fold,
            0.91 - 0.31 * edge - 0.44 * m - 0.48 * fade - 0.17 * bleach,
            -sign * u, a, sign * sample, dy * sample,
          )
        }
      }
    }
  }
  for (let j = 0; j < height; j++) {
    const t = j / height
    const radius = scale * ((small ? 6.2 : 12.4) * (1 - t) ** 1.21 * (1 + 0.49 * (1 - smooth(0, start, t))) + 0.38)
    for (let x = -Math.ceil(radius); x <= radius; x++) {
      const side = x / radius
      const v =
        0.82 +
        0.24 * sqrt(max(0, 1 - side * side)) +
        0.12 * side +
        0.13 * (grain() - 0.5) +
        0.035 * sin(x * 4)
      map.ink(
        center + x,
        j,
        clamp(radius + 0.58 - abs(x)),
        (128 + 29 * (1 - t)) * v,
        (151 - 24 * (1 - t)) * v,
        65 * v,
        side * 0.68,
        0,
        0.12 + 0.28 * t,
      )
    }
  }
}
const crown = plate(size),
  under = plate(size / 2)
for (let i = 0; i < 2; i++) {
  feather(crown, (384 + i * 768) * scale, size, 380 * scale, i, false)
  feather(under, (256 + i * 512) * scale, size / 2, 252 * scale, i, true)
}
// Two single folded blades for the lower hanging fronds, and a fibrous
// green-to-bronze husk panel used around the leaf bases and fruit.
const strip = size / 16
for (let j = 0; j < size; j++)
  for (let i = 0; i < 4 * strip; i++) {
    const t = j / size,
      x = ((i % strip) / strip) * 2 - 1,
      fruit = i >= 2 * strip
    const q = fruit ? (i - 2 * strip) / (2 * strip) : x
    const fibers =
      0.42 * wave(13 * q + 0.25 * sin(3 * t)) +
      0.27 * wave(31 * q + t * 0.33) +
      0.17 * wave(48 * q + sin(7 * t)) +
      0.14 * wave(56 * q + 0.18 * sin(13 * t) + (i >= strip ? 0.47 : 0))
    const n = grain() - 0.5
    const mid = bell(x * 21),
      rim = abs(x) ** 8
    const aging = fruit
      ? smooth(0.14, 0.47, abs(t - 0.5))
      : smooth(0.75, 0.99, t + n * 0.035 + 0.008 * sin(x * 74))
    const spots = clamp((wave(q * 5 + t * 19) * wave(q * 12 - t * 9) + n * 0.41 - 0.65) * 3) * aging
    const gold = aging * (0.57 + 0.21 * fibers) + spots
    const v =
      0.92 + 0.14 * n + 0.07 * fibers + 0.05 * wave(q * 3 + sin(t * 14)) + 0.045 * sin(q * 7 + t * 56)
    if (fruit)
      crown.ink(
        size * 0.75 + i,
        j,
        1,
        135 * v + gold * 19,
        142 * v - gold * 49,
        62 * v - gold * 21,
        0.09 * fibers + 0.14 * n,
        0.068 * n,
        0.1,
      )
    else
      crown.ink(
        size * 0.75 + i,
        j,
        1,
        93 * v + gold * 53 + 41 * mid + 19 * rim,
        124 * v - 14 * gold + 23 * mid,
        45 * v - 6 * gold + 9 * mid,
        0.33 * Math.tanh(35 * x) + 0.061 * fibers + 0.074 * n,
        0.035 * n,
        0.86 - 0.51 * mid - 0.4 * aging,
        x, t, 0, 1,
      )
  }
const targets = process.env.COVE_PALM_TARGETS?.split(',')
if (!targets || targets.includes('frond')) await crown.save('frond')
if (!targets || targets.includes('parlor')) await under.save('parlor')
