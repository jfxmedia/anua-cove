import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { distantForest, westernReach } from './distant-forest.js'
import { creekPlants } from './creek-banks.js'
import { upperFlora } from './upper-flora.js'
import { canopySurvey } from './forest-habitat.js'
import { bankSite } from './creek-site.js'
import { plantSize } from './fronds.js'
import { Float32BufferAttribute } from 'three'
import { coconut } from './palms.js'
import { plantCoastalPalms } from './coastal-palms.js'
import { broadleafCanopy } from './grackle-broadleaf.js'
import { inRange } from './grackle-range.js'
import { palmPerches } from './palm-perch.js'
import { forestFloor } from './forest-floor.js'
import { epiphytes } from './epiphytes.js'
import { thicket } from './thicket.js'
import { trunk } from './collisions.js'
import { trunkPath } from './trunk-path.js'
import { leePalms, gap, plantStands } from './island.js'
import { bananas } from './musa.js'
import { onTree } from './lianas.js'
import { setback, inlandShift, coveSurvey, land, trail, rng } from './coast.js'
import { geometry } from './geometry.js'
const { PI, sin, cos, abs } = Math
// Submit the western palms as one tiled skin and one tiled canopy.
// Keep the original small trunk cells for exact waterline contacts and
// the original vertex order for frond perches and attached epiphytes.
export function batchPalms(world, env) {
  const groups = new Map()
  for (const mesh of world.children) {
    const flags = mesh.material?.defines
    if (!mesh.userData.foliageRange || !(flags?.COCONUT || flags?.FROND)) continue
    if (!groups.has(mesh.material)) groups.set(mesh.material, [])
    groups.get(mesh.material).push(mesh)
  }
  for (const [material, cells] of groups) {
    if (cells.length < 2) continue
    const g = mergeGeometries(cells.map(m => m.geometry))
    const batch = env.add(g, material)
    batch.name = cells[0].name
    batch.userData.foliageRange = cells[0].userData.foliageRange
    batch.userData.waterContact = false
    for (const mesh of cells) {
      if (material.defines.FROND) world.remove(mesh)
      else {
        // The section solver uses each cell's original span and indices.
        mesh.layers.disableAll()
        mesh.visible = mesh.frustumCulled = false
      }
    }
  }
}

