import { Float32BufferAttribute } from 'three'
import { land, pigments, rng, smooth } from './coast.js'
import { creekAt } from './jungle-creek.js'
import { trunk } from './collisions.js'
import { geometry } from './geometry.js'

const { sin, cos, PI } = Math
const goldenAngle = PI * (3 - Math.sqrt(5))

// Crown stages, in metres. Paurotis is a single plant with multiple canes.
export const coastalPalms = {
  silver: {
    name: 'Silver thatch',
    // Backshore, a younger neighbour on the sand side of a pair, and the lee strand.
    sites: [[-5.8, 9.4, 1.46], [8.8, 8.8, 1.08], [10.8, 10.8, 1.78], [-4.6, 60.2, 1.31]],
    canes: [1],
    fronds: 22,
    radius: .067,
    petiole: .55,
    blade: .665,
    segments: 34,
    sweep: 2.28,
    split: .21,
    droop: .38,
    silver: .79,
    flex: .83,
    tint: [.59, .82, 1.01],
    bark: [.59, .56, .49],
  },
  buccaneer: {
    name: 'Buccaneer palm',
    // Separate gaps in dry woodland above both headlands and behind the lee beach.
    sites: [[-12, 57.6, 1.69], [-19.6, 8.6, 2.12], [21.2, 3.6, 2.35]],
    canes: [1],
    fronds: 20,
    radius: .125,
    petiole: .25,
    blade: 1.76,
    segments: 52,
    droop: .26,
    silver: .23,
    flex: 1,
    tint: [.62, .92, 1.48],
    bark: [1.14, 1.19, 1.12],
  },
  paurotis: {
    name: 'Paurotis palm',
    // The pool shoulder and two flood benches above the falls.
    sites: [[6, 22.6, 1.42], [23.6, 29.6, 1.65], [32, 33.6, 1.23]],
    canes: [1, .78, .58, .33],
    fronds: 15,
    radius: .059,
    petiole: .62,
    blade: .59,
    segments: 27,
    sweep: 2.04,
    split: .46,
    droop: .11,
    silver: .31,
    flex: 1.17,
    tint: [1.01, 1.14, .80],
    bark: [.61, .46, .34],
  },
}

function buffer() {
  return { p: [], i: [], uv: [], color: [], hinge: [], flex: [] }
}

function vertex(g, p, u, v, tint, shade) {
  const i = g.p.length / 3
  g.p.push(...p)
  g.uv.push(u, v)
  g.color.push(tint[0] * shade, tint[1] * shade, tint[2] * shade)
  return i
}

function quad(g, a, b, c, d) {
  g.i.push(a, b, c, a, c, d)
}

// Tube with stitched rows. The previous section's fine scars can change the
// radius without forcing a normal seam at every leaf base.
function tube(g, rows, sides, emit) {
  for (let j = 0; j <= rows; j++) {
    for (let k = 0; k <= sides; k++) {
      const i = emit(j, k, k / sides)
      if (j && k) quad(g, i - sides - 2, i - 1, i, i - sides - 1)
    }
  }
}

