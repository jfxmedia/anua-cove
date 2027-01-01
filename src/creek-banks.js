import { Vector3 } from 'three'
import { foliageBed } from './botany.js'
import { creekAt, creekPath, falls, landing, plungeCut, pool } from './jungle-creek.js'
import { section, head } from './spring-layout.js'
import { moistureAt } from './forest-climate.js'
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

  // One high buttress on the near bank. Across the water a broken
  // tongue of lower stone extends out onto the flooded gravel.
  // Stations relative to the brink and the still surface, in metres.
  for (const [id, dx, dz, size, angle, stretch, base, shade] of [
    ['tor', -.68, -2.03, 2.66, -.28, 1.71, -.38, .69],
    ['granite', -1.32, -1.52, 1.71, 1.34, 1.92, -.36, .68],
    ['shard', -.13, -1.38, 1.76, 1.33, 1.29, 1.43, .73],
    ['reef', -1.68, -2.4, 1.54, .28, 1.34, -.23, .61],
    ['granite', -1.98, -1.19, 1.02, 1.64, 1.16, -.38, .8],
    ['granite', -.16, 1.61, 2.17, 1.87, 1.15, 1.05, .67],
    ['reef', -.75, 2.06, 2.24, .56, 1.58, -.4, .65],
    ['tor', -1.38, 1.46, 1.43, -.63, 1.18, -.36, .71],
    ['shard', -1.89, 1.96, 1.53, 1.17, .91, -.28, .8],
    ['reef', -2.21, 1.21, .93, -1.26, 1.26, -.37, .74],
    ['shard', -2.73, 1.43, .83, -.84, .95, -.31, .76],
    // Buried blocks frame the feeder without plugging its upstream bend.
    ['granite', .92, -1.13, 1.94, 1.17, 1.42, 1.54, .7],
    ['tor', 1.98, 1.51, 1.82, .76, 1.16, 1.16, .73],
    ['reef', 2.22, -1.43, 1.95, 1.03, 1.19, 1.78, .63],
    ['shard', 1.77, -1.29, 1.57, -.48, 1.47, 1.81, .67],
  ]) stone(id, falls.x + dx, falls.z + dz, size, angle, stretch, falls.y + base, shade)

  // Low, broken shoulders follow the bend just upstream of the notch.
  // The larger faces emerge beside the current. Gravel settles under
  // the clear margins. Bury each scan in the rendered bed by a fraction
  // of its width, keeping the player route and the launch edge open.
  for (const [id, dx, dz, size, yaw, stretch, burial, tone] of [
    ['shard', .154, -.55, .28, 1.41, 1.39, .19, .56],
    ['tor', .36, -.68, .48, -.37, .96, .29, .62],
    ['granite', .594, -.442, .36, .86, 1.16, .20, .53],
    ['reef', .813, -.582, .44, 1.83, .94, .16, .71],
    ['shard', .978, -.386, .245, -.93, 1.15, .15, .56],
    ['shard', .329, -.396, .166, -.38, 1.08, .19, .69],
    ['pebble', .106, -.433, .133, 1.13, 1.82, .14, .7],
    ['pebble', .219, -.402, .083, -.56, 1.49, .12, .58],
    ['pebble', .452, -.365, .116, .74, 1.69, .18, .64],
    ['pebble', .671, -.284, .107, 1.27, 1.97, .13, .76],
    ['pebble', .808, -.338, .16, -.31, 1.58, .12, .57],
    ['pebble', .91, -.295, .097, 2.18, 1.6, .09, .62],
    ['reef', .245, .68, .43, -1.28, 1.16, .17, .52],
    ['granite', .18, .483, .261, -1.06, 1.22, .17, .66],
    ['tor', .562, .648, .341, .56, .92, .28, .58],
    ['shard', .845, .766, .514, 1.38, 1.23, .22, .67],
    ['reef', .964, .559, .262, -.24, 1.06, .2, .51],
    ['shard', .421, .483, .203, .78, 1.31, .18, .58],
    ['pebble', .045, .52, .072, -.39, 1.57, .1, .67],
    ['pebble', .155, .36, .101, 1.51, 1.48, .11, .73],
    ['pebble', .28, .402, .158, 2.52, 1.66, .13, .56],
    ['pebble', .612, .474, .162, .93, 1.91, .12, .68],
    ['pebble', .728, .519, .11, 1.28, 1.38, .14, .62],
    ['pebble', .803, .474, .082, -1.08, 1.61, .11, .78],
    ['pebble', .997, .394, .158, .61, 1.39, .12, .68],
  ]) {
    const x = falls.x + dx, z = falls.z + dz
    stone(id, x, z, size, yaw, stretch, ground(env, x, z) - size * burial, tone)
  }

  // Tumbled fragments collect at the feet of the largest blocks. Keep
  // this random sequence independent of the older waterline survey.
  const debris = rng(172954)
  for (const [dx, dz, reach, count] of [
    [-2.36, 1.52, .91, 32], [-1.52, 2.54, .68, 14],
    [-1.87, -1.29, .63, 23], [-2.12, -2.34, .84, 12],
  ]) {
    for (let i = 0; i < count; i++) {
      const d = Math.sqrt(debris()), angle = debris() * Math.PI * 2
      const x = falls.x + dx + reach * d * cos(angle)
      const z = falls.z + dz + reach * .67 * d * sin(angle)
      const y = ground(env, x, z)
      const size = .047 + (.52 - .23 * d) * debris() ** 2
      if (Math.abs(z - falls.z) < .68 + size * .5 || y > falls.y + .22) continue
      if (colliders.some(o => o.creek && o.shape.height(x, z) > y + .06)) continue
      const id = size < .16 ? 'pebble' : debris() < .68 ? 'shard' : 'reef'
      stone(id, x, z, size, angle + debris() * 2, .87 + debris() * .81,
        y - size * (.04 + .15 * debris()), .56 + .43 * debris())
    }
  }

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
  plungeGravel(env)
  gravelBars(env)
}

