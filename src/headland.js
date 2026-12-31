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
export const cliffStart = [615, 92, .69, .096, 2.22, 0]
export const pocketStart = [566.2, 135, -.43, -.105, 2.22, 0]

function ramp(u) {
  const t = Math.max(0, Math.min(1, u))
  return t * t * (3 - 2 * t)
}

function trace(z) {
  const t = Math.min(cut.length - 1, Math.max(0, (z + 190) / 5))
  const i = Math.floor(t)
  return cut[i] + (cut[Math.min(i + 1, cut.length - 1)] - cut[i]) * (t - i)
}

// Alongshore centre, south/north lengths, depth of the embayment and
// horizontal run from the top of the beach to the nearshore sand apron.
const bays = [
  [-111, 27, 23, 6, 14],
  [19, 35, 30, 10, 19],
  [122, 36, 35, 13, 21],
  [212, 17, 25, 5, 15],
]

// Terrain grids and the swash survey sample a whole row at a time.
let row
function profile(z) {
  if (row?.z === z) return row
  let rock = 1, recess = 0, sand = 0
  for (const [centre, south, north, depth, run] of bays) {
    const t = Math.abs(z - centre) / (z < centre ? south : north)
    if (t >= 1) continue
    rock = ramp((t - .39) / .61)
    recess = depth * (1 - t * t) ** 2
    sand = run * (1 - .21 * t * t)
    break
  }
  const line = trace(z)
  // At a bay the foreshore is smoother than the jointed limestone points.
  const arc = (trace(z - 10) + 2 * trace(z - 5) + 3 * line + 2 * trace(z + 5) + trace(z + 10)) / 9
  const joint = Math.abs(Math.sin(.31 * z + .62 * Math.sin(.77 * z)))
  const point = line - 1.25 + 1.4 * joint + .8 * Math.sin(.098 * z) + .28 * Math.sin(1.86 * z)
  const coast = point * rock + (arc + .31 * Math.sin(.41 * z)) * (1 - rock) - recess
  const width = (4.9 + 1.25 * Math.sin(.072 * z) + .85 * Math.sin(.29 * z)) * rock + sand * (1 - rock)
  const lip = coast - .76 * width
  const reef = 2.8 + .78 * Math.sin(.11 * z) + .45 * Math.sin(.25 * z + 1) + .18 * joint
  const height = reef * rock + (1.24 + .16 * Math.sin(.16 * z)) * (1 - rock)
  // Filter the original trace at the scale of the foothills. A metre-wide
  // notch cut by waves should never run all the way up the mountain.
  const back = (trace(z - 40) + 2 * trace(z - 20) + 3 * line + 2 * trace(z + 20) + trace(z + 40)) / 9
  row = { z, rock, lip, width, height, back, split: .39 + .12 * Math.sin(.18 * z) + .055 * joint }
  return row
}

export const exposure = z => profile(z).rock
export const cliffX = z => profile(z).lip
export const cliffWidth = z => profile(z).width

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
  const { lip, width, rock, height, back, split } = profile(z)
  const d = x - lip
  if (d >= width) {
    const run = d - width
    return Math.min(h, -.56 - 1.04 * ramp(run / 12) - 10.4 * ramp((run - 5) / 36))
  }
  if (d >= 0) {
    const t = d / width
    // Two unequal ledges and a shallow tidal bench pass laterally into
    // a low berm, a gently shelving swash face and a submerged sand toe.
    const block = .08 * t + .54 * ramp(t / split) + .38 * ramp((t - split - .08) / (.85 - split))
    const beach = t * (.85 + .15 * t) - .032 * Math.sin(Math.PI * 2 * t)
    return Math.min(h, height - (height + .56) * (block * rock + beach * (1 - rock)))
  }
  // Round off the base of the slope behind the low coastal terrace.
  // Preserve the inland survey wherever it already sits below this grade.
  const inland = back - x
  if (inland < 153) {
    const apron = ramp(-d / 15)
    const meander = 3.8 * Math.sin(.087 * z + .033 * x) + 2.2 * Math.sin(.156 * z - .071 * x)
    const hollow = Math.max(0, back - lip - 6) * (1 - ramp((-d - 14) / 90))
    const rise = Math.max(0, inland - hollow - 14 + meander)
    const slope = 1.21 * rise * rise / (rise + 9)
    const shore = height + .035 * -d + .16 * Math.sin(.58 * x + .37 * z) * apron
    const grade = shore + ramp(-d / 35) * (slope + 2.8 - height)
    const blend = 8 * ramp((-d - 10) / 34)
    const smooth = Math.max(0, blend - Math.abs(grade - h))
    h = Math.min(h, grade) - (blend ? .25 * smooth * smooth / blend : 0)
  }
  return h
}
