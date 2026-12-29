import { creekAt, creekPath, falls, pool } from './jungle-creek.js'
import { nearestTrail } from './mountain.js'
import { land, rng } from './coast.js'
import { understoryPlant } from './trail-plants.js'
import { floorSample } from './trail-floor.js'
import { rockShape } from './rock-shape.js'
import { fallsGeology } from './falls-geology.js'

const { cos, sin, hypot } = Math

function ground(env, x, z) {
  return floorSample(env.floorPatches ?? [], x, z)?.y ?? land(x, z)
}

// Scatter in separate drifts, leaving long bare stretches of visible bed.
// The station stride is measured along the curved line, not along either axis.
function banks(random, gap, visit) {
  let next = 0
  for (let i = 1; i < creekPath.length; i++) {
    const p = creekPath[i], q = creekPath[i - 1]
    const dx = p.x - q.x, dz = p.z - q.z, step = hypot(dx, dz)
    if (p.s < next || !step || p.z < 17.6 || hypot(pool.x - p.x, pool.z - p.z) < pool.rx) continue
    next = p.s + gap * (1 + 1.4 * random())
    const side = random() < 0.5 ? -1 : 1
    const nx = -side * dz / step, nz = side * dx / step
    visit(p.x + nx * p.width, p.z + nz * p.width, nx, nz, false)
  }
  for (let a = 0.32; a < 6; a += 0.23 + random() * 0.4) {
    const nx = cos(a), nz = sin(a)
    visit(pool.x + pool.rx * nx, pool.z + pool.rz * nz, nx, nz, true)
  }
}

export function creekStones(env) {
  fallsGeology(env)
  const { batch, meshes, material, colliders } = env
  const random = rng(413079)
  function stone(id, x, z, size, angle, stretch, base, tone) {
    const pebble = id === 'pebble'
    const mesh = size < 1.4 ? id + '-lo' : id
    const flags = pebble ? ['STRANDED', 'DOUBLE'] : ['STONE', 'DOUBLE']
    batch(mesh, material(id, flags), x, base, z, size, size * stretch, size, angle,
      [tone, tone * 1.03, tone * 0.95], size > 0.14, !pebble)
    if (pebble || size < 0.58) return
    const shape = rockShape(meshes[mesh], x, base, z, size, angle, stretch)
    const { min, max } = meshes[mesh].boundingBox
    colliders.push({
      x, z, a: angle, rx: size * (max.x - min.x) * 0.483, rz: size * (max.z - min.z) * 0.483,
      top: shape.bounds.max.y, shape, kind: 'rock', creek: true,
    })
  }

  // Embed the ledges below the plunge, with one offset break at the lip.
  // A wide slab resting on two shoulders shades the upstream fissure.
  // Offsets in metres from the lip and the still pool surface.
  for (const [id, dx, dz, size, angle, stretch, base, shade] of [
    ['tor', 0.14, -1.82, 2.08, -0.36, 1.59, -0.29, 0.69],
    ['reef', -0.46, -2.26, 2.36, 0.51, 1.12, -0.59, 0.64],
    ['granite', -0.16, 1.93, 2.34, 1.26, 1.96, -0.32, 0.71],
    ['shard', -1.03, 2.25, 1.83, -0.67, 1.24, -0.41, 0.81],
    ['reef', -1.47, -1.17, 0.88, 0.91, 1.31, -0.36, 0.68],
    ['tor', -1.6, 1.07, 0.72, -0.77, 1.14, -0.34, 0.72],
    ['shard', 0.37, 1.12, 1.18, -1.52, 1.14, 1.4, 0.65],
    ['granite', 1.33, -1.16, 1.79, -1.17, 1.29, 1.19, 0.71],
    ['tor', 1.98, 1.24, 1.82, 0.76, 1.16, 1.16, 0.73],
    ['reef', 2.11, -0.2, 2.42, 0.18, 0.64, 2.03, 0.59],
    ['shard', 2.48, -1.41, 1.73, -0.42, 1.62, 1.61, 0.77],
  ]) stone(id, falls.x + dx, falls.z + dz, size, angle, stretch, falls.y + base, shade)

  banks(random, 1.95, (x, z, nx, nz, basin) => {
    const count = 4 + Math.floor(random() * 9)
    for (let j = 0; j < count; j++) {
      const across = random() * 0.85 - 0.62, along = (random() - 0.5) * 1.95
      const X = x + across * nx + along * nz, Z = z + across * nz - along * nx
      const site = creekAt(X, Z)
      if ((nearestTrail(X, Z)?.distance ?? 6) < 1.2) continue
      if (Z < 17.3 || !site || site.bank < -0.94 || site.bank > 0.6 || (X > falls.x - 1.35 && basin)) continue
      // Keep the shallow entrance on the lower side of the pool open.
      if (X < pool.x - pool.rx + 1.4 && Math.abs(Z - pool.z) < 1.3) continue
      const rock = !j && site.bank > -0.21
      const size = rock ? (basin ? 1.1 : 0.5) * (0.65 + random()) : 0.05 + random() ** 3 * 0.25
      const id = rock ? (random() < 0.6 ? 'reef' : 'shard') : 'pebble'
      stone(id, X, Z, size, random() * 6.28, rock ? 1.05 : 1.39,
        ground(env, X, Z) - size * (rock ? 0.23 : 0.11), 0.61 + random() * 0.53)
    }
  })
}

export function creekPlants(env) {
  const random = rng(88574)
  function clump(x, z, scale, id) {
    const site = creekAt(x, z)
    if ((nearestTrail(x, z)?.distance ?? 6) < 1.25) return
    if (z < 17.3 || !site || site.bank < 0.14 || site.bank > 2.3) return
    const y = ground(env, x, z)
    if (y < site.level + 0.045 || env.colliders.some(o => o.shape?.height(x, z) > y)) return
    const tone = 0.72 + 0.4 * random()
    env.batch(...understoryPlant(env, id), x, y - 0.053, z,
      scale, scale * (0.81 + 0.28 * random()), scale, random() * 6.28,
      [tone * 0.85, tone, tone * 0.72], true, true)
  }
  banks(random, 1.75, (x, z, nx, nz, basin) => {
    for (let i = 0; i < (basin ? 10 : 4); i++) {
      const reach = 0.14 + 1.67 * random(), spread = 2.4 * (random() - 0.5)
      const id = reach < 0.56 ? 'fern' : i % 4 === 0 ? 'heliconia' : i % 2 ? 'quequeste' : 'arum'
      clump(x + nx * reach - nz * spread, z + nz * reach + nx * spread,
        (0.52 + 0.63 * reach) * (0.74 + 0.55 * random()), id)
    }
  })
}
