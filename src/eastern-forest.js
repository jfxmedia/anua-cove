import { creekAt } from './jungle-creek.js'
import { bankSite } from './creek-site.js'
import { creekPlants } from './creek-banks.js'
// Rebuild the seeded v0.116 mountain forest. Maintain independent streams for layout, growth and detail.
import { Vector3 } from 'three'
import { crestScale } from './ridge-trees.js'
import { smooth, rng, forestSurvey, land } from './coast.js'
import { geometry } from './geometry.js'
import { palms } from './vegetation.js'
import { foliageBed } from './botany.js'
import { trunk } from './collisions.js'
import { epiphytes } from './epiphytes.js'
import { thicket } from './thicket.js'
import { sedges, floorDetails } from './understory.js'
import { plantSize, frondVariant } from './fronds.js'
import { onTree } from './lianas.js'
import { route, nearestTrail } from './mountain.js'
import { aroid, heliconia, understorySpecies, monstera } from './trail-plants.js'
import { figOrchard } from './figs.js'
import { ramones } from './ramon.js'
import { dunes } from './dunes.js'
import { clearings, sunlight } from './clearings.js'
function treeVariant(meshes, species, variant) {
  const source = species + '-lo'
  if (!variant) return source
  const name = species + '-growth-' + variant
  if (meshes[name]) return name
  const model = meshes[source].clone(),
    positions = model.attributes.position,
    host = {
      x: 0,
      y: 0,
      z: 0,
      h: 1,
      a: 0,
    }
  for (let a = 0; a < positions.count; a++) {
    const Q = positions.getX(a),
      D = positions.getY(a),
      P = positions.getZ(a),
      c = onTree(host, D),
      l = smooth(0.036, 0.2, Math.hypot(Q - c.x, P - c.z)) * smooth(0.13, 0.46, D),
      U = l * (variant === 1 ? 0.56 : -0.47),
      h = 1 + l * (variant === 1 ? 0.13 : -0.18),
      g = h * (Q * Math.cos(U) - P * Math.sin(U)),
      f = h * (P * Math.cos(U) + Q * Math.sin(U))
    positions.setXYZ(a, g + U * 0.12, D + U * (Q * 0.32 - 0.04), f)
  }
  model.computeVertexNormals()
  model.computeBoundingBox()
  model.computeBoundingSphere()
  meshes[name] = model
  return name
}
export function easternForest(env, stampCrown) {
  const heightAt = (x, z, survey) => creekAt(x, z) ? land(x, z) : survey
  const { batch, material, colliders } = env,
    random = rng(70427),
    wood = material('tree', ['DOUBLE', 'WOOD', 'RANGE_FADE']),
    inlandWood = material('pachira-wood', ['DOUBLE', 'WOOD', 'RANGE_FADE']),
    ramonTrees = [],
    stations = route.filter((F, R) => R % 4 === 0)
  function byTrail(x, z) {
    return stations.some(([S, Y]) => (x - S) ** 2 + (z - Y) ** 2 < 8.5 ** 2)
  }
  const canopy = material('pachira', ['FOLIAGE', 'LOCAL_COLOR', 'RANGE_FADE', 'COMPOUND', 'DOUBLE']),
    locations = [],
    hosts = [],
    positions = [],
    indices = [],
    colors = [],
    uv = [],
    variation = rng(79251)
  function tree(x, baseY, z, height, yaw, light, mature, buttressed) {
    const vary = x > 105,
      sx = vary ? height * (0.75 + variation() * 0.54) : height,
      sz = vary ? height * (0.77 + variation() * 0.5) : height,
      cast = vary ? 0.81 + 0.4 * variation() : 1,
      value = vary ? 0.73 + variation() * 0.65 : 1,
      tone = mature ? [0.64, 0.61, 0.54] : [0.5, 0.48, 0.39],
      leafColor = mature ? [light * 0.83, light, light * 0.75] : [0.54, 0.69, 0.51],
      variant = vary ? Math.floor(3 * (0.5 + 0.499 * Math.sin(x * 7.31 + z * 3.62))) : 0
    if (buttressed) {
      height *= mature ? 1.25 : 1.94
      colliders.push(trunk(x, z, 0, 0, 0.024 * height, land(x, z) + height, 'tree'))
      ramonTrees.push({
        x,
        z,
        a: yaw,
        h: height,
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
    batch(
      treeVariant(env.meshes, 'leaves', variant),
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
  function plantMesh(species, x) {
    const variant = x > 105 ? Math.floor(4 * variation()) : 0
    if (species === 'quequeste' || species === 'heliconia') {
      const Y = species + '-' + variant
      stats[species]++
      env.meshes[Y] ??= species === 'quequeste' ? aroid(false, variant) : heliconia(variant)
      return Y
    }
    return frondVariant(env.meshes, species, variant)
  }
  function plantMaterial(species) {
    const flags = ['DOUBLE', 'FOLIAGE', 'SOFT']
    if (species === 'quequeste' || species === 'heliconia') {
      flags.push('LOCAL_COLOR')
    }
    return species === 'heliconia' ? material('musa', [...flags, 'MUSA']) : material(species, flags)
  }
  function tint(x, rgb) {
    if (x <= 105) return rgb
    const gain = 0.78 + 0.48 * variation(),
      hue = 0.78 + 0.41 * variation()
    return [gain * hue * rgb[0], gain * rgb[1], (gain * rgb[2]) / hue]
  }
  let trees = 0
  for (let F = -220; F < 372; F += 6)
    for (let R = -36; R < 1086; R += 6) {
      const seedX = R + random() * 5.8,
        seedZ = F + random() * 5.8
      if (seedX < 39 && seedZ < 58) continue
      const J = forestSurvey(seedX, seedZ)
      if (J < 1.3 || random() < sunlight(seedX, seedZ)) continue
      const N = nearestTrail(seedX, seedZ),
        O = (10 + random() * 9 + 2 * Math.sin(seedZ * 0.14 + seedX * 0.023)) * (0.48 + 0.52 * smooth(1, 8, J))
      if (N && N.distance < 1.05 + 0.06 * O) continue
      const [S, Y] = bankSite(seedX, seedZ, 0.88)
      const height = O * crestScale(J),
        K = heightAt(S, Y, J) - 0.059 * height,
        V = random() * 6.28,
        W = 0.62 + 0.46 * random(),
        Z =
          S >= 195 &&
          !N &&
          O >= 14 &&
          sunlight(S, Y) < 0.24 &&
          Math.sin(0.31 * S + 0.74 * Y) > -0.76 &&
          byTrail(S, Y),
        X = tree(S, K, Y, height, V, W, true, Z)
      if (N && X) {
        hosts.push(X)
      }
      locations.push([seedX, seedZ])
      trees++
      const crownHeight = X ? height : 1.25 * height
      stampCrown?.(S, Y, K + 1.06 * crownHeight, 0.42 * Math.max(X?.sx ?? height, X?.sz ?? height))
      for (const [$, _] of [
        [V, X?.sx ?? height],
        [V + Math.PI / 2, X?.sz ?? height],
      ]) {
        const tt = positions.length / 3
        for (const [st, q] of [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ]) {
          positions.push(
            S + st * _ * 0.42 * Math.cos($),
            K + crownHeight * (0.74 + 0.32 * q),
            Y + st * _ * 0.42 * Math.sin($),
          )
          uv.push(st, q)
          colors.push(W * 0.78, W, W * 0.72)
        }
        indices.push(tt, tt + 1, tt + 2, tt + 2, tt + 1, tt + 3)
      }
    }
  env.flush(66)
  const shore = dunes(env),
    vines = monstera(env, hosts),
    detail = rng(9046)
  for (const [F, R] of locations) {
    const S = F + detail() * 5 - 2.5,
      Y = R + detail() * 5 - 2.5,
      J = nearestTrail(S, Y)
    if ((J?.distance ?? 6) < 2 || sunlight(S, Y) > 0.3) continue
    const N = forestSurvey(S, Y)
    if (N < 1.1) continue
    const O = 2.8 + detail() * 5.9,
      K = detail() * 6.28,
      V = S >= 195 && J && J.distance > 2.9 && O > 7 && Math.hypot(S - F, Y - R) > 2.1
    const height = O * crestScale(N)
    const [x, z] = bankSite(S, Y, 0.58)
    tree(x, heightAt(x, z, N) - 0.059 * height, z, height, K, 1, false, V)
  }
  env.flush(38)
  ramones(env, ramonTrees)
  function scatter(x, z) {
    if ((x < 39 && z < 58) || sunlight(x, z) > 0.5 || (nearestTrail(x, z)?.distance ?? 6) < 1.65) return
    const altitude = forestSurvey(x, z)
    if (altitude < 1) return
    const [X, Z] = bankSite(x, z, 0.55)
    const species = understorySpecies(
        x,
        z,
        sunlight(x, z),
        detail() < 0.58 ? 'fern' : detail() < 0.5 ? 'calathea' : 'arum',
      ),
      J = 0.85 + detail() * 2.4
    batch(
      plantMesh(species, x),
      plantMaterial(species),
      X,
      heightAt(X, Z, altitude) - 0.09,
      Z,
      ...plantSize(species, x, z, J),
      detail() * 6.28,
      tint(x, [0.51, 0.66, 0.47]),
      false,
      false,
    )
  }
  for (const [F, R] of locations) scatter(F + detail() * 4 - 2, R + detail() * 4 - 2)
  for (let F = 28; F < route.length; F++) {
    const [R, S] = route[F]
    for (let Y = 0; Y < 12; Y++) scatter(R + detail() * 24 - 12, S + detail() * 24 - 12)
  }
  env.flush(26, false)
  const crowns = env.add(
    geometry(positions, indices, uv, colors),
    material('earth', ['CANOPY', 'DISTANT', 'RANGE_FADE', 'LOCAL_COLOR', 'DOUBLE']),
    false,
    true,
  )
  crowns.name = 'Distant rainforest crowns'
  crowns.userData.minRange = 48
  crowns.userData.tileSize = 14
  const limbs = []
  palms(
    env,
    [
      [119, 66, 23, 0.9, -1, 5],
      [486, 49, 25, -0.8, 1, 5.7],
      [493, 46, 19, 1.5, 0.2, 4.7],
      [682, 134, 22, -1, -1, 4.9],
    ],
    rng(709),
    [],
    limbs,
  )
  colliders.push(...limbs)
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
          plantMesh(tt, W),
          plantMaterial(tt),
          W,
          land(W, Z) - 0.052,
          Z,
          ...plantSize(tt, W, Z, st),
          random() * 6.28,
          tint(W, [q * 0.87, q, q * 0.74]),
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
  creekPlants(env, plantMesh, plantMaterial)
  env.flush(26)
  finish('Mountain leaf litter', 16, false)
  for (const [F, R, S] of clearings)
    for (let Y = 0; Y < S * S * 9; Y++) {
      const J = F + (2 * random() - 1) * S,
        N = R + (2 * random() - 1) * S
      if (!(random() > sunlight(J, N) || (nearestTrail(J, N)?.distance ?? 6) < 0.63)) {
        tufts.push([J, N, 0.51 + random() * 0.96, 0.017 + random() * 0.012, 10])
      }
    }
  sedges(env, tufts)
  const roots = []
  for (let F = 157; F < route.length; F += 5 + Math.floor(detail() * 13)) {
    const [R, S] = route[F],
      [Y, J] = route[F - 1]
    if (sunlight(R, S) > 0.3) continue
    const N = Math.atan2(S - J, R - Y) + ((detail() < 0.5 ? 1 : -1) * Math.PI) / 2
    roots.push([
      1 + (F % 2),
      R + 0.47 * Math.cos(N),
      S + 0.47 * Math.sin(N),
      -N + detail() * 0.64,
      0.56 + detail() * 0.67,
    ])
  }
  floorDetails(env, roots)
  const airPlants = epiphytes(
    env,
    hosts.filter((F, R) => F.x > 190 && R % 3 === 0),
    [],
    true,
  )
  return {
    ramones: ramonTrees.length,
    monstera: vines.length,
    shore,
    ...stats,
    ...figOrchard(env, hosts),
    trees,
    scans,
    tufts: tufts.length,
    ...thicket(env, hosts, shoots, vines),
    ...airPlants,
  }
}
