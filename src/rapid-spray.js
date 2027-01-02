import { rng, smooth } from './coast.js'
import { flowFraction } from './rain-cycle.js'
import { course, stationAt, upperAt } from './upper-course.js'
import { obstacles } from './upper-obstacles.js'
import { stageDrop, stageSpeed } from './upper-grade.js'
import { rapids, touchesWood } from './upper-rapids.js'
import { wood } from './upper-wood.js'

const { floor, min, max, sqrt, sin, cos, imul } = Math
const rate = 35, life = .54, slots = Math.ceil(rate * life) + 1
const history = []

// Sample a few patches on the upstream face of each wetted trunk.
// Raised sections and deep, submerged branches have no surface source.
const sites = obstacles.slice()
for (const b of wood) {
  const dx = b.bx - b.ax, dz = b.bz - b.az, length = Math.hypot(dx, dz)
  const count = Math.ceil(length / (2 * b.r))
  for (let i = 0; i < count; i++) {
    const t = (i + .5) / count, x = b.ax + t * dx, z = b.az + t * dz
    const p = upperAt(x, z)
    if (!p || p.depth <= 0) continue
    const wet = b.r ** 2 - (b.ay + (b.by - b.ay) * t - p.level) ** 2
    if (wet <= 0) continue
    const sign = Math.sign(dx * p.tz - dz * p.tx)
    sites.push({ x, z, r: sqrt(wet), nx: -sign * dz / length, nz: sign * dx / length })
  }
}

// Restrict impact checks to the few stones intersecting a metre tile.
// Rocky steps should cost local contacts, even with a long valley.
const nearby = new Map()
for (const b of obstacles) {
  for (let x = floor(b.x - b.r); x <= floor(b.x + b.r); x++)
    for (let z = floor(b.z - b.r); z <= floor(b.z + b.r); z++) {
      const cell = x + 256 * z
      if (!nearby.has(cell)) nearby.set(cell, [])
      nearby.get(cell).push(b)
    }
}
function blocked(x, y, z) {
  const rocks = nearby.get(floor(x) + 256 * floor(z))
  if (rocks) for (const o of rocks)
    if (y < o.top && (x - o.x) ** 2 + (z - o.z) ** 2 < o.r * o.r) return true
  return touchesWood(x, y, z)
}

// Reconstruct each short-lived spray event from the water clock. Cache
// one flight interval per site. Neither drawing rate nor a late arrival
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
  let { nx, nz } = b, offset = 0
  if (nx === undefined) {
    const axis = stationAt(b.s)
    const angle = (random() - .5) * 4.1, a = cos(angle), c = sin(angle)
    nx = axis.tx * a - axis.tz * c
    nz = axis.tz * a + axis.tx * c
  } else offset = b.r * (2 * random() - 1)
  const r = b.r * (1.085 + .19 * random())
  const x = b.x + r * nx - offset * nz, z = b.z + r * nz + offset * nx
  const p = upperAt(x, z)
  if (!p) return
  const drawdown = stageDrop(p.level, supply)
  if (p.depth - drawdown < .022) return
  const flow = rapids(p)
  const speed = stageSpeed(flow.hydraulicDepth, drawdown, supply)
  if (random() >= flow.air) return

  // The bow redirects part of the incoming head upwards. The rest
  // skims the face tangentially, carrying more speed on the shoulders.
  const into = min(0, nx * flow.vx + nz * flow.vz)
  const carry = speed * (.32 + .3 * random()), spread = .04 + .19 * random()
  const vx = (flow.vx - into * nx) * carry + spread * nx
  const vz = (flow.vz - into * nz) * carry + spread * nz
  const energy = .21 * speed ** 2 * (flow.vx ** 2 + flow.vz ** 2) + 19.62 * supply * max(0, flow.lift)
  const up = min(1.56, sqrt(energy) * (.53 + .91 * random()))
  const head = p.level - drawdown + flow.lift * supply
  if (blocked(x, head, z)) return

  // First intersect the tangent plane, then account for the changing
  // pressure head and bed slope along the descending arc.
  let end = max(0, (up - (p.tx * vx + p.tz * vz) * p.slope) / 4.905)
  let drift, slip
  for (let i = 0; i < 3; i++) {
    const q = upperAt(x + vx * end, z + vz * end)
    if (!q) return
    const fall = stageDrop(q.level, supply)
    if (q.depth - fall <= .007) return
    drift = rapids(q)
    slip = stageSpeed(drift.hydraulicDepth, fall, supply)
    const drop = head - q.level + fall - supply * drift.lift
    end = (up + sqrt(max(0, up * up + 19.62 * drop))) / 9.81
  }
  const radius = .0019 + .0039 * random(), survival = .075 + .15 * random()
  event.drop = { born, x, z, head, vx, vz, up, end, radius, survival,
    dx: drift.vx * slip, dz: drift.vz * slip }
  return event.drop
}

// A cluster can fill the shared sprite buffer. Prioritize local detail
// without changing launch seeds, event history or the river simulation.
const visible = [], distances = new Float32Array(sites.length)
const nearest = (a, b) => distances[a] - distances[b]
export function rapidSpray(t, eye, spray, radii, flight, n) {
  if (!eye || eye.x < course[0].x - 15 || n >= radii.length) return n
  const supply = flowFraction(t)
  if (supply <= .16) return n
  const limit = min(radii.length, n + 192)
  visible.length = 0
  for (let j = 0; j < sites.length; j++) {
    const b = sites[j]
    const range = (eye.x - b.x) ** 2 + (eye.z - b.z) ** 2
    if (range >= 225) continue
    distances[j] = range
    visible.push(j)
  }
  visible.sort(nearest)
  for (const j of visible) {
    if (n >= limit) break
    const b = sites[j], near = smooth(225, 81, distances[j])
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
      if (!p) continue
      const drop = stageDrop(p.level, supply)
      if (p.depth - drop <= .007) continue
      const level = p.level - drop + supply * rapids(p).lift
      const y = drift ? level + .001 : d.head + age * (d.up - 4.905 * age)
      if (y < level || blocked(x, y, z)) continue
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
