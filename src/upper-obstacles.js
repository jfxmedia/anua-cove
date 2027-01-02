import { nearestTrail } from './mountain.js'
import { course, stationAt } from './upper-course.js'

// The hydraulic footprint is a waterline radius. The matching weathered
// block can extend farther below the water. Keep the survey independent
// of land(), which in turn needs the channel and obstacle field.
// Five key blocks retain the broken trees. Give them fixed seats so
// changing a riffle upstream cannot drop a log into open water.
export const obstacles = []
export const seats = [
  [32.22,-.609,.281,.219], [102.23,-.192,.242,.178], [155.29,-.171,.126,.094],
  [196.01,.141,.169,.074], [240.32,-.202,.27,.146],
].map(([s, side, r, rise]) => add(stationAt(s), side, r, rise))

function add(p, side, r, rise) {
  const x = p.x - p.tz * side, z = p.z + p.tx * side
  const b = { x, z, r, top: p.level + rise, s: p.s, side }
  obstacles.push(b)
  return b
}

let seed = 873168
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296

// At each step the largest fragment is lodged against one shoulder.
// A train of smaller pieces fans obliquely down the bed. Offset the
// opposite stones along the flow to leave a continuous open passage.
function block(s, sign, size, lane) {
  // Two shallow fords cross the rock train. Leave the approach to
  // the low fork of the deadfall and the gravel tongue unobstructed.
  if (Math.abs(s - 173) < 1.07 || Math.abs(s - 197.2) < 1.14 || Math.abs(s - 194.2) < .84) return
  const p = stationAt(s)
  const r = Math.min(size, .355 * p.width)
  const side = sign * Math.max(.48 + 1.2 * r - p.width, (p.width - .77 * r) * lane)
  const x = p.x - p.tz * side, z = p.z + p.tx * side
  if (Math.abs(side) > p.width - .52 * r || (nearestTrail(x, z)?.distance ?? 6) < 1.1 + r) return
  if (obstacles.some(b => Math.abs(b.s - s) < 1.28 * (r + b.r))) return
  return add(p, side, r, r * (.36 + .61 * random()))
}

// Station, uphill extent, side of the buttress and largest block.
const steps = [
  [19.9,1.7,-1,.19], [31.6,2.7,1,.31], [35.6,1.4,-1,.22], [40.1,2.8,1,.24],
  [49.6,1.7,-1,.27], [52.1,3.1,-1,.32], [60.8,2.5,1,.25], [77.3,1.7,1,.18],
  [94,1.3,-1,.2], [101.5,2.1,-1,.29], [105.5,2.5,1,.27], [111.9,1.8,1,.23],
  [120.3,3.6,-1,.33], [130.6,2.8,1,.26], [143.2,1.4,-1,.22], [146.5,2.9,-1,.3],
  [156.1,1.9,1,.27], [159.5,2.8,-1,.28], [164.2,1.6,1,.19], [170.1,4.2,1,.32],
  [175.1,4.1,-1,.28], [186.2,4.5,1,.3], [191.1,3.4,-1,.27], [196.8,1.8,-1,.22],
  [200,1.7,1,.2], [229.9,1.9,1,.29], [232.4,3.1,1,.25], [236.1,3.2,-1,.3],
  [241,2.8,1,.26], [250,3.6,-1,.27], [255.1,1.6,1,.24], [260.1,1.4,-1,.18],
]
for (const [start, length, side, size] of steps) {
  let turn = side
  for (let s = start + length; s >= start; s -= .47 + random() * .41) {
    const fraction = (s - start) / length
    block(s, turn, size * (.48 + .52 * fraction) * (.9 + .18 * random()), .36 + .59 * random())
    if (random() < .63) turn = -turn
  }
}
// Occasional outliers at the tails of pools and along undercut banks.
for (let s = 4.7; s < course.at(-1).s - 3; s += 1.6 + 3.9 * random()) {
  const p = stationAt(s)
  if (p.width > .94 || random() > .35 + .54 * Math.abs(p.bend) + p.slope) continue
  block(s, Math.sign(-p.bend) || 1, .117 + .082 * random(), .82)
}