function buildStem(g, species, x, y, z, height, radius, dx, dz, a, random) {
  const smoothBark = species === coastalPalms.buccaneer
  const rings = smoothBark ? Math.ceil(height / .15) * 3 : Math.ceil(height / .16) * 2
  const ringPeriod = smoothBark ? 3 : 2
  const sides = smoothBark ? 12 : 9
  const phase = random() * .55
  tube(g, rings, sides, (j, k, u) => {
    // A narrow irregular rim sits above each old leaf scar. The upper
    // internodes narrow into the buccaneer's waxy crownshaft.
    const t = (j + (j % ringPeriod === 1 ? -.63 : 0)) / rings, bend = t * t
    const shaft = smoothBark ? smooth(.75, .82, t) : 0
    const az = u * 2 * PI
    const bulge = smoothBark ? .76 + .34 * sin(PI * t) : 1 - .19 * t
    const root = .44 * Math.exp(-13 * t)
    const scar = (1 - shaft) * (j % ringPeriod === 1 ? .055 : -.012)
    const collar = (smoothBark ? -.12 : .24) * smooth(.76, .98, t)
    const r = radius * (bulge + root + collar + scar + .043 * cos(3 * az + phase))
    const shade = (j % ringPeriod === 1 ? .68 + .32 * shaft : 1) * (1 - .17 * smooth(.75, 1, t))
    const tint = species.bark.map((c, i) => c + shaft * ([.57, .94, .66][i] - c))
    return vertex(g, [x + dx * bend + r * cos(az), y + t * height + .009 * sin(az + 3 * t), z + dz * bend + r * sin(az)],
      u + phase, 2.2 * t * height + phase, tint, shade)
  })
  const top = [x + dx, y + height, z + dz]
  const center = vertex(g, top, phase + .5, 2.2 * height + phase, species.bark, .69)
  for (let k = center - sides - 1; k < center - 1; k++) g.i.push(center, k + 1, k)
  // Stagger the clasping bases. Cut petiole stubs accumulate down the
  // paurotis canes, while the silver palm retains a finer fibrous collar.
  const retained = smoothBark ? 6 : species === coastalPalms.silver ? 13 : Math.ceil(height * 13)
  for (let i = 0; i < retained; i++) {
    const az = a - i * goldenAngle
    const level = height - i * (smoothBark ? .042 : .061)
    const tint = smoothBark ? [.61, .98, .61] : [.79, .50, .29]
    for (const row of [0, 1, 2]) {
      const h = level + [-.17, -.035, .037 + .08 * sin(az * 3)][row] * radius / .07
      const bend = (h / height) ** 2
      for (const side of [-1, 0, 1]) {
        const turn = az + side * [1.33, .91, .27][row] + row * .13
        const r = radius * ([.74, 1.25, smoothBark ? .91 : 1.46][row] - .13 * Math.abs(side))
        const v = vertex(g, [x + dx * bend + r * cos(turn), y + h - .042 * Math.abs(side),
          z + dz * bend + r * sin(turn)], .4 + .14 * side + i * .17, .22 * row, tint, .65 + .17 * row)
        if (row && side > -1) quad(g, v - 4, v - 1, v, v - 3)
      }
    }
  }
  return top
}