// Low, overlapping pockets of rounded gravel collect behind the two
// jet tracks. The same cut that grades the sand limits the fan. Keep
// centre spacing proportional to size and leave sand between pockets.
function gravelBars(env) {
  const random = rng(481302)
  const pebble = env.material('pebble', ['STRANDED', 'DOUBLE'])
  const walls = env.colliders.filter(o => o.creek)
  const cells = new Map()
  const key = (u, v) => u + 128 * v
  for (let bar = 0; bar < 54; bar++) {
    const x0 = landing - .16 - 2.28 * random() ** 1.42
    const z0 = falls.z + (random() - .5) * 2.15
    const span = .13 + random() * .28
    const tilt = .64 * random() - .32
    for (let j = 0; j < 47; j++) {
      const r = Math.sqrt(random()), a = 6.283 * random()
      const dx = r * span * cos(a)
      const x = x0 + dx, z = z0 + tilt * dx + r * .56 * span * sin(a)
      const grade = Math.min(1, plungeCut(x, z) / .20)
      if (random() > grade) continue
      const bed = land(x, z)
      if (walls.some(o => o.shape.height(x, z) > bed)) continue
      const size = (.017 + .029 * random()) * (.66 + .34 * grade)
      const u = Math.floor(x * 18), v = Math.floor(z * 18)
      let crowded = false
      for (let i = u - 1; i <= u + 1; i++) for (let k = v - 1; k <= v + 1; k++) {
        const local = cells.get(key(i, k))
        if (local?.some(p => (x - p.x) ** 2 + (z - p.z) ** 2 < (.43 * (size + p.size)) ** 2))
          crowded = true
      }
      if (crowded) continue
      const index = key(u, v)
      if (!cells.has(index)) cells.set(index, [])
      cells.get(index).push({ x, z, size })
      const tone = .53 + .84 * random(), warm = .14 * random() - .055
      const y = ground(env, x, z) - size * (.066 + .065 * r)
      env.batch('pebble-lo', pebble, x, y, z,
        size * (.70 + .34 * random()), size * (1.55 - .39 * r), size, 6.283 * random(),
        [tone + warm, tone, tone - warm], false, false, 0)
    }
  }
}

