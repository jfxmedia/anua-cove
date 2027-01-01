import { stationAt, upperAt } from './upper-course.js'
import { seats } from './upper-obstacles.js'

// Ramps retained at the bank and by a boulder, as at La Selva. The root
// end A is embedded in the bar. B is the broken end in the current. Keep
// the centreline independent of the flow it displaces and of land().
function ramp(stone, run, bank, height, offset, draft, r) {
  const a = stationAt(stone.s + run), b = stationAt(stone.s)
  const d = Math.sign(stone.side) * (a.width + bank)
  const ax = a.x - a.tz * d, az = a.z + a.tx * d
  const end = Math.sign(run) * stone.r * .95
  const bx = stone.x + b.tx * end - b.tz * offset
  const bz = stone.z + b.tz * end + b.tx * offset
  const ay = upperAt(ax, az).level + height
  const by = upperAt(bx, bz).level - draft
  return { ax, ay, az, bx, by, bz, r }
}

export const wood = [
  ramp(seats[0], 2.3, .25, .222, .1, .004, .153),
  ramp(seats[1], 1.48, .28, .164, .025, .045, .112),
  ramp(seats[2], -1.63, .25, .197, .018, .05, .165),
  ramp(seats[3], .48, .59, .293, -.09, .048, .111),
  ramp(seats[4], 1.75, .15, .139, .06, .07, .17),
]