function frond(g, species, root, scale, age, angle, random, brush) {
  const A = cos(angle), B = sin(angle)
  const fan = species.sweep !== undefined
  // New leaves emerge together near the axis. The lower tier spreads
  // outward, then folds under its own weight as the petiole ages.
  const mature = smooth(.06, .55, age), old = smooth(.63, 1, age)
  const dry = age > .90 && random() < (fan ? .72 : .21)
  const opening = smooth(0, .27, age)
  let pitch = 1.46 - (fan ? 1.14 : .84) * age - (fan ? .68 : .56) * old
    + (.15 + .27 * mature) * (random() - .5) - (dry ? .38 : 0)
  const arch = (fan ? .14 : .24) + .39 * mature + .19 * old + .29 * random()
  const skew = (fan ? .38 : .67) * (random() - .5)
  const size = scale * (.86 + .19 * opening + .21 * random() - .17 * old)
  const stalk = size * species.petiole * (.75 + .41 * random())
  const blade = size * species.blade * (.88 + .19 * random())
  // Low canes on steep banks spread up the slope. Check the distal
  // midrib and the sides of the blade against the actual creek bed.
  if (age > .46) {
    const reach = stalk + (fan ? .91 : 1) * blade
    const clearance = fan ? .21 + species.droop * (blade + .31) + .64 * (1 - scale) : .30
    const level = Math.max(...[-.42, 0, .42].map(offset => {
      const x = root[0] + A * reach - B * offset, z = root[2] + B * reach + A * offset
      return land(x, z) + clearance - root[1]
    }))
    pitch = Math.max(pitch, (fan ? .71 : .50) * arch + Math.asin(Math.max(-1, Math.min(.75, level / reach))))
  }
  // Fresh lime tissue darkens as the fan opens. Chlorosis starts
  // before the oldest leaves turn completely to straw.
  const yellow = (1 - opening) * .47 + old * random() * .79
  const tint = dry ? [.68, .74, .77] : [
    species.tint[0] * (1 + yellow),
    species.tint[1] * (1.12 - .24 * age),
    species.tint[2] * (1 - .49 * yellow),
  ]
  const lane = () => dry ? 6 : (fan ? 0 : 3) + Math.floor(3 * random())
  const leafU = (strip, edge) => (strip + .5 + .42 * edge) / 8
  const tone = .83 + .34 * random()
  const slot = brush?.register(...root, species.flex) ?? 0
  const put = (p, u, v, strength, shade = 1, tissue = true, hinge = slot) => {
    g.hinge.push(...root, hinge)
    g.flex.push(strength * species.flex, tissue && !dry ? species.silver : 0)
    return vertex(g, p, u, v, dry && !tissue ? [1.19, .59, .31] : tint, shade * tone)
  }
  const at = (d, h, s) => [root[0] + A * d - B * s, root[1] + h, root[2] + B * d + A * s]
  const sample = (p, width) => brush?.sample(slot, ...p, width)
  const profile = (t, length) => {
    const pitchAt = pitch - arch * t
    const angle = pitch - .5 * arch * t
    return [length * t * cos(angle), length * t * sin(angle), skew * t * t, pitchAt]
  }
  // The furled spear is stiffer than the open leaf alongside it.
  if (age === 0) {
    const spear = brush?.register(...root, .46 * species.flex) ?? 0
    tube(g, 3, 3, (j, k, u) => {
      const t = j / 3, a = 2 * PI * u + .53 * t
      const r = size * [.032, .042, .027, .001][j]
      const h = size * t * (fan ? 1.05 : 1.46)
      if (!k && j) brush?.sample(spear, ...at(-.18 * t * t, h, 0), r + .045)
      return put(at(-.18 * t * t + r * cos(a), h, r * sin(a)),
        leafU(7, 2 * u - 1), .04 + .85 * t, .42 * t * t, 1.16, false, spear)
    })
  }
  const ribLength = fan ? stalk : stalk + blade
  const rows = fan ? 3 : 8
  const stations = Array.from({ length: rows + 1 }, (_, j) => profile(j / rows, ribLength))
  // Pin the leaflet to the actual straight section between emitted rings.
  // Evaluating the analytic arc here instead leaves a gap on the outer rib.
  const anchor = t => {
    const j = Math.floor(t * rows), part = t * rows - j
    return stations[j].map((x, i) => x + (stations[j + 1][i] - x) * part)
  }
  tube(g, rows, 4, (j, k, u) => {
    const t = j / rows, [d, h, s, p] = stations[j]
    const az = u * 2 * PI
    const r = size * ((fan ? .015 : .021) * (1 - t) + .0035 + (j === 0 ? .036 : 0))
    if (k === 0 && j > 1) sample(at(d, h, s), r + .045)
    return put(at(d - r * sin(az) * sin(p), h + r * sin(az) * cos(p), s + r * cos(az)),
      leafU(7, 2 * u - 1), .05 + .80 * t, (fan ? .52 : .97) * t * t, .97, false)
  })

  if (fan) {
    const [d, h, s, p] = profile(1, stalk)
    const tilt = (random() - .5) * 1.27
    const sweep = species.sweep * (.59 + .45 * opening + .15 * random() - (dry ? .29 : 0))
    const silver = species === coastalPalms.silver
    const segments = Math.round(species.segments * (silver ? 1 : scale ** 2) * (dry ? .75 : 1))
    const levels = silver && !dry ? [0, .39, .74, 1] : [0, .54, 1]
    const span = 2 * sweep / segments
    const split = species.split * (.88 + .24 * random())
    const cup = .42 * (1 - opening) + .11 + .13 * random()
    const twist = .63 * (random() - .5)
    const wave = random() * 2 * PI
    const hanging = species.droop * (.49 + .41 * mature + .39 * old + .21 * random())
    // Build in a frame that rolls around the petiole. The pair of edge
    // points at the sinus coincide exactly between adjacent segments.
    for (let k = 0; k < segments; k++) {
      const strip = lane(), center = -sweep + (k + .5) * span
      // Neighbouring fingers bend in small groups. Wind damage
      // can leave a shorter end among the intact outer segments.
      const drift = sin(wave + center * 3.7)
      const reach = .93 + .12 * random() + .067 * drift - (random() < .13 * age ? .29 : 0)
      const curl = hanging * (.70 + .53 * random() - .23 * drift)
      const wander = span * (.66 * drift + .92 * (random() - .5))
      const light = .87 + .22 * random()
      const hub = put(at(d, h, s), leafU(strip, 0), .012, .52, .62)
      for (const [row, free] of levels.entries()) {
        const t = split + free * (1 - split)
        for (const side of row ? [-1, 1] : [-1, 0, 1]) {
          const a = center + side * span * (.50 - .34 * free ** 1.7) + wander * free ** 2
          const broad = 1 - .32 * (Math.abs(a) / sweep) ** 1.65
          const r = blade * broad * t * (1 + free * (reach - 1))
          const radius = r * (1 - .45 * curl * free ** 2)
          const f = radius * cos(a), lateral = radius * sin(a)
          const fold = r * (-.052 * (1 - Math.abs(side)) + cup * sin(a) ** 2)
          const roll = tilt + twist * t + .08 * sin(3 * a + wave) * free
          const lift = lateral * sin(roll) + fold * cos(roll)
          const point = at(d + f * cos(p) - lift * sin(p),
            h + f * sin(p) + lift * cos(p) - curl * blade * free ** 2,
            s + lateral * cos(roll) - fold * sin(roll))
          const v = put(point, leafU(strip, side), .012 + .975 * t,
            .52 + .63 * t * t, light * (.77 + .23 * t) * (1 - .11 * Math.abs(side)))
          if (!row && side > -1) g.i.push(hub, v, v - 1)
          if (row === 1 && side === 1)
            g.i.push(v - 4, v - 3, v - 1, v - 3, v, v - 1, v - 3, v - 2, v)
          if (row >= 2 && side === 1) quad(g, v - 3, v - 2, v, v - 1)
          if (side === 1 && row && k % levels.length === row) sample(point, row === 1 ? .103 : .095)
        }
      }
    }
    // Paurotis petioles carry small reddish teeth along the edges.
    if (species === coastalPalms.paurotis) {
      for (let n = 0; n < 11; n++) {
        const t = .12 + .063 * n, [d, h, s] = anchor(t)
        const weight = .52 * t * t, reach = .004 + .002 * random()
        for (const side of [-1, 1]) {
          const flare = Math.max(0, 1 - rows * t)
          const edge = s + side * size * (.0185 - .015 * t + .036 * flare)
          const i = put(at(d, h, edge), .963, .83, weight, .74, false)
          put(at(d + .010, h + .006, edge + side * reach), .963, .97, weight, 1.24, false)
          put(at(d + .016, h, edge), .943, .83, weight, .74, false)
          g.i.push(i, i + 1, i + 2)
        }
      }
    }
    return
  }

  // Stiff pinnae crowd the rachis in staggered groups. The whole
  // feather rolls gradually, with the inner foliage held in a steep V.
  const twist = .91 * (random() - .5)
  const pairs = Math.round(species.segments * (.80 + .20 * opening - .12 * old))
  for (const side of [-1, 1]) {
    let first = 0, count = 0, groupTilt = 0, groupLength = 1
    for (let k = 0; k < pairs; k++) {
      if (k === first + count) {
        first = k
        count = 3 + Math.floor(3 * random())
        groupTilt = (random() - .5) * .63
        groupLength = .91 + random() * .17
      }
      const rank = (k - first) / (count - 1) - .5
      const q = (k + .47 - .49 * rank + .21 * (random() - .5)) / pairs
      const t = (stalk + blade * q) / ribLength
      const [d, h, s, p] = anchor(t)
      const belly = sin(PI * q ** .71)
      const length = size * (.19 + .445 * belly ** .69) * groupLength * (.91 + .16 * random())
      const width = size * (.018 + .009 * belly)
      const roll = .65 + .51 * (1 - opening) - .31 * age + groupTilt
        + side * twist * (q - .36) + .46 * rank + .17 * (random() - .5)
      const strip = lane(), light = .83 + random() * .28
      const base = put(at(d, h, s), leafU(strip, 0), .012, .97 * t * t, .70)
      // Splay in the rachis frame even on the nearly vertical new leaf.
      // A turned edge catches light before the distal third bends down.
      for (const along of [.19, .62, 1]) {
        for (const edge of [-1, 1]) {
          const run = length * along
          const w = width * edge * (1 - .86 * along ** 3)
          const f = run * (.27 + .62 * q + .11 * rank) + w
          const l = run * (1 - .43 * q) * (1 - .1 * along)
          const lift = l * sin(roll) + w * (.74 - along + groupTilt)
          const point = at(d + f * cos(p) - lift * sin(p),
            h + f * sin(p) + lift * cos(p) - run * species.droop * (.65 + age) * along ** 2,
            s + side * l * cos(roll))
          const v = put(point, leafU(strip, edge), .012 + .975 * along,
            .97 * t * t + .31 * along * along, light * (.81 + .19 * along))
          if (edge < 0) continue
          const a = side < 0 ? v - 1 : v, b = side < 0 ? v : v - 1
          if (along === .19) g.i.push(base, b, a)
          else quad(g, a - 2, b - 2, b, a)
          if (along === 1 && k % 5 === 2) sample(point, .088)
        }
      }
    }
  }
}

