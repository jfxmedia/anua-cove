import { upperAt, upperDischarge } from './upper-course.js'
import { rapids } from './upper-rapids.js'
import { ledgeFront, ledgeHeight } from './falls-rock.js'

// Looking inland (+Z), the summit is to the left (+X). Follow distance
// along the bends, not the straight line from the beach to the source.
export const falls = { x: 15.5, z: 22, y: .5, drop: 1.83, speed: 1.35, width: .82 }
export const pool = { x: 11.4, z: falls.z, rx: 4.35, rz: 3.15 }
// The named start looks obliquely across the three drops from the shallows.
export const fallsView = [10.5, 20.8, -1.862, -.143]
export const discharge = upperDischarge
// The landing reference for audio and probes follows the last rock edge.
// The moving pressure footprint itself comes from individual impacts.
const toe = ledgeFront(1, falls.z)
export const landing = toe - 1.08 * Math.sqrt(2 * (ledgeHeight(1, toe, falls.z) - falls.y) / 9.81)
const { sin, cos, min, max, abs, hypot, floor } = Math

const mix = (a, b, u) => a + (b - a) * u
function ramp(a, b, v) {
  const u = min(1, max(0, (v - a) / (b - a)))
  return u * u * (3 - 2 * u)
}

// Centre, rest elevation, half width, thalweg depth. The full route
// crosses the pool. The upper survey continues from the brink shelf.
const stations = [
  [6.9, 14.47, .234, 1.29, .22],
  [6.72, 16.55, .265, 1.2, .22],
  [7.5, 18.34, .306, 1.11, .23],
  [8.93, 19.53, .47, 1.16, .25],
  [9.98, 21.17, falls.y, 1.28, .268],
  [pool.x, pool.z, falls.y, 1.42, .28],
]
export const creekPath = []
const cells = new Map()
const key = (x, z) => floor(x / 3) + 64 * floor(z / 3)
for (let j = 1; j < stations.length; j++) {
  const a = stations[j - 1], b = stations[j]
  const before = stations[max(0, j - 2)], after = stations[min(stations.length - 1, j + 1)]
  const n = Math.ceil(hypot(b[0] - a[0], b[1] - a[1]) / .3)
  for (let i = j === 1 ? 0 : 1; i <= n; i++) {
    const u = i / n
    function curve(k) {
      return mix(a[k], b[k], u * u * (3 - 2 * u)) +
        .5 * u * (1 - u) * ((b[k] - before[k]) * (1 - u) - (after[k] - a[k]) * u)
    }
    const prev = creekPath.at(-1)
    const point = { x: curve(0), z: curve(1), level: min(falls.y, curve(2)), width: curve(3), depth: curve(4), s: 0 }
    creekPath.push(point)
    if (!prev) continue
    const dx = point.x - prev.x, dz = point.z - prev.z
    const length = hypot(dx, dz)
    point.s = prev.s + length
    const edge = { a: prev, b: point, dx, dz, inv: 1 / (length * length) }
    for (let row = floor((point.z - 6) / 3); row <= floor((point.z + 6) / 3); row++)
      for (let col = floor((point.x - 6) / 3); col <= floor((point.x + 6) / 3); col++) {
        const bucket = col + row * 64
        if (!cells.has(bucket)) cells.set(bucket, [])
        cells.get(bucket).push(edge)
      }
  }
}

// Conservative outer edge of the winding channel, including both
// width variations and the bank blend. Past it, only the pool can win.
const channelReach = max(...creekPath.map(p => p.x)) + max(...creekPath.map(p => p.width)) + .093 + .047 + .6

// Long-term scour follows the two neighbouring chutes. The faster
// branch enters farther back in the cleft. Both jets are moving toward
// the outlet as they dive, leaving a common hollow with a long tail.
// Keep the high side of the cut inside the toe of the supporting slabs.
export function plungeCut(x, z) {
  const run = x - landing, side = z - falls.z
  if (run <= -3.12 || run >= .64 || abs(side) >= 1.88) return 0
  const bend = side - .08 * sin(3.1 * run) - .03
  const slot = ramp(-.13, .36, side) * ramp(.98, .48, side)
  const along = run + .46 - .13 * slot
  const span = 1.46 + .23 * ramp(.2, -1.5, run) + .035 * sin(run * 5 + side)
  const q = (along / (along > 0 ? 1.18 : 2.62)) ** 2 + (bend / span) ** 2
  if (q >= 1) return 0
  // Deposited gravel fills the old shaft. The submerged sill turns up
  // sooner against the rock than the long fan towards the outlet.
  const toe = ramp(.52 + .12 * slot, -.08, run)
  return .278 * (1 - q) ** 2 * toe
}

