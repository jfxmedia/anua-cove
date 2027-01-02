import { valleyTrees } from './valley-forest.js'
import { bankSite } from './creek-site.js'
import { upperFlora } from './upper-flora.js'
// Rebuild the seeded v0.116 mountain forest. Maintain independent streams for layout, growth and detail.
import { Vector3 } from 'three'
import { crestScale } from './ridge-trees.js'
import { smooth, rng, originalForestSurvey, forestSurvey, land } from './coast.js'
import { cliffX, exposure } from './headland.js'
import { distantForest } from './distant-forest.js'
import { canopySurvey, forestHabitat, shrubSize } from './forest-habitat.js'
import { floorSample } from './trail-floor.js'
import { palms } from './vegetation.js'
import { foliageBed } from './botany.js'
import { trunk } from './collisions.js'
import { epiphytes } from './epiphytes.js'
import { thicket } from './thicket.js'
import { sedges, floorDetails } from './understory.js'
import { connectedParts, plantSize } from './fronds.js'
import { onTree } from './lianas.js'
import { route, nearestTrail, originalNearestTrail } from './mountain.js'
import { understoryPlant, understorySpecies, monstera, standVigor } from './trail-plants.js'
import { figOrchard } from './figs.js'
import { ramones } from './ramon.js'
import { dunes } from './dunes.js'
import { clearings, sunlight, originalSunlight } from './clearings.js'

// Keep each candidate and its draws in survey order, including gaps and
// former shorelines. Only the current terrain can support a live tree.
export function* matureStands(random, growth, locations) {
  for (let z = -220; z < 372; z += 6)
    for (let x = -36; x < 1086; x += 6) {
      const seedX = x + random() * 5.8, seedZ = z + random() * 5.8
      if (seedX < 39 && seedZ < 58) continue
      const y = originalForestSurvey(seedX, seedZ)
      if (y < 1.3 || random() < originalSunlight(seedX, seedZ)) continue
      const size = (10 + random() * 9 + 2 * Math.sin(seedZ * 0.14 + seedX * 0.023)) *
        (0.48 + 0.52 * smooth(1, 8, y))
      if (originalNearestTrail(seedX, seedZ)?.distance < 1.05 + 0.06 * size) continue
      locations.push([seedX, seedZ])
      const yaw = random() * 6.28, light = 0.62 + 0.46 * random()
      const site = treeSite(seedX, seedZ, size, true, growth)
      if (site) yield { x: seedX, z: seedZ, size, yaw, light, ...site }
    }
}

function treeSite(x, z, size, mature, growth) {
  const vary = x > 105,
    scaleX = vary ? 0.75 + growth() * 0.54 : 1,
    scaleZ = vary ? 0.77 + growth() * 0.5 : 1,
    cast = vary ? 0.81 + 0.4 * growth() : 1,
    value = vary ? 0.73 + growth() * 0.65 : 1
  const inland = cliffX(z) - x
  if (inland < (mature ? 5 : 2.5)) return
  const near = nearestTrail(x, z)
  if (near?.distance < (mature ? 1.05 + 0.06 * size : 2)) return
  const ground = forestSurvey(x, z)
  if (ground < (mature ? 1.3 : 1.1)) return
  let height = size * crestScale(ground)
  // Salt and wind keep growth low over bare limestone. The fringe recovers
  // sooner in sandy coves. Scale the whole tree, including its distant crown.
  if (inland < 34) {
    const rock = exposure(z)
    const shelter = smooth(4, 22 + 12 * rock, inland)
    height *= 1 - (0.64 + 0.2 * rock) * (1 - shelter)
  }
  return { near, ground, height, sx: scaleX * height, sz: scaleZ * height, cast, value }
}

