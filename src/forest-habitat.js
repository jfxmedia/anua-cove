// Keep the extra strata independent of the original survey's random draws.
// Site selection depends on the resting forest, never the current camera.
import { land, rng, smooth } from './coast.js'
import { moistureAt } from './forest-climate.js'
import { nearestTrail } from './mountain.js'
import { creekAt } from './jungle-creek.js'
import { sunlight } from './clearings.js'
import { floorSample } from './trail-floor.js'
import { plantSize } from './fronds.js'
import { understoryPlant, monstera, standVigor } from './trail-plants.js'
import { epiphytes } from './epiphytes.js'
import { thicket } from './thicket.js'
import { dunes, outerBeds } from './dunes.js'

const { max, min, sin, cos, floor } = Math
const cell = (x, z) => floor(x / 12) + 256 * floor(z / 12)

// Only consider neighbours whose crowns can reach the sample. The same
// radius and radial falloff drive the eastern diffuse light estimate.
export function canopySurvey(hosts) {
  const cells = new Map()
  for (const host of hosts) {
    const key = cell(host.x, host.z)
    if (!cells.has(key)) cells.set(key, [])
    cells.get(key).push(host)
  }
  return (x, z) => {
    const center = cell(x, z)
    let light = 1
    for (let j = -256; j <= 256; j += 256) for (let i = -1; i <= 1; i++) {
      const trees = cells.get(center + i + j)
      if (!trees) continue
      for (const tree of trees) {
        const radius = 0.42 * max(tree.sx ?? tree.h, tree.sz ?? tree.h)
        const d2 = (x - tree.x) ** 2 + (z - tree.z) ** 2
        if (d2 < radius * radius) light *= 1 - 0.86 * smooth(0, 1, 1 - d2 / (radius * radius))
      }
    }
    return light
  }
}

// Key each clump to a standing tree so rejected roots cannot reseed
// the rest of the island.
function standSeed(x, z) {
  return rng(Math.imul(Math.round(x * 100), 73856093) ^ Math.imul(Math.round(z * 100), 19349663) ^ 3917)
}

// A leaf group can be much wider than its stem. Size the distant cluster
// from the actual scan in metres, including its nonuniform growth scales.
export function shrubSize(model, scale) {
  if (!model.boundingBox) model.computeBoundingBox()
  const { min, max } = model.boundingBox
  return [((max.x - min.x) * scale[0] + (max.z - min.z) * scale[2]) / 2, max.y * scale[1]]
}

export function forestHabitat(env, wild, trail, distant, lightAt = canopySurvey([...wild, ...trail])) {
  const gardens = [], climbers = [], vines = [], shoots = []
  const herbs = {}
  const occupied = new Set()
  const patch = (x, z) => Math.round(x) + 2048 * Math.round(z)
  for (const o of env.colliders) occupied.add(patch(o.x, o.z))

  for (const host of wild) {
    const { x, z, h } = host
    const random = standSeed(x, z)
    const wet = moistureAt(x, z)
    if (h > 9 && wet > 0.45) {
      const draw = random()
      if (draw < 0.07 * wet) gardens.push(host)
      else if (draw < 0.12 * wet && h >= 11) vines.push(host)
      else if (draw < 0.18 * wet) climbers.push(host)
    }

    const angle = random() * 2 * Math.PI
    const radius = 1.6 + 3.3 * random()
    const u = x + radius * cos(angle), v = z + radius * sin(angle)
    const light = max(sunlight(u, v), lightAt(u, v))
    // Light wells support a denser lower storey. Even on damp ground,
    // leave open litter beneath interlocking crowns.
    if (random() > 0.12 + 0.37 * light + 0.15 * wet) continue
    const count = 2 + floor(3 * random())
    for (let i = 0; i < count; i++) {
      const a = angle + 2.4 * i
      const distance = i ? 0.55 + 1.34 * random() : 0
      const X = u + distance * cos(a), Z = v + distance * sin(a)
      if ((X < 48 && Z < 62) || nearestTrail(X, Z) || sunlight(X, Z) > 0.68 ||
          creekAt(X, Z) || occupied.has(patch(X, Z))) continue
      const soil = floorSample(env.floorPatches, X, Z)
      if (!soil || soil.y < 1.6) continue
      const grade = Math.hypot(soil.slopeX, soil.slopeZ)
      const vigor = standVigor(X, Z, soil.y, grade)
      if (grade > 1.36 || vigor < 0.2 || land(X, Z) < 1.6) continue
      occupied.add(patch(X, Z))
      const scale = 0.29 + 0.71 * vigor
      if (i) {
        const h = scale * (i === 1 ? 0.7 + 1.52 * random() : 0.21 + 0.83 * random())
        const kind = wet > 0.52 && h > 0.95 && grade < 0.5 && random() < 0.18 ? 3 : wet > 0.6 ? 0 : 2
        shoots.push([X, Z, h, kind, soil.y])
        if (h > 1) distant.shrub(X, soil.y, Z, kind === 3 ? h * 1.4 : min(1.35, h), h, a)
        env.habitatSite?.(kind === 3 ? 'palm' : h < 0.44 ? 'seedling' : 'sapling', X, soil.y, Z, h)
        continue
      }
      const damp = moistureAt(X, Z)
      const species = damp > 0.48 && light > 0.54 ? 'heliconia'
        : damp > 0.62 && grade < 0.55 ? 'quequeste'
        : damp > 0.48 && random() < 0.34 ? 'arum' : 'fern'
      const size = plantSize(species, X, Z, scale * (0.69 + 0.94 * random()))
      const [id, material] = understoryPlant(env, species, floor(random() * 4))
      const [width, height] = shrubSize(env.meshes[id], size)
      const y = soil.y - 0.04
      const tint = 0.71 + 0.33 * random()
      const color = [tint * 0.79, tint, tint * 0.7]
      env.batch(id, material, X, y, Z, ...size, a, color, true, false)
      if (height > 1) distant.shrub(X, y, Z, width, height, a, color)
      herbs[species] = (herbs[species] ?? 0) + 1
      env.habitatSite?.(species, X, y, Z, height)
    }
  }
  // Preserve per-blade contact on the scattered clumps. Ground detail is
  // still generated by the two moving grids, without registering hinges.
  env.flush(26)
  const lines = monstera(env, vines, true)
  return {
    herbs,
    monstera: lines.length,
    ...thicket(env, climbers, shoots, lines),
    ...epiphytes(env, gardens, [], true),
    shore: dunes(env, distant, outerBeds),
  }
}
