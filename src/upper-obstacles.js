import { nearestTrail } from './mountain.js'
import { course, stationAt } from './upper-course.js'

// The hydraulic footprint is a waterline radius. The matching weathered
// block can extend farther below the water. Keep the survey independent
// of land(), which in turn needs the channel and obstacle field.
export const obstacles = []
let seed = 873168
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296

// Local steps catch coarse bedload. Leave longer clear reaches in between
// and a connected passage opposite the projecting shoulder of each rock.
for (let s = 3.6; s < course.at(-1).s - 2.4; s += 1.25 + 1.83 * random() ** 2) {
  const p = stationAt(s)
  const steep = Math.min(1, p.slope * 6)
  if (random() > .075 + .67 * steep + Math.min(.2, Math.abs(p.bend))) continue
  const r = Math.min(.47 * p.width, .122 + random() * (.094 + .096 * steep))
  const sign = Math.abs(p.bend) > .09 && random() < .76 ? -Math.sign(p.bend) : random() < .5 ? -1 : 1
  const offset = Math.max(.49 + 1.2 * r - p.width, p.width * (.07 + .56 * random()))
  if (offset > p.width - .52 * r) continue
  const side = offset * sign
  const x = p.x - p.tz * side, z = p.z + p.tx * side
  if ((nearestTrail(x, z)?.distance ?? 6) < 1.1 + r) continue
  const top = p.level + r * (.39 + .68 * random())
  obstacles.push({ x, z, r, top, s, side })
}
