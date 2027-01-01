import { stationAt, upperAt } from './upper-course.js'
import { obstacles } from './upper-obstacles.js'

// Ramps retained at the bank and by a boulder, as at La Selva. The root
// end A is embedded in the bar. B is the broken end in the current. Keep
// the centreline independent of the flow it displaces and of land().
function ramp(station, run, bank, height, offset, draft, r) {
  const stone = obstacles.find(b => Math.abs(b.s - station) < .05)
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
  ramp(32.22, 2.3, .25, .211, .1, .055, .153),
  ramp(102.23, 1.48, .28, .164, .025, .045, .112),
  ramp(155.29, -1.63, .25, .197, .018, .05, .165),
  ramp(196.01, .48, .59, .293, -.09, .048, .111),
  ramp(240.32, 1.75, .15, .139, .06, .07, .17),
]
