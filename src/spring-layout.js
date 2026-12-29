// Metres in the eastern bay. +Z is upstream. Each survey row is a
// cross-section of the bed, with independently shaped sand shoulders.
const { min, max, abs, cos, sin, exp } = Math
export const channelBounds = { left: 2.25, south: -7.5, width: 14.625, span: 26.25, dx: 0.1875 }
const channel = [
  //   z, center, west and east radius, bed, resting surface
  [-4.6, 6.62, 2.16, 2.53, -0.37, 0.0],
  [-2.0, 6.42, 1.87, 1.84, -0.272, 0.0],
  [-0.85, 6.18, 1.56, 1.48, -0.224, 0.001],
  [0.14, 6.17, 1.23, 1.38, -0.19, 0.011],
  [1.35, 6.69, 1.05, 1.23, -0.155, 0.028],
  [2.55, 7.78, 1.32, 1.08, -0.142, 0.047],
  [3.82, 8.32, 1.21, 0.96, -0.155, 0.064],
  [4.84, 8.04, 1.09, 1.16, -0.125, 0.082],
  [6.08, 6.84, 1.48, 1.2, -0.093, 0.103],
  [7.42, 5.54, 1.17, 1.32, -0.114, 0.13],
  [8.45, 5.19, 1.04, 1.2, -0.092, 0.153],
  [9.66, 5.62, 1.09, 1.34, -0.052, 0.174],
  [10.72, 6.59, 1.42, 1.08, -0.035, 0.19],
  [11.53, 7.1, 1.48, 1.64, -0.058, 0.209],
  [12.46, 7.32, 1.44, 1.56, -0.036, 0.226],
  [13.65, 7.03, 1.29, 1.36, -0.018, 0.232],
  [14.72, 6.88, 1.25, 1.32, 0.012, 0.234],
  [15.56, 6.78, 1.22, 1.28, 0.024, 0.248],
  [16.53, 6.68, 1.24, 1.18, 0.042, 0.264],
  [17.4, 6.69, 1.21, 1.16, 0.057, 0.282],
  [18.8, 7.05, 1.14, 1.1, 0.086, 0.320],
]
// Original planting thresholds depend on the former upper bank. Keep
// these rows confined to scatter so widening a bend doesn't reroll the
// western forest and rotate unrelated solid branches across a path.
const planting = [
  ...channel.slice(0, 14),
  [12.46, 7.32, 2.17, 2.56, -0.181, 0.226],
  [13.65, 7.03, 2.95, 3.21, -0.323, 0.232],
  [14.72, 6.83, 2.65, 3.14, -0.49, 0.234],
  [15.56, 6.49, 2.2, 2.61, -0.23, 0.234],
  [16.53, 6.28, 1.24, 1.68, 0.112, 0.234],
  [17.4, 6.58, 1.21, 1.42, 0.413, 0.234],
  [18.8, 6.73, 1.24, 1.49, 0.625, 0.234],
]
export function section(z, col = 1, rows = channel) {
  let j = 1
  while (j < rows.length - 1 && z > rows[j][0]) j++
  const p = rows[max(0, j - 2)],
    a = rows[j - 1],
    b = rows[j],
    n = rows[min(rows.length - 1, j + 1)]
  const d = b[0] - a[0],
    u = min(1, max(0, (z - a[0]) / d))
  const m = (d * (b[col] - p[col])) / (b[0] - p[0]),
    k = (d * (n[col] - a[col])) / (n[0] - a[0])
  return a[col] + u * u * (3 - 2 * u) * (b[col] - a[col]) + u * (1 - u) * (m * (1 - u) - k * u)
}
export function ease(a, b, x) {
  const q = max(0, min(1, (x - a) / (b - a)))
  return q * q * (3 - 2 * q)
}
export function head(z) {
  return section(z, 5)
}
export function channelWeight(x, z) {
  // The outer shelf curves seaward around the eastern headland. Finish
  // breaking the wave before it encounters any exposed sand in its lee.
  const b = channelBounds,
    east = b.left + b.width,
    north = b.south + b.span
  if (z <= b.south || z >= north || x <= b.left || x >= east) return 0
  const shoreward = z + 3 * ease(8.15, 13, x)
  return ease(-4.48, -1.3, shoreward) * ease(0, 1.18, min(x - b.left, east - x, north - z))
}
export function hollow(x, z, rows = channel) {
  const d = x - section(z, 1, rows)
  return (
    d / (section(z, d < 0 ? 2 : 3, rows) + 0.064 * sin(3.18 * z + 0.7 * x) + 0.028 * cos(6.3 * z - 1.72 * x))
  )
}
// Carry the dry banks out into the forest, beyond the limits of the
// water grid. Measure the slope in metres, independent of the local bed
// width. Round the channel into the whole bowl behind the spring.
export function gradeBanks(x, z, h) {
  if (z <= 2 || z >= 29 || x <= -7 || x >= 21) return h
  // Keep the western approach tied to the original lower bank datum.
  // The rising stream sets its own grade locally above the junction.
  const approach = ease(2.8, 4.75, x)
  const bankHead = head(min(z, 14.72))
  const level = bankHead + (head(z) - bankHead) * approach
  if (h <= level + 0.07) return h
  const bend = min(z, 11.5)
  const dx = x - (6.77 + 1.4 * cos(0.65 * (bend - 3.68)))
  const bank = Math.sqrt(dx * dx + (z - bend) ** 2) - 1.32
  const bowl = Math.sqrt((x - 6.92) ** 2 + (z - 14.26) ** 2) - 3.32
  // Smooth unions avoid a ridge across the inlet or a crease at the rim.
  const d = min(bank, bowl) - 0.125 * max(0, 2 - abs(bank - bowl)) ** 2
  const grade = 0.3 + 0.019 * sin(1.04 * x + 0.64 * z) + 0.009 * cos(1.42 * z - 0.65 * x)
  const slope = level + 0.105 + grade * 0.5 * (d + Math.sqrt(d * d + 0.18))
  const feather = min(0.19, slope - level - 0.07)
  const cut = max(0, h - slope + feather)
  const drop = cut < 2 * feather ? (cut * cut) / (4 * feather) : cut - feather
  // Leave the west beach approach intact until it curves to the source.
  return h - ease(2, 5.5, z) * (approach + (1 - approach) * ease(10, 13.5, z)) * drop
}