// Positive bank distances are dry. Width, depth and current vary together.
// The same cross-section drives ground, contact, planting and the GPU atlas.
export function creekAt(x, z) {
  if (x >= 16.6) {
    const p = upperAt(x, z)
    if (!p) return null
    const flow = rapids(p)
    // The last metre of the upper run feeds the existing pressure chart.
    const blend = ramp(0, 1.5, p.s)
    p.vx = mix(-.75, flow.vx, blend)
    p.vz = mix(.158, flow.vz, blend)
    p.lift = flow.lift
    p.air = flow.air
    p.foam = flow.foam
    p.roller = flow.roller
    p.swirl = flow.swirl
    p.hydraulicDepth = flow.hydraulicDepth ?? p.centerDepth
    return p
  }
  if (z < 14 || z > 30 || x < 1) return null
  const dx = x - pool.x, dz = z - pool.z
  // At the brink there are two levels in the same vertical section.
  // Never slope the upper free surface down through the falling sheet.
  const run = x - falls.x
  if (run >= 0) {
    const span = abs(dz - .13 * sin(run * 2.2) * ramp(0, .52, run))
    // The upstream sheet overlaps the lip by a few centimetres. A shallow
    // notch across its full width keeps gravel below both outer trickles.
    const notch = .14 * ramp(.6, .04, run)
    // Match the first section of the upper survey across the shelf.
    const half = falls.width * .5 + .1 * ramp(.15, 1.25, run)
    const bank = span - half - notch
    let level = falls.y + falls.drop + .058 * run
    let depth = (.11 + .097 * ramp(0, 1.1, run)) * ramp(0, .28, -bank)
    // The survey enters obliquely. Match the entire transverse cut,
    // including its higher outer edge, without flattening the lip.
    if (run > .6 && span < .85) {
      const end = upperAt(16.6, z)
      const join = ramp(.6, 1.1, run) * ramp(.85, .6, span)
      level += (end.level - 2.3938) * join
      depth = mix(depth, end.depth, join)
    }
    const vx = -falls.speed + .61 * ramp(0, 1.25, run)
    const vz = -.21 * cos(run * 2.2) * ramp(0, .52, run)
    return bank >= 3.9 ? null : { bank, level, depth, vx, vz }
  }
  const radius = hypot(dx / pool.rx, dz / pool.rz)
  const scallop = .18 * sin(1.42 * x + .58 * z) + .12 * cos(2.13 * z - .5 * x)
  let bank = (radius - 1) * pool.rz + scallop
  let level = falls.y
  // Retain the shallow gravel shelf on the approach and at the banks.
  const apron = ramp(falls.x - 3.6, falls.x - 1, x) * ramp(2.6, .55, abs(dz))
  bank = mix(bank, x - falls.x + .34, apron)
  let depth = .28 * mix(ramp(0, 1.65, -bank), 1, apron) + plungeCut(x, z)
  // Broad, slow throughflow turns toward the narrow outlet. Keep the
  // faster impact current confined to a tongue below the falling water.
  const drift = discharge / (2 * pool.rz - 1.65) / max(.28, depth)
  let vx = -drift - .27 * ramp(landing - 2.5, landing - .35, x) * ramp(1.06, .2, abs(dz))
  let vz = -.85 * drift * ramp(falls.x - 1.6, pool.x - 1, x)
  const candidates = x <= channelReach + bank && cells.get(key(x, z))
  if (candidates) {
    let best = 36, edge, along
    for (const e of candidates) {
      const u = min(1, max(0, ((x - e.a.x) * e.dx + (z - e.a.z) * e.dz) * e.inv))
      const d = (x - e.a.x - e.dx * u) ** 2 + (z - e.a.z - e.dz * u) ** 2
      if (d < best) {
        best = d
        edge = e
        along = u
      }
    }
    if (edge) {
      const { a, b, dx, dz } = edge
      const s = mix(a.s, b.s, along)
      const width = mix(a.width, b.width, along) + .093 * sin(1.8 * s) + .047 * sin(2.45 * x - 2.3 * z)
      const r = Math.sqrt(best)
      const margin = r - width
      if (margin < bank + .6) {
        const side = (x - a.x) * dz > (z - a.z) * dx ? 1 : -1
        const u = side * r / width
        const channel = mix(a.depth, b.depth, along)
        const cut = channel * (1 - min(1, abs(u + .21 * sin(.53 * s) * (1 - u * u)) ** 1.9))
        // Depth times velocity integrated across the curved section.
        const speed = min(1.24, discharge / (1.16 * channel * width)) * (1 - .55 * min(1, u * u))
        const w = ramp(-.6, .6, bank - margin)
        level = mix(level, mix(a.level, b.level, along), w)
        depth = mix(depth, cut, w)
        vx = mix(vx, -speed * dx / (b.s - a.s), w)
        vz = mix(vz, -speed * dz / (b.s - a.s), w)
        bank = min(bank, margin) - .15 * max(0, 1 - abs(margin - bank) / .6) ** 2
      }
    }
  }
  if (bank >= 3.9) return null
  return { bank, level, depth, vx, vz }
}

