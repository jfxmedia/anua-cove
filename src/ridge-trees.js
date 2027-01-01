import { Float32BufferAttribute, Vector3 } from 'three'
import { geometry } from './geometry.js'
import { distantForest } from './distant-forest.js'
import { land, rng, smooth } from './coast.js'
import { summit, cliffX, exposure } from './headland.js'
import { canopyIndex } from './grackle-canopy.js'
import { inCove } from './grackle-flight.js'
import { inRange } from './grackle-range.js'
import { trunk } from './collisions.js'
import { trunkPath } from './trunk-path.js'
import { floorSample } from './trail-floor.js'
import { gumboLimbo, seaGrapes, trumpetTrees } from './tree-sites.js'
import { sangrilloStand } from './sangrillo.js'

const { PI, cos, sin } = Math
const turn = PI * (3 - Math.sqrt(5))
const offset = (p, a, run, rise) => new Vector3(p.x + run * cos(a), p.y + rise, p.z + run * sin(a))

// The crown opens gradually toward the exposed crest. Keep this separate
// from the scatter decisions so changing proportions never moves any trees.
export function crestScale(elevation) {
  return 1 - 0.54 * smooth(summit.y - 20, summit.y, elevation)
}

// Sea grape (Coccoloba uvifera): one leathery, round-to-transverse blade on
// a short stout petiole, not a narrow folded leaf attached directly to wood.
// Flora of North America: https://efloras.org/florataxon.aspx?flora_id=1&taxon_id=220003077
// Five rows enclose the actual painted blade. Dropping the unused end
// centres pays for the petiole: still 16 triangles, using the same atlas.
function seaGrapeBlade(reverse) {
  const p = [],
    uv = [],
    colors = [],
    breeze = [],
    index = []
  const socket = 0.03,
    petiole = 0.055
  function vertex(x, y, z, u, v, shade, wind) {
    p.push(x, y, z)
    uv.push((1 + (reverse ? 1 - u : u)) * 0.5, v * 0.5)
    colors.push(shade, shade, shade)
    breeze.push(wind)
    return p.length / 3 - 1
  }
  // Half widths include a gutter around the alpha edge at every height.
  const strips = [
    [0, 0.11],
    [socket, 0.245],
    [0.31, 0.489],
    [0.74, 0.443],
    [1, 0.14],
  ]
  let prior
  for (const [row, [v, half]] of strips.entries()) {
    const x = v - socket
    const columns = row === 0 || row === strips.length - 1 ? [-half, half] : [-half, 0, half]
    const next = columns.map((z) => {
      // Broad shoulders rise beside the midrib; some leathery margins roll
      // under slightly. Reverse plates vary in cup as well as torsion.
      const width = Math.abs(z) / half
      const rise = (reverse ? -0.019 : 0.038) * width * Math.sin(PI * v)
      const y = -0.125 * x * x + rise + (reverse ? -0.105 : 0.09) * x * z
      const wind = Math.min(1, 0.8 * (x * x + z * z))
      return vertex(x + petiole, y, z, 0.5 + z, v, 0.87 + 0.16 * v, wind)
    })
    if (prior) {
      const [a, b, c] = prior, [d, e, f] = next
      if (c === undefined) index.push(a, b, e, a, e, d, b, f, e)
      else if (f === undefined) index.push(a, b, d, b, e, d, b, c, e)
      else index.push(a, b, e, a, e, d, b, c, f, b, f, e)
    }
    prior = next
  }
  // Reuse the red midrib texels. The far end lies inside the lamina,
  // and the near end is fixed to the existing branch pick in the wind.
  const a = vertex(0, 0, 0, 0.5, socket, 0.84, 0)
  const b = vertex(0, 0, 0.013, 0.502, socket, 0.84, 0)
  const c = vertex(petiole + 0.004, 0, 0, 0.5, socket + 0.01, 0.9, 0)
  const d = vertex(petiole + 0.004, 0, 0.013, 0.502, socket + 0.01, 0.9, 0)
  index.push(a, b, c, b, d, c)
  const g = geometry(p, index, uv, colors)
  g.setAttribute('breeze', new Float32BufferAttribute(breeze, 1))
  return g
}

