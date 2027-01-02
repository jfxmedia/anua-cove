import { Vector3 } from 'three'
import { foliageBed } from './botany.js'
import { land, rng, smooth } from './coast.js'
import { indexObstacles, nearby } from './collisions.js'
import { shrubSize } from './forest-habitat.js'
import { plantSize } from './fronds.js'
import { nearestTrail } from './mountain.js'
import { springThicket } from './spring-thicket.js'
import { thicket } from './thicket.js'
import { floorSample } from './trail-floor.js'
import { understoryPlant } from './trail-plants.js'
import { sedges } from './understory.js'
import { course, stationAt, upperAt } from './upper-course.js'

const { atan2, floor, hypot, max, min, PI } = Math
const limit = course.at(-1).s - 3.048

// Moss cushions and short trailing spikemoss on the damp, shaded face.
// Cast from the channel to the actual limestone, including undercuts.
function rockGardens(rocks, west, bed, lightAt) {
  for (const o of rocks) {
    if (o.kind !== 'rock' || !o.upper || !o.shape || west !== (o.x < 39)) continue
    const p = upperAt(o.x, o.z)
    if (!p || p.s > limit || p.bank < -.1 || o.top < p.level + .12) continue
    const random = rng(Math.round(o.x * 1745 + o.z * 3175))
    const shade = 1 - lightAt(o.x, o.z)
    if (random() > .28 + .7 * shade) continue
    const direction = Math.sign(p.side)
    const dx = -p.tz * direction, dz = p.tx * direction
    const yaw = atan2(-dz, -dx)
    const radius = max(o.rx, o.rz)
    for (let j = 0; j < 3 + 7 * radius; j++) {
      const shift = radius * 1.15 * (random() - .5)
      const x = p.x + p.tx * shift, z = p.z + p.tz * shift
      const y = p.level + .08 + (.14 + .67 * random()) * min(.85, o.top - p.level - .08)
      const distance = o.shape.face(x, z, dx, dz, y)
      if (!Number.isFinite(distance)) continue
      const root = new Vector3(x + dx * distance, y, z + dz * distance)
      const at = upperAt(root.x, root.z)
      if (!at || y < max(land(root.x, root.z), at.level) + .064) continue
      const patch = bed(at.s)
      patch.moss(root, yaw, .031 + .076 * random(), [.61, .83, .42])
      if (random() > .46 * shade || at.bank < .02) continue
      for (let k = 0; k < 3; k++) {
        const l = min(y - at.level, .09 + .21 * random())
        patch.leaf(root, 'spike', yaw + .9 * (k - 1), l, .17 * l, .16 + .51 * random(),
          1.56, [.76, 1.08, .69], { steps: 4, twist: random() - .5, wind: .1 })
      }
    }
  }
}

function margin(bed, root, species, angle, random) {
  if (species === 'fallen') {
    const l = .08 + .15 * random()
    bed.leaf(root, species, angle + (random() - .5) * 1.4 + PI * Math.round(random()),
      l, l * .23, .12, .22, [.74, .53 + .15 * random(), .34],
      { ground: true, flex: 0, wind: 0, steps: 3, fold: .35 * random() })
    return
  }
  const creeping = species === 'spike'
  const growth = .21 + .32 * random()
  const bearing = random() * 2 * PI
  // Low fronds creep out in fans, upright shoots unfurl from the centre.
  for (let i = 0; i < (creeping ? 4 : 7); i++) {
    const l = growth * (.7 + .45 * random()) * (creeping ? .52 : 1)
    const tilt = creeping ? .36 : .86 + .09 * i
    bed.leaf(root, species, bearing + i * 2.4, l, l * .166, tilt,
      (creeping ? .36 : .8) + .7 * random(), [.77, 1.13, .74],
      { baseTint: [.27, .16, .31], twist: random() - .5, fold: -.19,
        swerve: .44 * (random() - .5), steps: creeping ? 3 : 5, wind: creeping ? .08 : .19 })
  }
}

function bankSpecies(p, layer, litter, light, roll) {
  if (litter) return 'fallen'
  if (layer === 0) {
    if (light > .64 && roll < .64) return 'sedge'
    return roll > .74 ? 'spike' : 'maidenhair'
  }
  if (layer === 2) return roll < .4 ? 'ginger' : 'sapling'
  if (light > .57 && roll < .69) return 'heliconia'
  if (p.slope > .19 || roll < .21) return 'fern'
  if (roll < .42) return 'arum'
  return roll < .61 ? 'calathea' : 'quequeste'
}