// Bend the scanned limbs around the measured fork. Apply the same bend
// at each terminal socket, then rotate its whole leaf spray as a unit.
// Warping every corner separately stretched the atlas across the fork.
export function treeVariant(meshes, species, variant) {
  const source = species + '-lo'
  if (!variant) return source
  const name = species + '-growth-' + variant
  if (meshes[name]) return name
  const model = meshes[source].clone()
  const positions = model.attributes.position
  const host = { x: 0, y: 0, z: 0, h: 1, a: 0 }
  const target = new Vector3()
  function bend({ x, y, z }) {
    const fork = onTree(host, y)
    const distance = Math.hypot(x - fork.x, z - fork.z)
    const weight = smooth(0.036, 0.2, distance) * smooth(0.13, 0.46, y)
    const angle = weight * (variant === 1 ? 0.56 : -0.47)
    const scale = 1 + weight * (variant === 1 ? 0.13 : -0.18)
    const c = Math.cos(angle), s = Math.sin(angle)
    target.set(
      scale * (x * c - z * s) + angle * 0.12,
      y + angle * (x * 0.32 - 0.04),
      scale * (z * c + x * s),
    )
    return angle
  }
  const v = new Vector3()
  if (species === 'tree') {
    for (let i = 0; i < positions.count; i++) {
      bend(v.fromBufferAttribute(positions, i))
      positions.setXYZ(i, target.x, target.y, target.z)
    }
  } else {
    const up = new Vector3(0, 1, 0), socket = new Vector3(), hinge = new Vector3()
    for (const spray of connectedParts(model)) {
      // pachira() builds a square grid. The middle of the first row is
      // a wood vertex and stays pinned, even on the spreading form.
      const center = (Math.sqrt(spray.length) - 1) / 2
      socket.fromBufferAttribute(positions, spray[center])
      const angle = bend(socket)
      const tip = v.fromBufferAttribute(positions, spray.at(-1 - center)).sub(socket)
      hinge.set(tip.z, 0, -tip.x).normalize()
      for (const i of spray) {
        v.fromBufferAttribute(positions, i).sub(socket)
          .applyAxisAngle(hinge, 0.24 * angle).applyAxisAngle(up, -angle).add(target)
        positions.setXYZ(i, v.x, v.y, v.z)
      }
    }
  }
  model.computeVertexNormals()
  model.computeBoundingBox()
  model.computeBoundingSphere()
  meshes[name] = model
  return name
}
export function easternForest(env, stampCrown) {
  const { batch, material, colliders } = env,
    rocks = colliders.filter(o => o.upper),
    random = rng(70427),
    distant = distantForest(env),
    wood = material('tree', ['DOUBLE', 'WOOD', 'RANGE_FADE', 'TREE_ORIGIN']),
    inlandWood = material('pachira-wood', ['DOUBLE', 'WOOD', 'RANGE_FADE', 'TREE_ORIGIN']),
    ramonTrees = [],
    stations = route.filter((F, R) => R % 4 === 0)
  function byTrail(x, z) {
    return stations.some(([S, Y]) => (x - S) ** 2 + (z - Y) ** 2 < 8.5 ** 2)
  }
  const canopy = material('pachira', ['FOLIAGE', 'LOCAL_COLOR', 'RANGE_FADE', 'TREE_ORIGIN', 'COMPOUND', 'DOUBLE']),
    locations = [],
    hosts = [],
    wildHosts = [],
    growth = rng(79251)
  function tree(x, baseY, z, site, yaw, light, mature, buttressed) {
    const { height, sx, sz, cast, value } = site,
      tone = mature ? [0.64, 0.61, 0.54] : [0.5, 0.48, 0.39],
      leafColor = mature ? [light * 0.83, light, light * 0.75] : [0.54, 0.69, 0.51],
      variant = x > 105 ? Math.floor(3 * (0.5 + 0.499 * Math.sin(x * 7.31 + z * 3.62))) : 0
    if (buttressed) {
      const h = height * (mature ? 1.25 : 1.94)
      const ground = land(x, z)
      distant.ramon(x, ground, z, h, yaw, leafColor)
      colliders.push(trunk(x, z, 0, 0, 0.024 * h, ground + h, 'tree'))
      ramonTrees.push({
        x,
        z,
        a: yaw,
        h,
      })
      return null
    }
    const model = treeVariant(env.meshes, 'tree', variant),
      woodMesh = x >= 195 ? 'inland-' + model : model
    env.meshes[woodMesh] ??= env.meshes[model]
    batch(
      woodMesh,
      x >= 195 ? inlandWood : wood,
      x,
      baseY,
      z,
      sx,
      height,
      sz,
      yaw,
      tone.map((At) => At * value),
      true,
      false,
    )
    leafColor[0] *= cast
    leafColor[2] /= cast
    const leaves = treeVariant(env.meshes, 'leaves', variant)
    distant.tree(leaves, x, baseY, z, sx, height, sz, yaw, leafColor, mature)
    batch(
      leaves,
      canopy,
      x,
      baseY,
      z,
      sx,
      height,
      sz,
      yaw,
      leafColor,
      true,
      false,
    )
    colliders.push(
      trunk(
        x,
        z,
        -Math.sin(yaw) * 0.042 * sz,
        -Math.cos(yaw) * 0.042 * sz,
        0.023 * Math.max(sx, sz),
        baseY + height,
        'tree',
      ),
    )
    return {
      x,
      y: baseY,
      z,
      h: height,
      a: yaw,
      sx,
      sz,
      model,
    }
  }
  const stats = {
    quequeste: 0,
    heliconia: 0,
  }
  function plant(species, variant) {
    if (species in stats) stats[species]++
    return understoryPlant(env, species, variant)
  }
  function tint(x, rgb, variation) {
    if (x <= 105) return rgb
    const gain = 0.78 + 0.48 * variation(),
      hue = 0.78 + 0.41 * variation()
    return [gain * hue * rgb[0], gain * rgb[1], (gain * rgb[2]) / hue]
  }
  let trees = 0
  // The old survey chooses the existing stems. Root their wood, shadows
  // and contacts on today's terrain, including beyond the carved banks.
  function canopyTree(site) {
    const { near, height, size, yaw, light } = site
    const [x, z] = bankSite(site.x, site.z, 0.88, 0.42 * Math.max(site.sx, site.sz), rocks)
    const base = land(x, z) - 0.059 * height,
      buttressed =
        x >= 195 &&
        !near &&
        size >= 14 &&
        sunlight(x, z) < 0.24 &&
        Math.sin(0.31 * x + 0.74 * z) > -0.76 &&
        byTrail(x, z),
      host = tree(x, base, z, site, yaw, light, true, buttressed)
    if (host) (near ? hosts : wildHosts).push(host)
    if (host) env.canopy?.pachira(host, env.meshes[host.model], near)
    trees++
    const crownHeight = host ? height : 1.25 * height
    const radius = 0.42 * Math.max(host?.sx ?? height, host?.sz ?? height)
    stampCrown?.(x, z, base + 1.06 * crownHeight, radius)
    env.canopy?.crown(x, z, base + 1.06 * crownHeight, radius)
  }
  for (const site of matureStands(random, growth, locations)) canopyTree(site)
  for (const site of valleyTrees(colliders)) canopyTree(site)
  env.flush(66)
  const shore = dunes(env, distant),
    vines = monstera(env, hosts),
    detail = rng(9046)
  for (const [F, R] of locations) {
    const S = F + detail() * 5 - 2.5,
      Y = R + detail() * 5 - 2.5
    if (originalNearestTrail(S, Y)?.distance < 2 || originalSunlight(S, Y) > 0.3) continue
    if (originalForestSurvey(S, Y) < 1.1) continue
    const O = 2.8 + detail() * 5.9,
      K = detail() * 6.28,
      site = treeSite(S, Y, O, false, growth)
    if (!site) continue
    const { near: J, height } = site,
      V = S >= 195 && J && J.distance > 2.9 && O > 7 && Math.hypot(S - F, Y - R) > 2.1
    const [x, z] = bankSite(S, Y, 0.58, 0.42 * Math.max(site.sx, site.sz), rocks)
    tree(x, land(x, z) - 0.059 * height, z, site, K, 1, false, V)
  }
  env.flush(38)
  ramones(env, ramonTrees)
  function scatter(x, z, surveyed = false) {
    const light = surveyed ? originalSunlight : sunlight
    const trail = surveyed ? originalNearestTrail : nearestTrail
    if ((x < 39 && z < 58) || light(x, z) > 0.5 || trail(x, z)?.distance < 1.65) return
    if (surveyed && originalForestSurvey(x, z) < 1) return
    const fallback = detail() < 0.58 ? 'fern' : detail() < 0.5 ? 'calathea' : 'arum',
      J = 0.85 + detail() * 2.4,
      yaw = detail() * 6.28,
      variant = x > 105 ? Math.floor(4 * growth()) : 0,
      color = tint(x, [0.51, 0.66, 0.47], growth)
    if (x > cliffX(z) - 4 || (surveyed && nearestTrail(x, z)?.distance < 1.65)) return
    const altitude = forestSurvey(x, z)
    if (altitude < 1) return
    const [X, Z] = bankSite(x, z, 0.55)
    const soil = floorSample(env.floorPatches, X, Z)
    const y = soil?.y ?? land(X, Z)
    const grade = soil ? Math.hypot(soil.slopeX, soil.slopeZ) : 0
    const vigor = standVigor(X, Z, y, grade)
    if (grade > 1.55 || vigor < 0.11) return
    const species = understorySpecies(X, Z, sunlight(X, Z), fallback)
    const [id, surface] = plant(species, variant)
    const dimensions = plantSize(species, X, Z, J * (0.23 + 0.77 * vigor))
    const [width, height] = shrubSize(env.meshes[id], dimensions)
    const base = y - Math.min(0.09, height * 0.06)
    if (height > 1) distant.shrub(X, base, Z, width, height, yaw, color)
    batch(id, surface, X, base, Z, ...dimensions, yaw, color, false, false)
  }
  for (const [F, R] of locations) scatter(F + detail() * 4 - 2, R + detail() * 4 - 2, true)
  for (let F = 28; F < route.length; F++) {
    const [R, S] = route[F]
    for (let Y = 0; Y < 12; Y++) scatter(R + detail() * 24 - 12, S + detail() * 24 - 12)
  }
  env.flush(26, false)
  const limbs = []
  palms(
    env,
    [
      [119, 66, 23, 0.9, -1, 5],
      [486, 49, 25, -0.8, 1, 5.7],
      [493, 46, 19, 1.5, 0.2, 4.7],
    ],
    rng(709),
    [],
    limbs,
  )
  colliders.push(...limbs)
  // Snapshot the v0.116 RNG states at each pass boundary. Shortening the
  // upper trail must not reseed lower-trail plants, meadows or exposed roots.
  const fringe = rng(2014413334), meadow = rng(5655893), root = rng(770996642)
  const shoots = [],
    tufts = [],
    { leaf: leaves, finish } = foliageBed(env)
  let scans = 0
  for (let F = 26; F < route.length; F++) {
    const [R, S] = route[F],
      [Y, J] = route[F - 1],
      N = Math.atan2(S - J, R - Y)
    for (const O of [-1, 1]) {
      const K = N + O * (1.25 + random() * 0.61),
        V = 0.71 + random() ** 2 * 2.8,
        W = R + Math.cos(K) * V,
        Z = S + Math.sin(K) * V
      if ((nearestTrail(W, Z)?.distance ?? 6) < 0.64) continue
      const X = sunlight(W, Z)
      if (random() < X) tufts.push([W, Z, 0.41 + random() * 0.72, 0.015, 12])
      else {
        const tt = understorySpecies(
            W,
            Z,
            X,
            random() < 0.54 ? 'fern' : random() < 0.6 ? 'arum' : 'calathea',
          ),
          st = Math.min(V * 1.43, 0.54 + random() * 1.58),
          q = 0.62 + random() * 0.42
        batch(
          ...plant(tt, W > 105 ? Math.floor(4 * fringe()) : 0),
          W,
          land(W, Z) - 0.052,
          Z,
          ...plantSize(tt, W, Z, st),
          random() * 6.28,
          tint(W, [q * 0.87, q, q * 0.74], fringe),
          true,
          false,
        )
        scans++
        if (random() < 0.48) {
          shoots.push([W, Z, 0.64 + random() * 1.74, random() < 0.52 ? 3 : 0])
        }
      }
      const $ = random() * 1.36,
        _ = new Vector3(R + $ * Math.cos(K), 0, S + $ * Math.sin(K))
      _.y = land(_.x, _.z) + 0.01
      leaves(
        _,
        'fallen',
        random() * 6.28,
        0.068 + random() * 0.14,
        0.034,
        0.13,
        0.21,
        [0.71, 0.59, 0.43],
        {
          steps: 3,
          fold: 0.23,
          flex: 0,
          wind: 0,
          ground: true,
        },
      )
    }
  }
  env.flush(26)
  finish('Mountain leaf litter', 16, false)
  for (const [F, R, S] of clearings)
    for (let Y = 0; Y < S * S * 9; Y++) {
      const J = F + (2 * meadow() - 1) * S,
        N = R + (2 * meadow() - 1) * S
      if (!(meadow() > sunlight(J, N) || (nearestTrail(J, N)?.distance ?? 6) < 0.63)) {
        tufts.push([J, N, 0.51 + meadow() * 0.96, 0.017 + meadow() * 0.012, 10])
      }
    }
  sedges(env, tufts)
  const roots = []
  for (let F = 157; F < route.length; F += 5 + Math.floor(root() * 13)) {
    const [R, S] = route[F],
      [Y, J] = route[F - 1]
    if (sunlight(R, S) > 0.3) continue
    const N = Math.atan2(S - J, R - Y) + ((root() < 0.5 ? 1 : -1) * Math.PI) / 2
    roots.push([
      1 + (F % 2),
      R + 0.47 * Math.cos(N),
      S + 0.47 * Math.sin(N),
      -N + root() * 0.64,
      0.56 + root() * 0.67,
    ])
  }
  floorDetails(env, roots)
  const airPlants = epiphytes(
    env,
    hosts.filter((F, R) => F.x > 190 && R % 3 === 0),
    [],
    true,
  )
  const figs = figOrchard(env, hosts)
  const verge = thicket(env, hosts, shoots, vines)
  const lightAt = canopySurvey([...wildHosts, ...hosts])
  upperFlora(env, lightAt, distant)
  const habitat = forestHabitat(env, wildHosts, hosts, distant, lightAt)
  distant.finish()
  return {
    ramones: ramonTrees.length,
    monstera: vines.length,
    shore,
    ...stats,
    ...figs,
    trees,
    scans,
    tufts: tufts.length,
    ...verge,
    habitat,
    ...airPlants,
  }
}