// Each tile uses the same orientation as the original drawing. The
// attachment of the peltate leaf is well inside its outline. Put a vertex
// there so wind never separates the radiating veins from the petiole.
export function ridgeLeaf(tile, reverse) {
  if (tile === 1) return seaGrapeBlade(reverse)
  const blade = tile === 0
  const foot = blade ? 0.38 : 0.02
  const rows = blade ? [0, 0.19, foot, 0.69, 0.88, 1] : [0, foot, 0.42, 0.78, 1]
  const columns = blade ? 4 : 2
  const positions = [],
    indices = [],
    uv = [],
    breeze = [],
    shade = []
  for (const v of rows) {
    for (let j = 0; j <= columns; j++) {
      const u = j / columns
      const x = v - foot,
        z = u - 0.5
      const tip = x * x + z * z
      // Nine radiating lobes on Cecropia. Let the outer lobes hang
      // below their central insertion while their veins stay ridged.
      // Bursera opens its paired leaflets as the flush matures.
      const lobe = cos(9 * Math.atan2(z, x))
      const rib = (blade ? -0.32 : -0.18) * x * x
      const fold = blade
        ? (-0.22 + 0.085 * lobe) * tip
        : (tile === 3 ? 0.29 : -0.16) * Math.abs(z)
      const twist = (reverse ? -0.26 : 0.21) * x * z
      const i = positions.length / 3
      positions.push(x, rib + fold + twist, z)
      uv.push(((tile % 2) + (reverse ? 1 - u : u)) / 2, ((tile >> 1) + v) / 2)
      breeze.push(Math.min(1, tip * (blade ? 1.8 : 0.85)))
      const tint = 0.85 + 0.19 * v + 0.05 * z
      shade.push(tint, tint, tint)
      if (v && j) {
        const a = i - columns - 2
        indices.push(a, a + 1, i, a, i, i - 1)
      }
    }
  }
  const g = geometry(positions, indices, uv, shade)
  g.setAttribute('breeze', new Float32BufferAttribute(breeze, 1))
  return g
}

// Transport the section along the branch. An arclength UV and matched
// seam normals keep grain running continuously across bends and root flares.
function branches() {
  const positions = [],
    indices = [],
    uv = [],
    colors = [],
    seams = []
  const axis = new Vector3(),
    across = new Vector3(),
    tangent = new Vector3()
  const q = new Vector3()
  function grow(path, radii, sides, tint, phase, fluted = false) {
    const wraps = Math.max(1, Math.round((2 * PI * radii[0]) / 0.86))
    let distance = 0
    for (let k = 0; k < path.length; k++) {
      const p = path[k]
      tangent.subVectors(path[k + 1] ?? p, path[k - 1] ?? p).normalize()
      if (k === 0) axis.set(Math.abs(tangent.x) < 0.85 ? 1 : 0, 0, Math.abs(tangent.x) < 0.85 ? 0 : 1)
      else distance += path[k - 1].distanceTo(p)
      across.crossVectors(tangent, axis).normalize()
      axis.crossVectors(across, tangent)
      const start = positions.length / 3
      const stain = fluted ? 0.56 + 0.44 * smooth(0.08, 0.86, distance) : 1
      for (let j = 0; j <= sides; j++) {
        const a = (2 * PI * j) / sides
        const bulge =
          0.034 * sin(3 * a + phase + distance * 1.7) +
          (fluted ? 0.125 * cos(5 * a + phase) * Math.max(0, 1 - distance) : 0)
        const r = radii[k] * (1 + bulge)
        q.copy(p)
          .addScaledVector(axis, r * cos(a))
          .addScaledVector(across, r * sin(a))
        positions.push(q.x, q.y, q.z)
        uv.push(phase + (wraps * j) / sides, phase - distance / 0.86)
        const gain = stain * (1 + bulge)
        colors.push(tint[0] * gain, tint[1] * gain, tint[2] * gain)
        if (k && j) {
          const i = start + j,
            b = i - sides - 2
          indices.push(b, b + 1, i, b, i, i - 1)
        }
      }
      seams.push(start, start + sides)
    }
  }
  function finish(env, coastal) {
    if (!positions.length) return
    const g = geometry(positions, indices, uv, colors)
    const n = g.attributes.normal
    for (let i = 0; i < seams.length; i += 2) {
      const a = seams[i],
        b = seams[i + 1]
      q.fromBufferAttribute(n, a).add(axis.fromBufferAttribute(n, b)).normalize()
      n.setXYZ(a, q.x, q.y, q.z)
      n.setXYZ(b, q.x, q.y, q.z)
    }
    const wood = env.material('ficus', ['WOOD', 'DOUBLE', 'LOCAL_COLOR', 'RANGE_FADE'])
    const mesh = env.add(g, wood, true, coastal)
    mesh.name = coastal ? 'Sea grape stems' : 'Gumbo limbo, sangrillo and trumpet tree forks'
    mesh.userData.foliageRange = 66
    mesh.userData.tileSize = 4
  }
  return { grow, finish, skin: { positions, indices, colors, uv } }
}