export function carve(x, z, h, scatter = false) {
  // Keep the authored channel fixed when the ocean coupling area changes.
  const w = ease(-4.48, -1.3, z) * ease(0, 1.18, min(x - 2.25, 12.375 - x, 18.75 - z))
  if (!w) return h
  const rows = scatter ? planting : channel
  const u = hollow(x, z, rows),
    v = abs(u)
  const bank = ease(0.82, 2.22, v)
  const pool = ease(11.35, 13.1, z)
  const below = section(z, 4, rows), level = section(z, 5, rows)
  const relief =
    0.011 * cos(2.67 * x + 0.81 * z) + 0.009 * sin(z * 3.7 - x * 4.1) + 0.0036 * sin(8.8 * x + 1.27 * z)
  // The deepest part runs off center on a bend. Rippled sand shoals
  // accumulate on the inside. A low tongue separates still and moving water.
  const slip = 0.29 * sin(0.685 * z - 1.18) * (1 - pool)
  const across = u - slip * (1 - u * u) * 0.83
  const profile = min(1.4, abs(across) ** 1.87)
  let bed = below + (level - below) * profile + relief
  bed += 0.043 * exp(-((x - 6.1) ** 2 / 0.44 + (z - 5.95) ** 2 / 0.82))
  bed += 0.055 * exp(-((x - 7.39) ** 2 / 0.17 + (z - 1.58) ** 2 / 0.44))
  if (scatter) bed -= 0.405 * exp(-((x - 7.05) ** 2 / 0.37 + (z - 14.47) ** 2 / 0.48))
  bed += pool * ((scatter ? 0.056 : 0.015) * sin(x * 2.5 + z * 0.74) * cos(1.89 * z) + 0.013 * cos(x * 6.7 - z * 2.17))
  if (v > 1) bed = min(bed, level + 0.31 * (v - 1) + relief + max(0, below - level))
  return h + w * (1 - bank) * (bed - h)
}
