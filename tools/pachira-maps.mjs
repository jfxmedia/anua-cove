// Resample individual leaflets from the CC0 Pachira aquatica 01 plate.
// The original scan is the surface, not a whole branch enlarged to tree size.
import sharp from 'sharp'
import { rng, clamp, smooth } from '../src/coast.js'
import { plate } from './leaf-plate.mjs'
const { floor, sin, cos, abs, PI, exp, round, hypot, min, max } = Math
const rand = rng(907421)
const read = async (suffix) =>
  sharp('public/assets/leaves' + suffix + '.webp')
    .ensureAlpha()
    .raw()
    .toBuffer()
const [rgb, norm] = await Promise.all([read(''), read('-n')])
const size = 1024,
  map = plate(size * 2)
// Midvein base, tip and half width, measured in the source albedo.
const samples = [
  [295, 392, 210, 51, 52],
  [758, 318, 627, 51, 45],
  [757, 320, 510, 356, 40],
  [299, 394, 467, 159, 44],
  [292, 400, 51, 410, 46],
  [769, 313, 886, 102, 42],
]
for (let panel = 0; panel < 4; panel++) {
  const ox = (panel % 2) * size,
    oy = floor(panel / 2) * size
  function ink(x, y, ...data) {
    if (x > 3 && x < size - 4 && y >= 0 && y < size - 4) map.ink(ox + x, oy + y, ...data)
  }
  function leaflet(cx, cy, angle, length, width, tone) {
    const [sx, sy, ex, ey, sw] = samples[floor(rand() * samples.length)]
    const sl = hypot(ex - sx, ey - sy),
      tx = (ex - sx) / sl,
      ty = (ey - sy) / sl
    const flip = rand() < 0.5 ? -1 : 1,
      ax = sin(angle),
      ay = cos(angle)
    const curl = (rand() - 0.5) * 0.32,
      roll = (rand() - 0.5) * 0.59
    const amber = rand() ** 5
    const limit = length * 1.12
    for (let y = max(0, floor(cy - limit)); y < min(size, cy + limit); y++)
      for (let x = max(0, floor(cx - limit)); x < min(size, cx + limit); x++) {
        const u = ((x - cx) * ax + (y - cy) * ay) / length
        if (u < 0 || u > 1) continue
        const v = ((x - cx) * ay - (y - cy) * ax) / width - curl * sin(u * PI)
        const w = 0.042 + 0.945 * sin(PI * u) ** 0.77 * (1.11 - 0.23 * u + 0.055 * sin(13 * u + angle))
        if (abs(v) > w + 0.04) continue
        const t = 0.011 + 0.966 * u
        let p = sw * flip * v
        const sample = () =>
          4 * (round(sx + tx * t * sl + ty * p) + 1024 * round(sy + ty * t * sl - tx * p))
        let k = sample()
        // Avoid pulling the background and the neighbouring leaflet into the rim.
        if (rgb[k + 3] < 175) {
          p *= 0.47
          k = sample()
        }
        if (rgb[k + 3] < 175) continue
        const vein = exp(-((v * width * 0.73) ** 2)),
          rim = smooth(0.87, 1, abs(v) / w)
        const aged = amber * (0.42 + rim * 0.52 + smooth(0.69, 1, u))
        const gain = tone * (0.87 + 0.11 * u + 0.09 * sin(u * 5 - v) + 0.11 * rand() + 0.08 * rim)
        const nx = (norm[k] - 128) / 127,
          ny = (128 - norm[k + 1]) / 127
        const along = tx * nx + ty * ny
        const n =
          flip * (ty * nx - tx * ny) + 0.29 * Math.tanh(v * 6) + roll * u - 0.46 * vein * v * width
        ink(
          x,
          y,
          clamp((w - abs(v)) * width + 0.5),
          rgb[k] * gain + vein * 32 + aged * 32,
          rgb[k + 1] * gain + vein * 21 + aged * 5,
          rgb[k + 2] * gain + vein * 6,
          n * ay + ax * along,
          ay * along - n * ax,
          0.69 + 0.11 * u - 0.52 * vein - 0.16 * aged,
          v / w, u, ax, ay,
        )
      }
  }
  function stalk(x, y, X, Y, r, width, shade) {
    const dx = X - x,
      dy = Y - y,
      h = hypot(dx, dy)
    for (let j = max(0, floor(min(y, Y) - r)); j < max(y, Y) + r; j++)
      for (let i = floor(min(x, X) - r); i < max(x, X) + r; i++) {
        const t = clamp(((i - x) * dx + (j - y) * dy) / (h * h))
        const w = r + (width - r) * t,
          dist = hypot(i - x - t * dx, j - y - t * dy)
        if (dist > w + 1) continue
        const fold = ((i - x) * dy - (j - y) * dx) / h / w
        const tint = shade * (0.82 + 0.21 * fold + 0.24 * rand())
        ink(
          i,
          j,
          clamp(w + 0.5 - dist),
          111 * tint,
          123 * tint,
          57 * tint,
          (fold * dy) / h,
          (-fold * dx) / h,
          0.14,
        )
      }
  }
  const nodes = [
    [panel % 2 ? -120 : 84, 190],
    [panel % 2 ? 165 : -183, 288],
    [250, 512],
    [-233, 541],
    [14, 711],
  ]
  if (panel === 2) nodes.push([-157, 776], [170, 758])
  const lean = rand() - 0.5
  let x = 512,
    y = 0
  const onAxis = (t) => 512 + lean * 169 * t + 16 * sin(5 * t)
  for (let j = 1; j <= 8; j++) {
    const t = j / 8
    stalk(x, y, onAxis(t), 733 * t, 13 - 1.27 * (j - 1), 13 - 1.27 * j, 0.82 + t * 0.53)
    x = onAxis(t)
    y = 733 * t
  }
  for (let j = 0; j < nodes.length; j++) {
    const [dx, dy] = nodes[j]
    const X = 512 + dx + (rand() - 0.5) * 62,
      Y = dy + (rand() - 0.5) * 36
    const t = (Y - 100 - 27 * rand()) / 733
    stalk(onAxis(t), 733 * t, X, Y, 5.2, 3.1, 1.31)
    const az = Math.atan2(X - onAxis(t), Y - 733 * t)
    const length = (182 + rand() * 62) * (panel === 2 ? 0.87 : 1)
    const gain = 1.38 + 0.37 * rand() + j * 0.045
    const count = panel === 3 || (j === 2 && panel === 1) ? 7 : 5
    for (let i = 0; i < count; i++) {
      const rank = (2 * i) / (count - 1) - 1
      const angle = az + rank * (2.05 + 0.27 * rand()) + (rand() - 0.5) * 0.26
      const l = length * (1.05 - 0.42 * rank ** 2) * (0.94 + 0.12 * rand())
      leaflet(X, Y, angle, l, l * (0.138 + 0.069 * rand()), gain * (0.88 + 0.21 * rand()))
    }
  }
}
await map.save('pachira')
