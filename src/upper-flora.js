import { Vector3 } from 'three'
import { foliageBed } from './botany.js'
import { land, rng } from './coast.js'
import { shrubSize } from './forest-habitat.js'
import { plantSize } from './fronds.js'
import { nearestTrail } from './mountain.js'
import { springThicket } from './spring-thicket.js'
import { floorSample } from './trail-floor.js'
import { understoryPlant } from './trail-plants.js'
import { course, stationAt, upperAt } from './upper-course.js'

const { abs, atan2, floor, hypot, max, PI } = Math

// The two forest passes share one survey. Seed each colony separately so
// a boulder can suppress its nearest shoots without moving the next patch.
export function upperFlora(env, lightAt, distant) {
  const west = !distant
  const obstacles = env.colliders.filter(o => o.upper ||
    (o.bottom == null && (o.kind === 'tree' || o.kind === 'palm' || o.kind === 'banana') &&
      upperAt(o.x, o.z)))
  const beds = new Map()
  for (const side of [-1, 1]) {
    const gap = rng(side > 0 ? 81042 : 20391)
    for (let s = 2.3 + gap(); s < course.at(-1).s; s += 1.25 + 6.8 * gap() ** 2) {
      const p = stationAt(s)
      if (west !== (p.x < 39)) continue
      const random = rng(Math.round(s * 1000) ^ (side * 59843))
      const inner = p.bend * side > 0.04
      // A short line of litter catches on the low inside bank. The
      // steeper, scoured bends expose soil between maidenhair fans.
      const litter = inner && p.slope < 0.12 && random() < 0.56
      const reach = litter ? 0.32 : 0.25 + 1.64 * random() ** 1.4
      const offset = side * (p.width + reach)
      const light = lightAt(p.x - p.tz * offset, p.z + p.tx * offset)
      // Taller, clonal Heliconia along bright margins. Xanthosoma
      // occupies damp benches under the interlocking Pachira crowns.
      const species = litter ? 'fallen' : reach < 0.56 ? 'maidenhair'
        : light > 0.59 && random() < 0.81 ? 'heliconia'
        : p.slope < 0.19 && random() < 0.76 ? 'quequeste' : 'maidenhair'
      const count = litter ? 14 : 3 + floor(5 * random())
      const angle = atan2(p.tz, p.tx)
      const tile = floor(s / 18)
      for (let i = 0; i < count; i++) {
        const q = stationAt(s + (random() - 0.5) * (litter ? 1.15 : 2.65))
        const d = side * (q.width + reach + (random() - 0.5) * (litter ? 0.23 : 0.86))
        const x = q.x - q.tz * d, z = q.z + q.tx * d
        const bank = upperAt(x, z)
        if (!bank || bank.bank < 0.17 || (nearestTrail(x, z)?.distance ?? 6) < 1.5) continue
        const sample = floorSample(env.floorPatches ?? [], x, z)
        const y = sample?.y ?? land(x, z)
        if (y < bank.level + 0.055 || y > bank.level + 1.12) continue
        if (obstacles.some(o => hypot(x - o.x, z - o.z) < max(o.rx, o.rz) + 0.1 &&
          (!o.shape || o.shape.height(x, z) > y))) continue
        if (litter || species === 'maidenhair') {
          if (!beds.has(tile)) beds.set(tile, foliageBed(env))
          const { leaf } = beds.get(tile)
          const root = new Vector3(x, y + (litter ? 0.008 : -0.014), z)
          if (litter) {
            const l = 0.08 + 0.15 * random()
            const a = angle + (random() - 0.5) * 1.4 + PI * (i % 2)
            leaf(root, species, a, l, l * 0.23, 0.12, 0.22, [0.74, 0.53, 0.34],
              { ground: true, flex: 0, wind: 0, steps: 3, fold: 0.35 * random() })
          } else {
            const a = random() * 2 * PI
            for (let j = 0; j < 7; j++) {
              const l = 0.29 + random() * 0.24
              leaf(root, species, a + j * 2.4, l, l * 0.166, 0.87 + 0.09 * j, 0.8 + 0.7 * random(),
                [0.77, 1.13, 0.74], { baseTint: [0.27, 0.16, 0.31], twist: random() - 0.5, fold: -0.19 })
            }
          }
          continue
        }
        if (bank.bank < 0.47 || sample && hypot(sample.slopeX, sample.slopeZ) > 0.85) continue
        const [id, material] = understoryPlant(env, species, floor(4 * random()))
        const size = plantSize(species, x, z, (0.64 + 0.56 * light) * (0.69 + 0.86 * random()))
        const [width, height] = shrubSize(env.meshes[id], size)
        const base = y - 0.034
        const yaw = -angle + (random() - 0.5) * 1.4 + PI * (i % 2)
        const tone = 0.69 + 0.34 * random()
        const tint = [tone * 0.82, tone, tone * 0.73]
        env.batch(id, material, x, base, z, ...size, yaw, tint, true, true)
        distant?.shrub(x, base, z, width, height, yaw, tint)
      }
    }
  }
  for (const bed of beds.values()) bed.finish('Upper creek banks', 14, false)
  if (!west) springThicket(env, lightAt, obstacles)
}
