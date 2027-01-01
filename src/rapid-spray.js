import { rng, smooth } from './coast.js'
import { flowFraction } from './rain-cycle.js'
import { course, stationAt, upperAt } from './upper-course.js'
import { obstacles } from './upper-obstacles.js'
import { rapids } from './upper-rapids.js'

const { floor, min, max, sqrt, sin, cos, imul } = Math
const rate = 35, life = .54, slots = Math.ceil(rate * life) + 1
const history = []

// Reconstruct each short-lived spray event from the water clock. Cache
// one flight interval per rock. Neither drawing rate nor a late arrival
// can change the launch energy or replay a missed splash as a new one.
function launch(b, j, tick) {
  const index = j * slots + ((tick % slots) + slots) % slots
  const event = history[index] ??= {}
  if (event.tick === tick && flowFraction(event.born) === event.supply) return event.drop
  const random = rng(imul(j + 1, 0x9e3779b1) ^ imul(tick, 0x85ebca6b))
  const born = (tick + random()) / rate, supply = flowFraction(born)
  event.tick = tick
  event.born = born
  event.supply = supply
  event.drop = null
  if (random() >= supply * smooth(.22, 1, supply)) return
  const axis = stationAt(b.s)
  const angle = (random() - .5) * 4.1, a = cos(angle), c = sin(angle)
  const nx = axis.tx * a - axis.tz * c, nz = axis.tz * a + axis.tx * c
  const r = b.r * (1.085 + .19 * random())
  const x = b.x + r * nx, z = b.z + r * nz
  const p = upperAt(x, z)
  if (!p || p.depth < .022) return
  const flow = rapids(p)
  if (random() >= flow.air) return

  // The bow redirects part of the incoming head upwards. The rest
  // skims the face tangentially, carrying more speed on the shoulders.
  const into = min(0, nx * flow.vx + nz * flow.vz)
  const carry = supply * (.32 + .3 * random()), spread = .04 + .19 * random()
  const vx = (flow.vx - into * nx) * carry + spread * nx
  const vz = (flow.vz - into * nz) * carry + spread * nz
  const energy = .21 * (flow.vx ** 2 + flow.vz ** 2) + 19.62 * max(0, flow.lift)
  const up = supply * min(1.56, sqrt(energy) * (.53 + .91 * random()))
  const head = p.level + flow.lift * supply

  // First intersect the tangent plane, then account for the changing
  // pressure head and bed slope along the descending arc.
  let end = max(0, (up - (p.tx * vx + p.tz * vz) * p.slope) / 4.905)
  let drift
  for (let i = 0; i < 3; i++) {
    const q = upperAt(x + vx * end, z + vz * end)
    if (!q || q.depth <= .007) return
    drift = rapids(q)
    const drop = head - q.level - supply * drift.lift
    end = (up + sqrt(max(0, up * up + 19.62 * drop))) / 9.81
  }
  const radius = .0019 + .0039 * random(), survival = .075 + .15 * random()
  event.drop = { born, x, z, head, vx, vz, up, end, radius, survival,
    dx: drift.vx * supply, dz: drift.vz * supply }
  return event.drop
}

export function rapidSpray(t, eye, spray, radii, flight, n) {
  if (!eye || eye.x < course[0].x - 15 || n >= radii.length) return n
  const supply = flowFraction(t)
  if (supply <= .16) return n
  const limit = min(radii.length, n + 192)
  for (let j = 0; j < obstacles.length && n < limit; j++) {
    const b = obstacles[j]
    const range = (eye.x - b.x) ** 2 + (eye.z - b.z) ** 2
    if (range >= 225) continue
    const near = smooth(225, 81, range)
    for (let i = floor(t * rate); i >= floor((t - life) * rate) && n < limit; i--) {
      const d = launch(b, j, i)
      if (!d) continue
      const age = t - d.born, elapsed = age - d.end
      if (age < 0 || age >= life || elapsed >= d.survival) continue

      // Once a bead returns, a small cap rides the receiving flow and
      // drains into the moving foam. Never continue the arc below water.
      const arc = min(age, d.end), drift = max(0, elapsed)
      const x = d.x + d.vx * arc + d.dx * drift, z = d.z + d.vz * arc + d.dz * drift
      const p = upperAt(x, z)
      if (!p || p.depth <= .007) continue
      const level = p.level + supply * rapids(p).lift
      const y = drift ? level + .001 : d.head + age * (d.up - 4.905 * age)
      if (y < level || obstacles.some(o => y < o.top && (x - o.x) ** 2 + (z - o.z) ** 2 < o.r * o.r)) continue
      const fade = min(1, age * 70, (life - age) * 18) * smooth(d.survival, .03, drift)
      spray[3 * n] = x
      spray[3 * n + 1] = y
      spray[3 * n + 2] = z
      flight[4 * n] = drift ? d.dx : d.vx
      flight[4 * n + 1] = drift ? (d.dx * p.tx + d.dz * p.tz) * p.slope : d.up - 9.81 * age
      flight[4 * n + 2] = drift ? d.dz : d.vz
      // Existing canopy-lit, depth-tested glints with subpixel coverage.
      flight[4 * n + 3] = -3 - near * fade
      radii[n++] = d.radius * (drift ? 1.36 : 1)
    }
  }
  return n
}