// A clump can share a single draw while keeping one contact pivot per frond.
export function palmFronds(env, species) {
  const crown = buffer()
  return {
    leaf(root, scale, age, bearing, random) {
      frond(crown, species, root, scale, age, bearing, random, env.brush)
    },
    finish(range) {
      if (!crown.i.length) return
      const g = geometry(crown.p, crown.i, crown.uv, crown.color)
      g.setAttribute('hinge', new Float32BufferAttribute(crown.hinge, 4))
      g.setAttribute('palmFlex', new Float32BufferAttribute(crown.flex, 2))
      const leaves = env.material('coastal-leaf', ['FOLIAGE', 'DOUBLE', 'LOCAL_COLOR', 'FLEX', 'COAST_PALM'])
      const canopy = env.add(g, leaves)
      canopy.name = species.name + ' fronds'
      canopy.userData.foliageRange = range
    },
  }
}

// A stand edge or open channel admits more side light. Approximate that
// opening over the crown's reach without sampling render-time shadows.
function palmOpening(species, x, z) {
  function obstruction(X, Z) {
    if (species === coastalPalms.paurotis) return Math.min(2, creekAt(X, Z)?.bank ?? 2)
    const y = land(X, Z)
    return y + pigments(X, Z, y)[0]
  }
  const reach = species.petiole + species.blade
  const dx = obstruction(x - reach, z) - obstruction(x + reach, z)
  const dz = obstruction(x, z - reach) - obstruction(x, z + reach)
  const strength = smooth(.08, 1.5, Math.hypot(dx, dz))
  return { angle: Math.atan2(dz, dx), strength }
}