// Independent colonies overlap the wet edge, the herb layer and higher
// shoots. Vary spacing and population by bend. Rejecting a root leaves
// holes in a patch without moving the next stand or its contact points.
export function upperFlora(env, lightAt, distant) {
  const west = !distant
  const obstacles = env.colliders.filter(o => o.upper ||
    (o.bottom == null && (o.kind === 'tree' || o.kind === 'palm' || o.kind === 'banana') &&
      upperAt(o.x, o.z)))
  indexObstacles(obstacles)
  const beds = new Map(), tufts = [], shoots = []
  function bed(s) {
    const tile = floor(s / 18)
    if (!beds.has(tile)) beds.set(tile, foliageBed(env))
    return beds.get(tile)
  }

  for (const side of [-1, 1]) for (const layer of [0, 1, 2]) {
    const edge = layer === 0, brush = layer === 2
    // Room for each crown at the soil line. Higher shoots can shade
    // a shorter plant without putting two clumps in the same pocket.
    const spacing = edge ? .18 : brush ? .42 : .35
    const occupied = new Map()
    const gap = rng((side > 0 ? 81042 : 20391) ^ (layer * 57487))
    for (let s = 2.3 + gap(); s < limit; s += (brush ? 1.5 : .84) + 3.95 * gap() ** 2) {
      const p = stationAt(s)
      if (west !== (p.x < 39)) continue
      const random = rng(Math.round(s * 1000) ^ (side * 59843) ^ (layer * 8413))
      const inner = p.bend * side > .04
      const litter = edge && inner && p.slope < .12 && random() < .44
      const open = smooth(.79, 1.44, p.width)
      const reach = edge ? .18 + .45 * random()
        : brush ? 1.28 + open * .84 + 1.6 * random() : .55 + 1.41 * random() ** 1.4
      const offset = side * (p.width + reach)
      const light = lightAt(p.x - p.tz * offset, p.z + p.tx * offset)
      // Ferns and sedges occupy the wetted margin. Clonal herbs spread
      // into light wells. Let one species dominate each patch.
      const species = bankSpecies(p, layer, litter, light, random())
      const count = litter ? 13 : (brush ? 2 : 3) + floor(5 * random())
      const span = litter ? 1.14 : 1.35 + random() * 2.27
      const angle = atan2(p.tz, p.tx)
      for (let i = 0; i < count; i++) {
        const q = stationAt(s + span * (random() - .5))
        const d = side * (q.width + reach + (random() - .5) * (edge ? .36 : 1.18))
        const x = q.x - q.tz * d, z = q.z + q.tx * d
        const bank = upperAt(x, z)
        if (!bank || bank.s > limit || bank.s < 1.5 || bank.bank < (edge ? .15 : brush ? .92 : .47)) continue
        if ((nearestTrail(x, z)?.distance ?? 6) < 1.5) continue
        const sample = floorSample(env.floorPatches ?? [], x, z)
        const y = sample?.y ?? land(x, z), rise = y - bank.level
        if (rise < (brush ? .32 : .055) || rise > (edge ? .53 : brush ? 2.6 : 1.36)) continue
        if (sample && hypot(sample.slopeX, sample.slopeZ) > (edge ? 1.33 : .9)) continue
        if (nearby(obstacles, x, z).some(o => o.shape ? o.shape.height(x, z) > y :
          hypot(x - o.x, z - o.z) < max(o.rx, o.rz) + .1)) continue
        if (!litter) {
          const key = floor(bank.s)
          let crowded = false
          for (let j = key - 1; j <= key + 1; j++)
            if (occupied.get(j)?.some(r => hypot(x - r.x, z - r.z) < spacing)) crowded = true
          if (crowded) continue
          if (!occupied.has(key)) occupied.set(key, [])
          occupied.get(key).push({ x, z })
        }
        if (brush) {
          const h = (.36 + 1.94 * random() ** 1.4) * (.78 + .24 * light)
          shoots.push([x, z, h, species === 'ginger' ? 0 : 2, y])
          if (h > 1) distant?.shrub(x, y, z, min(1.28, h), h, angle)
          env.habitatSite?.(species, x, y, z, h)
        } else if (edge) {
          if (species === 'sedge') tufts.push([x, z, .16 + random() * .38, .009, 11])
          else margin(bed(bank.s), new Vector3(x, y + (litter ? .008 : -.014), z), species, angle, random)
          env.habitatSite?.(species, x, y, z)
        } else {
          const [id, material] = understoryPlant(env, species, floor(4 * random()))
          const size = plantSize(species, x, z, (.87 + .58 * light) * (.69 + .99 * random()))
          const [width, height] = shrubSize(env.meshes[id], size)
          const yaw = -angle + (random() - .5) * 1.4 + PI * (i % 2)
          const tone = .69 + .34 * random()
          const tint = [tone * .82, tone, tone * .73]
          env.batch(id, material, x, y - .034, z, ...size, yaw, tint, true, true)
          if (height > 1) distant?.shrub(x, y - .034, z, width, height, yaw, tint)
          env.habitatSite?.(species, x, y, z, height)
        }
      }
    }
  }
  rockGardens(obstacles, west, bed, lightAt)
  for (const patch of beds.values()) patch.finish('Upper creek banks', 14, false)
  sedges(env, tufts)
  thicket(env, [], shoots, [], { name: 'Upper creek brush', reflect: true })
  if (!west) springThicket(env, lightAt, obstacles)
}