// Arch each blade along its rib and fold the two sides independently.
// Geometry holds up when looking straight into a crown from below.
export function palms(env, trees, rand, trunks, limbs, distant) {
  const { add, material, colliders, swash, compact } = env
  const range = distant ? ['RANGE_FADE'] : []
  const stem = material('bark', ['LOCAL_COLOR', 'DOUBLE', 'BARK', 'COCONUT', ...range])
  const leaf = material('frond', ['FOLIAGE', 'LOCAL_COLOR', 'DOUBLE', 'FROND', ...range])
  const chunks = new Map()
  for (const palm of trees) {
    const [x, z, H, lx, lz, R] = palm
    const near = abs(palm.survey?.x ?? x) < 12 && (palm.survey?.z ?? z) < 19,
      base = land(x, z) - 0.17
    if (x < 48) swash.brush(x, z, 0.75, 0.75, 0, 0.88)
    const key = Math.floor((x + 7) / 14) + '/' + Math.floor((z + 7) / 15)
    const make = () => ({ P: [], U: [], I: [], C: [], B: [] })
    if (!chunks.has(key)) chunks.set(key, [make(), make()])
    const [bark, crown] = chunks.get(key)
    const m = near ? 12 : 7,
      L = near ? 36 : 13,
      tone = 0.64 + rand() * 0.35
    const start = bark.P.length / 3
    if (z >= 14 && z < 57) trunks.push({ x, y: base, z, h: H, bark: bark.P, start, sides: m, rings: L })
    const drift = (rand() - 0.5) * 1.02
    distant?.palm(x, base, z, H, lx, lz, R, drift, tone)
    const chest = Math.min(1, 1.57 / H)
    const curve = (t) => t * t * (2.32 - 1.32 * t)
    const lean = curve(chest)
    const dx = lx * lean + sin(chest * PI) * drift, dz = lz * lean
    const collider = trunk(x, z, dx, dz, 0.191 * (0.72 + H * 0.038), base + H, 'palm')
    if (palm.survey) collider.survey = { x: palm.survey.x + dx / 2, z: palm.survey.z + dz / 2 }
    colliders.push(collider)
    // At head height the strongly leaning coconuts have already
    // curved clear of their chest-height footprint. Follow the bark
    // through the upper reach of a jump, leaving room to walk under it.
    const firstLimb = limbs.length
    let from = chest
    for (const height of [1.99, 2.35, 2.72]) {
      const t = Math.min(1, height / H)
      const q = curve(t)
      const u = curve(from)
      const rx = x + lx * u + sin(from * PI) * drift,
        rz = z + lz * u
      const dx = x + lx * q + sin(t * PI) * drift - rx,
        dz = z + lz * q - rz
      if (Math.hypot(dx, dz) < 0.085) continue
      const width = (0.183 - 0.078 * from) * (0.72 + H * 0.038)
      limbs.push(trunk(rx, rz, dx, dz, width, base + t * H, 'palm', base + from * H))
      from = t
    }
    // Climbing and bird flight follow the seeded bark rings all the
    // way up the lean, beyond the walker's chest-height ellipse.
    const flightPath = inRange(x + lx, z + lz, -Math.max(R, Math.hypot(lx, lz) + 1))
    const rings = []
    for (let j = 0; j <= L; j++) {
      const t = j / L,
        q = curve(t)
      const cx = x + lx * q + sin(t * PI) * drift,
        cz = z + lz * q
      const radius =
        (0.105 + 0.078 * (1 - t) + 0.128 * Math.exp(-t * 20) + 0.042 * sin(t ** 10 * PI)) *
        (0.971 + 0.067 * rand()) *
        (0.72 + H * 0.038)
      const y = base + t * H
      rings.push({ x: cx, z: cz, y, r: radius })
      if (flightPath && j) {
        const { x, z, y: bottom, r } = rings[j - 1]
        const section = trunk(x, z, cx - x, cz - z, Math.max(radius, r), y, 'palm', bottom)
        ;(env.birdTrunks ??= []).push(section)
      }
      // Tie on the actual stem ring, including its seeded bend and taper.
      if (x === -17.35 && z === -4.2 && j === 3) env.mooring = { x: cx, y, z: cz, radius }
      for (let i = 0; i <= m; i++) {
        const a = (i / m) * 2 * PI,
          k = start + j * (m + 1) + i
        bark.P.push(cx + sin(a) * radius, y + 0.021 * cos(a + 2 * t), cz + cos(a) * radius)
        bark.U.push(i / m, t * H * 0.48)
        let shade = tone * (0.6 + 0.34 * rand()) * (1 - 0.61 * t ** 6)
        if (i === m) shade = bark.C[3 * (k - m)]
        bark.C.push(shade, shade, shade * 0.94)
        if (i * j) bark.I.push(k - m - 2, k - m - 1, k, k - m - 2, k, k - 1)
      }
    }
    collider.stem = trunkPath(rings)
    for (let i = firstLimb; i < limbs.length; i++) limbs[i].stem = collider.stem
    // A long outer frond can pass through the flight range even when
    // the sturdy middle of its rib is too far away to support a landing.
    const onFrond = inRange(x + lx, z + lz, -1.3 * R - 0.8)
      ? palmPerches(
          inRange(x + lx, z + lz, -R) ? (env.birdPerches ??= []) : null,
          { x: x + lx, y: base + H, z: z + lz },
          (env.birdCanopy ??= []),
        )
      : undefined
    env.stampCrown?.(x + lx, z + lz, base + H + R * 0.33, R)
    coconut(crown, x + lx, base + H, z + lz, R, near, compact, rand, trees === leePalms && H < 7.6, onFrond)
  }
  for (const [b, c] of chunks.values()) {
    const shaft = add(geometry(b.P, b.I, b.U, b.C), stem)
    shaft.name = 'Coconut trunks'
    const geo = geometry(c.P, c.I, c.U, c.C)
    geo.setAttribute('breeze', new Float32BufferAttribute(c.B, 1))
    const fan = add(geo, leaf)
    fan.name = 'Coconut crowns'
    if (distant) shaft.userData.foliageRange = fan.userData.foliageRange = westernReach
  }
}
export function plant(env, trees) {
  const { batch, material, colliders, swash, compact } = env,
    rand = rng(778)
  const trunks = [],
    limbs = []
  const distant = distantForest(env)
  palms(env, trees, rand, trunks, limbs, distant)
  palms(env, leePalms, rng(7083), trunks, limbs, distant)
  const leaves = material('pachira', ['FOLIAGE', 'LOCAL_COLOR', 'COMPOUND', 'DOUBLE', 'RANGE_FADE', 'TREE_ORIGIN']),
    wood = material('tree', ['DOUBLE', 'WOOD', 'RANGE_FADE', 'TREE_ORIGIN'])
  const hosts = []
  const rocks = colliders.filter(o => o.upper)
  function broadleaf(seedX, seedZ, s, near = false, yaw) {
    const [x, z] = bankSite(seedX, seedZ, 0.51 + 0.04 * s, 0.42 * s, rocks)
    const y = land(x, z) - s * 0.059,
      a = yaw ?? rand() * 6.28,
      tone = 0.68 + 0.48 * rand()
    if (seedZ > 21 && gap(seedX, seedZ)) return
    const id = near ? '' : '-lo'
    if (s >= 5 && (z > 13 || abs(x) > 19)) hosts.push({ x, y, z, h: s, a, model: 'tree' + id })
    batch('tree' + id, wood, x, y, z, s, s, s, a, [0.66, 0.62, 0.57])
    const tint = [tone * 0.87, tone, tone * 0.82]
    batch('leaves' + id, leaves, x, y, z, s, s, s, a, tint)
    distant.western('leaves' + id, x, y, z, s, a, tint)
    env.stampCrown?.(x, z, y + 1.06 * s, 0.42 * s)
    broadleafCanopy(env, id, x, y, z, s, a)
    // Use the actual western wood, not the leaf proxy or a second scatter.
    if (s >= 4) env.canopy?.western?.(x, y, z, s, a, env.meshes?.['tree' + id])
    // The scanned tree forks towards local -Z above the root flare.
    const lean = 0.042 * s,
      dx = -sin(a) * lean,
      dz = -cos(a) * lean
    const base = trunk(x, z, dx, dz, 0.023 * s, y + s, 'tree')
    // Keep the pre-channel spacing test for later stands.
    if (x !== seedX || z !== seedZ) base.survey = { x: seedX + dx / 2, z: seedZ + dz / 2 }
    colliders.push(base)
    // Both detail levels of Pachira have the same three-way fork.
    // Match the main branch used by the vines and the two lower boughs
    // measured on the wood scan. Stop at the reach of a jumping player.
    const t = Math.min(0.45, 0.059 + 2.37 / s)
    const tip = onTree({ x, y, z, h: s, a }, t)
    function fork(u, v, radius) {
      limbs.push(trunk(x + dx, z + dz, u - dx, v - dz, radius * s, y + t * s, 'tree', y + 0.13 * s))
    }
    fork(tip.x - x, tip.z - z, 0.016)
    function side(u, v, radius) {
      fork(s * (cos(a) * u + sin(a) * v), s * (cos(a) * v - sin(a) * u), radius)
    }
    side(-Math.min(0.11, 0.028 + 0.58 * (t - 0.14)), -0.055, 0.012)
    side(-Math.min(0.057, 0.014 + 0.26 * (t - 0.2)), -0.016 + 0.5 * (t - 0.2), 0.018)
    swash.brush(x, z, 0.42 * s, 0.42 * s, 0, 0.72)
  }
  for (const [x, z, h] of [
    [-3.4, 11.7, 5.24],
    [3.8, 13.75, 6.84],
    [-2.8, 14.8, 6.42],
    [2.6, 16.5, 5.2],
    [-1.4, 17.73, 4.43],
    [-4.84, 9.2, 4.7],
    [4.52, 10.42, 4.57],
    [9.88, 7.22, 5.4],
    [-10.25, 7.4, 5.87],
  ]) {
    broadleaf(x, z + setback(x), h, true)
  }
  for (let i = 0; i < (compact ? 132 : 218); i++) {
    const x = rand() * 65 - 32.5,
      z = trail(x) + rand() * 27 + 1.14
    if ((abs(x) < 4.85 && z < 18.4 + inlandShift) || coveSurvey(x, z) < 0.5) continue
    broadleaf(x, z, (0.32 + rand() * 0.81) * (z > 18 ? 8 : 6.5))
  }
  for (let i = 0; i < (compact ? 58 : 95); i++) {
    const x = (i % 2 ? 1 : -1) * (18 + rand() * 19),
      z = -26 + rand() * 22
    if (coveSurvey(x, z) < 0.24) continue
    broadleaf(x, z, 2.6 + rand() * 5.1)
  }
  for (let i = 0; i < (compact ? 188 : 356); i++) {
    let x = rand() * 32 - 16,
      z = trail(x) + rand() * 12.6 - 1.15
    if (i < 84) {
      x = (rand() * 4.22 + 1.03) * (i % 2 ? 1 : -1)
      z = 8 + setback(x) + rand() * 9
    }
    if ((abs(x - 0.49 * sin(z * 0.71)) < 0.92 && z < 17.3 + inlandShift) || coveSurvey(x, z) < 0.36)
      continue
    const s = (rand() ** 1.48 * 2.37 + 0.64) * (abs(x) < 2 ? 0.74 : 1.09)
    const id = ['calathea', 'fern', 'arum', 'fern', 'arum'][i % 5],
      color = 0.57 + rand() * 0.62
    const near = abs(x) < (compact ? 3.86 : 5.5) && z > 5 && z < 17.65 + inlandShift
    const dimensions = plantSize(id, x, z, s)
    ;[x, z] = bankSite(x, z, 0.2 + 0.12 * s)
    batch(
      id + (near && s > 1.18 ? '' : '-lo'),
      material(id, ['DOUBLE', 'FOLIAGE', 'SOFT']),
      x,
      land(x, z) - 0.034,
      z,
      ...dimensions,
      rand() * 6.28,
      [color * (0.69 + 0.31 * rand()), color, color * 0.85],
      near || s > 1.7,
      near,
    )
    swash.brush(x, z, dimensions[0] * 0.46, dimensions[2] * 0.46, 0, 0.68)
  }
  for (let i = 0; i < 74; i++) {
    let x = rand() * 29 - 14.5,
      z = trail(x) + 1.58 + rand() * 5.4
    if (abs(x) < 1.75 || coveSurvey(x, z) < 0.32) continue
    const s = 1.3 + rand() * 2.2
    const dimensions = plantSize('arum', x, z, s)
    ;[x, z] = bankSite(x, z, 0.2 + 0.12 * s)
    batch(
      'arum-lo',
      material('arum', ['DOUBLE', 'FOLIAGE', 'SOFT']),
      x,
      land(x, z) - 0.08,
      z,
      ...dimensions,
      rand() * 6.28,
      [0.57, 0.76, 0.63],
      true,
      false,
    )
    swash.brush(x, z, dimensions[0] * 0.48, dimensions[2] * 0.48, 0, 0.68)
  }
  plantStands(env, broadleaf)
  // On the lower ridge let one crown arch over the path from the
  // spring side. Keep the trunk out of the line to the cove.
  broadleaf(1.68, 13.68, 8.45, true, 1.89)
  // Stand spacing uses the original root centers. Register overhead
  // limbs only after that layout is fixed so no planted meshes move.
  colliders.push(...limbs)
  bananas(env)
  creekPlants(env)
  plantCoastalPalms(env)
  upperFlora(env, canopySurvey(hosts))
  // The existing scenery flush still owns all of the near batches.
  distant.finish(false)
  return { ...thicket(env, hosts), ...epiphytes(env, hosts, trunks), ...forestFloor(env, hosts) }
}