// Survey both shoulders from the open chute. Coarse chips lodge against
// submerged blocks and smaller, rounder gravel fans onto the scoured bed.
// Use a separate seed so gaps in the shelf cannot move the bank survey.
function plungeGravel(env) {
  const random = rng(94817)
  const walls = env.colliders.filter(o => o.creek)
  const placed = []
  const cobble = env.material('shard', ['STONE', 'DOUBLE'])
  const pebble = env.material('pebble', ['STRANDED', 'DOUBLE'])
  for (const side of [-1, 1]) {
    for (let station = landing + .12; station > pool.x - .35; station -= .18 + .26 * random()) {
      let edge = Infinity
      for (const { shape } of walls)
        edge = Math.min(edge, shape.face(station, falls.z, 0, side, falls.y - .21))
      // Gaps in the wall expose the lip of the cut. Follow its contour
      // into the shallows, leaving unscoured stretches bare.
      if (edge > 1.5) {
        edge = 1.5
        while (edge > 0 && plungeCut(station, falls.z + side * edge) < .045) edge -= .06
        if (edge < .3) continue
      }
      const reach = .32 + random() * .47
      const count = 9 + Math.floor(random() * 11)
      for (let i = 0; i < count; i++) {
        const run = i / count
        const size = .037 + (.12 + random() * .19) * (1 - run) ** 2
        const x = station + (.32 + run * .7) * (random() - .5) - run * .19
        const z = falls.z + side * (edge - size * .32 - run * reach)
        if (Math.abs(z - falls.z) < .18 + size ||
          hypot(x - landing, z - falls.z) < .6 + .52 * size) continue
        if (placed.some(p => (x - p.x) ** 2 + (z - p.z) ** 2 < (.36 * (size + p.size)) ** 2)) continue
        const y = land(x, z)
        if (y > falls.y - .08 - .35 * size || walls.some(o => o.shape.height(x, z) > y)) continue
        const chip = size > .18
        const stretch = chip ? .68 + random() * .37 : 1.16 + random() * .92
        const burial = .11 + random() * .065
        // Roll the narrow axis into the local grade. The flat underside
        // should touch the sloping bed even on the steep inner shoulder.
        const dx = land(x + .04, z) - land(x - .04, z)
        const dz = land(x, z + .04) - land(x, z - .04)
        const slope = hypot(dx, dz) / .08
        const yaw = Math.atan2(-dz, dx) + (random() - .5) * (slope > .25 ? .67 : Math.PI)
        const tone = .65 + random() * .58
        env.batch(chip ? 'shard-lo' : 'pebble-lo', chip ? cobble : pebble,
          x, ground(env, x, z) - size * burial, z,
          size * (.74 + .73 * random()), size * stretch, size, yaw,
          [tone, tone * 1.03, tone * .95], chip, chip, Math.atan(slope))
        placed.push({ x, z, size })
      }
    }
  }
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
  fallGardens(env)
  bankPockets(env)
}

// Low, broken lines of trapped litter, with young Adiantum fans on
// sheltered shoulders. Keep the exposed mouth and the walk-in bank open.
function bankPockets(env) {
  const { leaf, finish } = foliageBed(env)
  function drift(x, z, nx, nz, sheltered) {
    const random = rng(28173 + Math.round(z * 100) + Math.round(x * 100) * 1901)
    const obstacles = env.colliders.filter(o =>
      (o.shape || o.bottom == null) && Math.abs(o.x - x) < 1 + Math.max(o.rx, o.rz) &&
      Math.abs(o.z - z) < 1 + Math.max(o.rx, o.rz))
    for (let i = 0; i < 10; i++) {
      const fern = sheltered && i < 2
      const across = (fern ? .32 : .19) + .28 * random()
      const along = (random() - .5) * 1.18
      const X = x + nx * across - nz * along, Z = z + nz * across + nx * along
      const site = creekAt(X, Z)
      const level = site?.level ?? head(Z)
      const y = ground(env, X, Z)
      if (y < level + .04 || y > level + .41 || moistureAt(X, Z, y) < .69) continue
      if ((nearestTrail(X, Z)?.distance ?? 6) < 1.25) continue
      if (obstacles.some(o => o.shape ? o.shape.height(X, Z) > y :
        hypot(X - o.x, Z - o.z) < o.rx + .06)) continue
      const root = new Vector3(X, y + (fern ? -.013 : .008), Z)
      const a = random() * 6.28
      if (!fern) {
        const l = .078 + .139 * random()
        // Most leaves settle lengthwise along the high-water mark.
        const angle = Math.atan2(nx, -nz) + (i % 2 ? Math.PI : 0) + .29 * (a - Math.PI)
        leaf(root, 'fallen', angle, l, .23 * l, .11, .19, [.68, .54, .39],
          { steps: 3, fold: .1 + random() * .27, ground: true, flex: 0, wind: 0 })
        continue
      }
      for (let j = 0; j < 5; j++) {
        const l = .18 + .18 * random()
        leaf(root, 'maidenhair', a + j * 2.4, l, .166 * l, .95 + .12 * j, .74 + random() * .65,
          [.76, 1.14, .73], { baseTint: [.26, .17, .35], steps: 4, fold: -.17,
            twist: random() - .5, swerve: .35 * random() - .17, wind: .1 })
      }
    }
  }
  // Follow the surveyed left/right radii downstream, then the pool rim.
  for (const [z, side] of [[6.2, 1], [8.4, -1], [10.8, 1], [12.6, 1], [14.7, -1], [16, 1]]) {
    drift(section(z) + side * section(z, side < 0 ? 2 : 3), z, side, 0, z >= 10)
  }
  for (const a of [1.42, 2.14, 4.85]) {
    drift(pool.x + pool.rx * cos(a), pool.z + pool.rz * sin(a), cos(a), sin(a), true)
  }
  finish('Creek bank pockets', 11, false)
}

