// Traced down the inland-up atlas in 5 m northing intervals. Positive X
// points left on that map. The ends run out through the intertidal shelf.
const cut = [
  480, 485, 494, 496, 520, 523, 533, 536, 540, 540, 541, 542, 542, 544, 544, 547,
  546, 546, 554, 564, 571, 576, 582, 591, 602, 612, 623, 628, 636, 641, 643, 644,
  646, 647, 648, 650, 650, 650, 646, 646, 641, 638, 635, 632, 630, 629, 628, 628,
  625, 622, 620, 615, 614, 608, 605, 598, 593, 590, 588, 586, 584, 582, 578, 578,
  578, 580, 582, 586, 586, 588, 589, 590, 592, 594, 598, 599, 598, 597, 593, 588,
  584, 576, 572, 561, 556, 550, 541, 530, 518, 504, 499, 488, 480,
]
export const summit = { x: 458, z: 160, y: 118 }
export const cliffStart = [670, 94, 1.975, 0.36, 2.22, 0]

function ramp(u) {
  const t = Math.max(0, Math.min(1, u))
  return t * t * (3 - 2 * t)
}

export function cliffX(z) {
  const t = Math.min(cut.length - 1, Math.max(0, (z + 190) / 5))
  const i = Math.floor(t)
  const line = cut[i] + (cut[Math.min(i + 1, cut.length - 1)] - cut[i]) * (t - i)
  // Recessed clefts between projecting ribs, inside the width of the mark.
  const joint = Math.abs(Math.sin(z * 0.31 + 0.62 * Math.sin(z * 0.77)))
  return line - 4.2 + 1.4 * joint + 0.8 * Math.sin(0.098 * z) + 0.28 * Math.sin(1.86 * z)
}

export function cliffWidth(z) {
  return 8.4 + 1.6 * Math.sin(z * 0.072) + 1.1 * Math.sin(0.22 * z + 1)
}

function crown(dx, dz, h) {
  // Skew the spine toward the existing ridge. Weathered spurs die away
  // at the tip so the surveyed star remains the unique high point.
  const u = dx + 0.32 * dz
  const r = Math.sqrt(u * u + 1.26 * dz * dz)
  const folds = 4.2 * Math.sin(0.19 * u + 0.051 * dz) + 2.6 * Math.sin(0.24 * dz - 0.083 * u)
    + 1.3 * Math.sin(0.51 * u + 0.26 * dz) + 0.52 * Math.sin(0.97 * dz - 0.62 * u)
  const rock = summit.y - r * (0.94 * ramp(r / 14) + 0.006 * r) + ramp(r / 24) * folds
  return h + Math.max(0, rock - h) * ramp((rock - h) / 8)
}

export function shapeTerrain(x, z, h) {
  if (x < 368) return h
  if (x < 548 && z > 80 && z < 240) h = crown(x - summit.x, z - summit.z, h)
  if (x < 474) return h
  const d = x - cliffX(z)
  if (d <= 0) return h
  const width = cliffWidth(z)
  // Continue the submerged cobble bench into open water. Never bring
  // submerged terrain up to follow the cliff near either end.
  if (d >= width) return Math.min(h, -1.35 - 10.65 * ramp((d - width) / 24))
  const t = d / width
  const split = 0.4 + 0.14 * Math.sin(0.082 * z) + 0.062 * Math.sin(0.48 * z + 0.71)
  const middle = 0.53 + 0.13 * Math.sin(0.13 * z + 1.7)
  const drop = 0.13 * t + middle * ramp(t / split)
    + (0.87 - middle) * ramp((t - split - 0.06) / (0.94 - split))
  return h - Math.max(0, h + 1.35) * drop
}