// A sea-grape raceme hangs from a leaf axil. Pair a sturdy shoot with a
// nearby higher leaf socket, leaving the bird facing across the wood.
// https://ask.ifas.ufl.edu/publication/st175
function grapeCanopy(sites, shoots, axils, parts) {
  const { clearance, occluded } = canopyIndex(parts)
  const candidates = []
  for (const { origin, ...site } of shoots) {
    candidates.push(site)
    const c = cos(site.yaw), s = sin(site.yaw)
    // Try the middle of the grip first, then a step closer to the fork.
    for (const u of [0, 0.2]) {
      const radius = site.radius + u * (0.016 - site.radius)
      const x = site.x + u * (origin.x - site.x), z = site.z + u * (origin.z - site.z)
      const y = site.y + u * (origin.y + site.radius - site.y)
      for (const fruit of axils) {
        const dx = fruit.x - x, dz = fruit.z - z
        if (fruit.y - y < 0.14 || fruit.y - y > 0.21 || dx * dx + dz * dz > 0.245 ** 2) continue
        const forward = dx * s + dz * c, side = dx * c - dz * s
        const sign = forward < 0 ? -1 : 1
        // A slight turn around a round twig lowers both contact points.
        const angle = Math.max(-0.6, Math.min(0.6, Math.atan2(side * sign, Math.abs(forward))))
        const top = y - site.radius + Math.sqrt(radius ** 2 - (0.014 * sin(angle)) ** 2)
        const yaw = site.yaw + (sign < 0 ? PI : 0) + angle
        if (Math.abs(dx * cos(yaw) - dz * sin(yaw)) >= 0.02) continue
        if (Math.hypot(dx - 0.105 * sin(yaw), fruit.y - top - 0.085, dz - 0.105 * cos(yaw)) >= 0.14) continue
        if (clearance(x, top + 0.09, z, 0, site) < 0.065) continue
        // The ripe berry hangs below the socket. Check the bill path
        // against the leaves of the supporting shoot as well.
        const berry = { x: x + 0.115 * sin(yaw), y: top + 0.086, z: z + 0.115 * cos(yaw) }
        if (occluded({ x, y: top + 0.1, z }, berry, 0)) continue
        candidates.push({ ...site, x, y: top, z, yaw, radius, slope: sign * site.slope * cos(angle), fruit })
      }
    }
  }
  // Keep the feeding sites and then the highest exposed shoots in each gap.
  candidates.sort((a, b) => Number(!!b.fruit) - Number(!!a.fruit) || b.y - a.y)
  const chosen = []
  for (const site of candidates) {
    if (chosen.some(p => Math.hypot(p.x - site.x, p.z - site.z) < 0.33)) continue
    chosen.push(site)
  }
  sites.push(...chosen)
}

// Follow the wide shoulders and tip of the existing sea grape blade.
// Use the same scale and YXZ rotation as the instanced leaf. The radius
// gives the leathery margins room to flutter without closing all the gaps.
function grapeLeaf(canopy, crown, frond, geometry, p, a, pitch, length, width) {
  const v = geometry.attributes.position
  function at(i) {
    const x = length * v.getX(i),
      y = length * v.getY(i),
      z = width * v.getZ(i)
    const d = x * cos(pitch) - y * sin(pitch)
    return {
      x: p.x + d * cos(a) - z * sin(a),
      y: p.y + x * sin(pitch) + y * cos(pitch),
      z: p.z + d * sin(a) + z * cos(a),
    }
  }
  // The third strip spans vertices 5 through 7. The last has no centre.
  const c = at(11),
    tip = at(12)
  for (const key of ['x', 'y', 'z']) c[key] = (c[key] + tip[key]) / 2
  canopy.push({ a: at(5), b: at(7), c, radius: 0.019, kind: 'leaf', crown, frond })
}