const gravelX = .009, gravelZ = .008, gravelJoint = .005
const bedWeight = (bank, z) => ramp(14, 16.25, z) * ramp(3.9, .42, bank)
function cliffFace(run, side) {
  if (run >= 0 || run <= -2.6 || side >= 5.5) return 0
  return ramp(-.65 - 1.95 * ramp(1, 4, side), 0, run)
}

// Only a fully cut channel without a raised bank or cliff is independent
// of the underlying terrain. Bound all three gravel waves, rounding up.
const gravelPeak = gravelX + gravelZ + gravelJoint + 1e-6
export function sprayBedCeiling(x, z) {
  if (x >= falls.x || cliffFace(x - falls.x, abs(z - falls.z))) return Infinity
  const c = creekAt(x, z)
  if (!c || c.bank > 0 || bedWeight(c.bank, z) !== 1) return Infinity
  return c.level - c.depth + gravelPeak
}

// Bed relief is also sampled by the local wake boundary. Reduce the
// gravel height where it would otherwise close a shallow wet margin.
export function creekGravel(x, z, c) {
  const gravel = gravelX * sin(3.62 * x + z) + gravelZ * cos(4.19 * z - 1.7 * x) + gravelJoint * sin(7.4 * z + 5.7 * x)
  return c.s == null ? gravel : gravel * (1 - .6 * ramp(0, 3, c.s) * ramp(-.14, 0, c.bank))
}

export function creekBed(x, z, h) {
  // Ground is fixed. The pressure bow and transient aeration ride over
  // this bed and must never lift a stone, the player or a tree root.
  const c = x >= 16.6 ? upperAt(x, z) : creekAt(x, z)
  if (!c) return h
  const { level, bank, depth } = c
  // Erosion steepens the outer bank and leaves a low inside bar.
  const turn = c.s == null ? 0 : ramp(0, 3, c.s) * Math.tanh(7 * c.bend * Math.sign(c.side))
  let wall = .34 + .058 * sin(x + z * .4) - .13 * turn
  if (c.s > 3 && bank > .23) {
    // A depositional bench gives way to a steeper vegetated riser on
    // the inside. Bedrock noses project further out on the opposite
    // side, alternating with recesses along the same cut bank.
    const bar = ramp(.05, .85, turn) * (1 - ramp(.04, .19, c.slope))
    const lip = .74 + .42 * c.width + .22 * sin(.81 * c.s)
    const shelf = bar * (ramp(lip - .2, lip + .61, bank) - .45)
    const ledge = ramp(.05, .82, -turn) * ramp(.2, .84, bank)
    const ribs = .52 * sin(2.05 * x - .91 * z) + .48 * sin(.69 * x + 1.51 * z)
    const change = .23 * shelf + .19 * ledge + (.069 + .092 * ledge) * ribs
    wall = max(.11, wall + change * ramp(.23, .85, bank) * ramp(3, 8, c.s))
  }
  const y = level - depth + creekGravel(x, z, c) + max(0, bank) * wall
  const run = x - falls.x
  const bed = mix(h, y, bedWeight(bank, z))
  // Broaden the cliff into the shoulders. At the lip the rock stays
  // under the departing sheet, with room for the impact on the shelf below.
  const side = abs(z - falls.z)
  const face = cliffFace(run, side)
  if (!face) return bed
  const rimHeight = creekBed(falls.x, z, h)
  return mix(bed, rimHeight, face * ramp(5.5, 4.65, side))
}