// A vertical ray finds shelves that collect litter. A horizontal ray
// picks out the exposed wet cracks below them, even under an overhang.
function fallGardens(env) {
  const random = rng(546824)
  const rocks = env.colliders.filter(o =>
    o.creek && o.x > falls.x - 3.2 && Math.abs(o.z - falls.z) < 3)
  const { moss, leaf, finish } = foliageBed(env)
  const jitter = r => r * (random() + random() - 1)
  const start = falls.x - 3.45
  for (const [dx, dz, span, count] of [
    [-1.2, -1.9, .93, 13], [-1.98, -1.34, .36, 4], [.58, -1.19, .72, 7],
    [-1.36, 1.5, .64, 5], [-.74, 2.13, .62, 4], [1.63, -.24, .58, 4],
  ]) {
    for (let i = 0; i < count; i++) {
      const x = falls.x + dx + jitter(span), z = falls.z + dz + jitter(span)
      if (x < falls.x + .8 && Math.abs(z - falls.z) < .91) continue
      let y = -Infinity
      for (const o of rocks) y = Math.max(y, o.shape.height(x, z))
      if (y < Math.max(ground(env, x, z), falls.y) + .09) continue
      const kind = random()
      const id = kind < .74 ? 'fern' : kind < .88 ? 'arum' : 'quequeste'
      const scale = (.44 + .69 * random()) * Math.min(1, .39 + .38 * (y - falls.y))
      const tone = .66 + .32 * random()
      env.batch(...understoryPlant(env, id), x, y - .038, z,
        scale, scale * (.74 + .44 * random()), scale, random() * 6.28,
        [tone * .79, tone, tone * .68], true, true)
    }
  }
  // Larger trailing maidenhairs on the shady buttress, fine mats in
  // the spray, then a long bare gap over the fallen blocks opposite.
  for (const [dz, height, extent, count] of [
    [-1.91, 1.33, .49, 19], [-1.13, 1.74, .32, 15],
    [-1.32, .43, .31, 14], [.97, .41, .22, 8], [1.78, 1.28, .4, 7],
  ]) {
    for (let i = 0; i < count; i++) {
      const z = falls.z + dz + jitter(extent), y = falls.y + height + jitter(.53)
      if (y < falls.y + .08 || Math.abs(z - falls.z) < .78) continue
      let x = Infinity
      for (const o of rocks) x = Math.min(x, start + o.shape.face(start, z, 1, 0, y))
      if (x > falls.x || y < ground(env, x, z) + .03) continue
      const root = new Vector3(x + .006, y, z)
      const size = Math.min(.27 + .29 * random(), 1.32 * (y - falls.y), Math.abs(z - falls.z) - .48)
      moss(root, Math.PI, size * .13, [.57, .74, .36])
      for (let j = 0; j < 5; j++) {
        const length = size * (.27 + .69 * random())
        leaf(root, j < 2 ? 'maidenhair' : 'spike', Math.PI + jitter(1.45), length,
          length * .19, .26 + jitter(.72), .97 + .86 * random(), [.68, 1.06, .66],
          { steps: 5, cols: 4, pinnae: true, twist: jitter(.7), swerve: jitter(.44), wind: .08 })
      }
    }
  }
  finish('Ferns in spring fractures', 14, true)
}