export function plantCoastalPalms(env) {
  const { add, material, colliders } = env
  const fiber = material('bark', ['BARK', 'DOUBLE', 'LOCAL_COLOR'])
  const cane = material('bark', ['BARK', 'DOUBLE', 'LOCAL_COLOR', 'PALM_CANE'])
  for (const [index, species] of Object.values(coastalPalms).entries()) {
    for (const [site, [x, z, h]] of species.sites.entries()) {
      const seed = 514203 + index * 389 + site * 997, random = rng(seed)
      const gap = palmOpening(species, x, z)
      const crown = palmFronds(env, species), wood = buffer(), offset = random() * 2 * PI
      for (const [i, growth] of species.canes.entries()) {
        const angle = offset + i * goldenAngle, radius = i === 0 ? 0 : .24 + .105 * i
        const X = x + radius * cos(angle), Z = z + radius * sin(angle)
        const y = land(X, Z) - .065
        const height = h * growth, lean = .025 + i * .057 + .034 * random()
        const r = species.radius * (.7 + .3 * growth)
        // Keep basal shoots spreading outwards. Older stems curve a little
        // further towards the opening, with the same bend in their colliders.
        const bend = .075 * height * gap.strength
        const dx = lean * cos(angle) + bend * cos(gap.angle)
        const dz = lean * sin(angle) + bend * sin(gap.angle)
        const top = buildStem(wood, species, X, y, Z, height, r, dx, dz, angle, random)
        colliders.push(trunk(X, Z, top[0] - X, top[2] - Z, r * 1.15, top[1], 'palm', y))
        // Keep placement and subsequent cane collisions independent of
        // the number of leaves retained by this crown.
        const crownSeed = seed + 32831 * (i + 1)
        const form = rng(crownSeed)
        const count = species.fronds - Math.floor((1 - growth) * 8 + form() * 3)
        const opening = 2 * PI * form()
        const bias = .08 + .18 * form()
        for (let f = 0; f < count; f++) {
          const leaf = rng(crownSeed + 72131 * (1 + f))
          const age = f / (count - 1)
          const spiral = angle + f * goldenAngle
          const bearing = spiral + .48 * (leaf() - .5) + bias * sin(opening - spiral)
            + .16 * gap.strength * sin(gap.angle - spiral)
          const collar = r * (.14 + .58 * age)
          const root = [
            top[0] + collar * cos(bearing),
            top[1] - age * (1.68 * r + .053),
            top[2] + collar * sin(bearing),
          ]
          crown.leaf(root, .71 + .29 * growth, age, bearing, leaf)
        }
      }
      env.stampCrown?.(x, z, land(x, z) + h + .37, species.petiole + .66 * species.blade)
      const stem = add(geometry(wood.p, wood.i, wood.uv, wood.color), species === coastalPalms.buccaneer ? cane : fiber)
      stem.name = species.name + ' stems'
      stem.userData.foliageRange = 52
      stem.userData.waterContact = false
      crown.finish(52)
    }
  }
}