export function ridgeTrees(env, stampCrown, coveOnly = false) {
  const ground = (x, z) => floorSample(env.floorPatches, x, z)?.y ?? land(x, z)
  const leaf = env.material('ridge', ['DOUBLE', 'FOLIAGE', 'LOCAL_COLOR', 'RANGE_FADE', 'COMPOUND'])
  const perchSites = (env.birdPerches ??= [])
  const distant = !coveOnly && distantForest(env)
  const coastal = branches(),
    inland = branches()

  function tree([x, z, height, aspect], species) {
    if (coveOnly && (Math.abs(x) > 28 || z > 31)) return
    const random = rng(
      Math.imul(Math.round(100 * x), 73856093) ^ Math.imul(Math.round(100 * z), 19349663),
    )
    const range = (a, b) => a + random() * (b - a)
    const grape = species === seaGrapes,
      pioneer = species === trumpetTrees
    const exposed = grape && cliffX(z) - x < 34 && exposure(z) > 0.5
    const wood = grape ? coastal : inland
    const base = new Vector3(x, ground(x, z), z)
    if (distant) distant.ridge(grape ? 'grape' : pioneer ? 'trumpet' : 'gumbo', x, base.y, z, height, aspect)
    const radius = height * (grape ? 0.041 : pioneer ? 0.014 : 0.039)
    const bark = grape ? [0.78, 0.74, 0.69] : pioneer ? [0.83, 0.92, 0.76] : [1.19, 0.58, 0.36]
    const bias = grape ? 0.24 : 0.12
    const crown = offset(base, aspect, height * bias, height)
    const canopy = grape && inRange(x, z, -height * 1.6) ? (env.birdCanopy ??= []) : null
    const firstPart = canopy?.length
    // As on palms, only the supporting shoot can be excluded during contact.
    let shootId = 0
    function grow(path, radii, ...args) {
      wood.grow(path, radii, ...args)
      if (!canopy) return
      const frond = shootId++
      let a = { ...path[0] }
      for (let i = 1; i < path.length; i++) {
        const b = { ...path[i] }
        canopy.push({ a, b, radius: Math.max(radii[i - 1], radii[i]), kind: 'wood', crown, frond })
        a = b
      }
      return frond
    }
    const coastalGrape = grape && Math.abs(x) < 16 && z < 15
    const shoots = [], axils = []
    const fork = offset(
      base,
      aspect,
      height * bias * 0.38,
      height * (pioneer ? 0.59 : grape ? 0.14 : 0.23),
    )
    const foot = base.clone()
    foot.y -= Math.max(0.14, radius * 1.9)
    const knee = base.clone().lerp(fork, 0.43)
    knee.x += radius * 0.25
    const phase = random() * 12
    const collider = trunk(x, z, fork.x - x, fork.z - z, radius, base.y + height, 'tree')
    env.colliders.push(collider)

    // Lateral roots conform to the actual rendered slope. Bury their tips.
    for (let j = 0; j < 5; j++) {
      const a = aspect + j * turn + range(-0.23, 0.23)
      const length = radius * range(3.2, 5.3)
      const root = [base.clone().lerp(knee, 0.54)]
      for (const t of [0.27, 0.53, 0.8, 1]) {
        const p = offset(base, a + 0.18 * sin(t * 4 + j), t * length, 0)
        p.y = ground(p.x, p.z) + radius * (0.35 - 0.62 * t)
        root.push(p)
      }
      grow(
        root,
        [0.75, 0.61, 0.4, 0.21, 0.02].map((t) => radius * t),
        6,
        bark,
        random() * 7,
      )
    }

    function blade(p, a, pitch, length, young, frond) {
      const tile = pioneer ? 0 : grape ? 1 : young ? 3 : 2
      const reverse = random() > 0.5
      const id = 'ridge-' + tile + (reverse ? '-reverse' : '')
      env.meshes[id] ??= ridgeLeaf(tile, reverse)
      const value = range(0.78, 1.13)
      const tint =
        young && grape
          ? [1.59, 0.65, 0.44]
          : [value * range(0.84, 1.08), value, value * range(0.89, 1.15)]
      const width = length * (pioneer ? 1 : grape ? 1.22 : 0.75) * range(0.9, 1.06)
      if (canopy) grapeLeaf(canopy, crown, frond, env.meshes[id], p, a, pitch, length, width)
      env.batch(id, leaf, p.x, p.y, p.z, length, length, width, -a, tint, true, grape, pitch)
    }

    // Cecropia's long petioles radiate from shoot tips. Older leaves
    // hang lower. Each small stem ends at the blade's interior attachment.
    function rosette(stem, phase) {
      const count = 7 + Math.floor(random() * 4)
      for (let i = 0; i < count; i++) {
        const t = i / (count - 1),
          a = phase + i * turn
        const p = stem
          .at(-1)
          .clone()
          .lerp(stem.at(-2), 0.43 * (1 - t))
        // The emerging spear is still on a short petiole. Mature
        // blades measure about 30–40 cm across the painted lobes.
        const bud = t ** 5
        const length = range(0.32, 0.5) * (1 - 0.27 * bud),
          pitch = -0.4 + t * 1.57
        const tip = offset(p, a, length * cos(pitch), length * sin(pitch))
        const elbow = p.clone().lerp(tip, 0.58)
        elbow.y += 0.042
        grow([p, elbow, tip], [0.012, 0.009, 0.006], 4, [0.74, 0.96, 0.49], random() * 8)
        blade(tip, a, pitch * 0.69 - 0.1, range(0.36, 0.46) * (1 - 0.24 * bud), false)
      }
    }

    // Alternate individual sea grape leaves or whole compound Bursera
    // sprays along young shoots, keeping the warm new flush at the ends.
    function shoot(origin, angle, size) {
      const bend = range(-0.37, 0.37)
      const middle = offset(origin, angle + bend, size * 0.46, size * 0.19)
      const tip = offset(origin, angle, size * 0.85, size * range(0.25, 0.88))
      const frond = grow([origin, middle, tip], [0.016, 0.011, 0.004], 4, bark, random() * 6)
      if (coastalGrape) {
        // Midway along the stout first segment, before the slender tip.
        const p = origin.clone().lerp(middle, 0.5)
        if (p.y > base.y + 0.58 * height && inCove(p.x, p.z)) {
          const dx = middle.x - origin.x, dz = middle.z - origin.z
          const radius = (0.016 + 0.011) / 2
          shoots.push({
            origin,
            x: p.x, y: p.y + radius, z: p.z, type: 'branch', species: 'sea-grape', crown, frond,
            yaw: Math.atan2(dz, -dx), slope: (middle.y - origin.y) / Math.hypot(dx, dz), radius,
          })
        }
      }
      const count = grape ? 8 : 10
      const flushing = random() < 0.32
      for (let i = 0; i < count; i++) {
        const t = 0.13 + (0.87 * i) / (count - 1)
        const p = t < 0.5 ? origin.clone().lerp(middle, 2 * t) : middle.clone().lerp(tip, 2 * t - 1)
        if (coastalGrape && i >= count - 3) axils.push(p)
        const a = angle + (i % 2 ? 1 : -1) * range(0.46, 1.58) * (1.24 - 0.58 * t)
        const pitch = range(-0.66, 0.33) + 0.68 * t
        const fresh = flushing && i >= count - 2
        // Shorter sea-grape blades on the wind-pruned limestone.
        // The seven-leaflet flush of Bursera is still expanding.
        const length = grape
          ? range(0.16, 0.26) * (exposed ? 0.84 : 1)
          : range(0.2, 0.3) * (fresh ? 0.74 : 1)
        blade(p, a, pitch, length, fresh, frond)
      }
    }

    const limbs = pioneer ? (height < 3.5 ? 1 : 4) : grape ? 5 : 4
    for (let i = 0; i < limbs; i++) {
      const a = aspect + turn * i + range(-0.24, 0.24)
      const spread = height * (pioneer ? 0.16 : grape ? 0.51 : 0.37) * range(0.66, 1.14)
      const rise = height * (i ? range(0.58, 0.89) : 0.89)
      const end = offset(offset(base, a, spread, rise), aspect, height * bias, 0)
      const elbow = offset(fork, a + range(-0.32, 0.32), spread * 0.42, 0)
      elbow.y = fork.y + (end.y - fork.y) * range(0.22, 0.49)
      const path = [fork, fork.clone().lerp(elbow, 0.44), elbow, elbow.clone().lerp(end, 0.5), end]
      path[1].y += 0.08 * spread
      path[3].x += 0.08 * spread * sin(a)
      const width = radius * (pioneer ? 0.58 : 0.49)
      // Carry the trunk skin into the leader. Start the other limbs inside
      // the bole, swelling out of the bark at slightly different heights.
      // A ring terminating at the fork left an open, level rim in low views.
      const grain = random() * 8
      const radii = [0.92 * width, 0.69 * width, 0.44 * width, 0.019]
      if (i === 0) {
        const shaft = [foot, base, knee, ...path]
        const widths = [1.53 * radius, 1.33 * radius, radius, 0.89 * radius, ...radii]
        grow(shaft, widths, 13, bark, phase, true)
        // Only mature trumpet trees have room for a full shimmy below
        // the first fork. Omit the buried ring and the crown branches.
        if (pioneer && fork.y - base.y >= 2.9)
          collider.stem = trunkPath(shaft.slice(1, 4).map((p, j) => ({ ...p, r: widths[j + 1] })))
      } else {
        const socket = fork.clone().lerp(knee, (radius * (0.51 + 0.09 * i)) / knee.distanceTo(fork))
        const collar = fork.clone().lerp(path[1], 0.31)
        grow([socket, collar, ...path.slice(1)], [width, 1.14 * width, ...radii], 9, bark, grain)
      }
      if (grape || fork.y < base.y + 1.6)
        env.colliders.push(
          trunk(
            fork.x,
            fork.z,
            elbow.x - fork.x,
            elbow.z - fork.z,
            width,
            elbow.y + width,
            'tree',
            fork.y - width,
          ),
        )
      if (pioneer) rosette(path, a)
      else shoot(end, a, range(0.37, 0.64))
      const laterals = pioneer ? (limbs === 1 ? 0 : 2) : 4
      for (let j = 0; j < laterals; j++) {
        // Stagger the four Bursera forks along the arm. The first
        // two used to leave the wood at exactly the same point.
        const node = 1 + (j * 3) / laterals
        const joint = Math.floor(node)
        const start = grape || pioneer
          ? path[joint]
          : path[joint].clone().lerp(path[joint + 1], node - joint)
        const dir = a + (j % 2 ? 1 : -1) * range(0.57, 1.65)
        const reach = spread * range(0.34, 0.72)
        const tip = offset(start, dir, reach, reach * range(0.45, 1.31))
        const mid = start.clone().lerp(tip, 0.54)
        mid.y -= 0.08 * reach
        const stem = [start, mid, tip]
        const frond = grow(stem, [width * 0.42, width * 0.25, 0.012], 5, bark, random() * 8)
        if (coastalGrape && j % 2 === 0) {
          // Sample the stem without changing the planting RNG. A bird faces across the branch.
          const site = start.clone().lerp(mid, 0.66)
          const dx = mid.x - start.x, dz = mid.z - start.z
          const slope = (mid.y - start.y) / Math.hypot(dx, dz)
          const radius = width * 0.31
          if (slope < 0.75) perchSites.push({
            x: site.x, y: site.y + radius, z: site.z, type: 'branch', species: 'sea-grape', crown, frond,
            yaw: Math.atan2(dz, -dx), slope, radius,
          })
        }
        if (pioneer) {
          env.canopy?.cecropia(x, start, mid, width)
          rosette(stem, dir)
        } else
          for (let k = -1; k <= 1; k++)
            shoot(tip, dir + 1.55 * k, range(0.35, 0.62) * (grape ? 0.82 : 1.18))
      }
    }
    if (shoots.length) grapeCanopy(perchSites, shoots, axils, canopy.slice(firstPart))
    stampCrown?.(crown.x, crown.z, crown.y, height * (pioneer ? 0.25 : 0.52))
  }

  for (const group of [seaGrapes, trumpetTrees, gumboLimbo]) for (const site of group) tree(site, group)
  sangrilloStand(env, inland, leaf, ground, stampCrown, distant)
  coastal.finish(env, true)
  inland.finish(env, false)
  env.flush(66, false)
  if (distant) distant.finish()
}
