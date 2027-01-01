import { Float32BufferAttribute } from 'three'
import { land, rng, smooth } from './coast.js'
import { trunk } from './collisions.js'
import { geometry } from './geometry.js'

const { sin, cos, PI } = Math
const goldenAngle = PI * (3 - Math.sqrt(5))

// Crown stages, in metres. Paurotis is a single plant with multiple canes.
export const coastalPalms = {
  silver: {
    name: 'Silver thatch',
    sites: [[-9.3, 7.2, 1.46], [10.6, 10.1, 1.22], [-21.4, -2, 1.78], [22.4, 3.2, 1.44]],
    canes: [1],
    fronds: 10,
    radius: .067,
    petiole: .64,
    blade: .59,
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
    sites: [[-5.6, 17.8, 2.07], [-17.6, 5.9, 1.90], [17, 13, 2.35]],
    canes: [1],
    fronds: 11,
    radius: .125,
    petiole: .43,
    blade: 1.60,
    segments: 46,
    droop: .32,
    silver: .23,
    flex: 1,
    tint: [.75, .96, 1.36],
    bark: [1.14, 1.19, 1.12],
  },
  paurotis: {
    name: 'Paurotis palm',
    sites: [[11.6, 17.9, 1.42], [6.3, 24.6, 1.55], [13.5, 26.2, 1.28]],
    canes: [1, .78, .58, .33],
    fronds: 7,
    radius: .059,
    petiole: .68,
    blade: .52,
    segments: 27,
    sweep: 1.82,
    split: .57,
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

function buildStem(g, species, x, y, z, height, radius, lean, a, random) {
  const smoothBark = species === coastalPalms.buccaneer
  const rings = smoothBark ? Math.ceil(height / .15) * 3 : Math.ceil(height / .16) * 2
  const ringPeriod = smoothBark ? 3 : 2
  const sides = smoothBark ? 12 : 9
  const dx = cos(a) * lean, dz = sin(a) * lean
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
  const dry = age > .85 && random() < (fan ? .69 : .37)
  let pitch = 1.35 - 1.52 * age + .28 * (random() - .5) - (dry ? .43 : 0)
  const arch = (fan ? .18 : .46) + .49 * age, skew = .32 * (random() - .5)
  const size = scale * (.85 + .28 * sin(PI * age) + .18 * random())
  const stalk = size * species.petiole, blade = size * species.blade
  // Low canes on steep banks spread up the slope. Check the distal
  // midrib and the sides of the blade against the actual creek bed.
  if (age > .46) {
    const reach = stalk + (fan ? .91 : 1) * blade
    const clearance = fan ? .14 + species.droop * (blade + .31) : .21
    const level = Math.max(...[-.42, 0, .42].map(offset => {
      const x = root[0] + A * reach - B * offset, z = root[2] + B * reach + A * offset
      return land(x, z) + clearance - root[1]
    }))
    pitch = Math.max(pitch, (fan ? .71 : .50) * arch + Math.asin(Math.max(-1, Math.min(.75, level / reach))))
  }
  const tint = dry ? [.68, .74, .77] : species.tint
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
    const sweep = species.sweep * (.74 + .35 * smooth(0, .55, age) + .12 * random())
    const silver = species === coastalPalms.silver
    const segments = Math.round(species.segments * (silver ? 1 : scale ** 2) * (dry ? .75 : 1))
    const levels = silver ? [0, .39, .74, 1] : [0, .54, 1]
    const span = 2 * sweep / segments
    const split = species.split * (.88 + .24 * random())
    const cup = .29 * (1 - age) + .12 * random()
    const twist = .36 * (random() - .5)
    // Build in a frame that rolls around the petiole. The pair of edge
    // points at the sinus coincide exactly between adjacent segments.
    for (let k = 0; k < segments; k++) {
      const strip = lane(), center = -sweep + (k + .5) * span
      const reach = .94 + .12 * random() - (random() < .11 * age ? .24 : 0)
      const curl = species.droop * (.46 + .92 * random()) * (.53 + .77 * age)
      const wander = (random() - .5) * span * 1.4
      const light = .87 + .22 * random()
      const hub = put(at(d, h, s), leafU(strip, 0), .012, .52, .62)
      for (const [row, free] of levels.entries()) {
        const t = split + free * (1 - split)
        for (const side of row ? [-1, 1] : [-1, 0, 1]) {
          const a = center + side * span * (.50 - .40 * free ** 1.65) + wander * free ** 2
          const broad = 1 - .39 * (Math.abs(a) / sweep) ** 1.65
          const r = blade * broad * t * (1 + free * (reach - 1))
          const f = r * cos(a), lateral = r * sin(a)
          const fold = r * (.056 * (1 - Math.abs(side)) + cup * sin(a) ** 2)
          const roll = tilt + twist * t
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

  // Buccaneer pinnae grow in groups of three to five at divergent angles.
  // The rachis twists and the pinnate blade stays fairly stiff at its base.
  for (const side of [-1, 1]) {
    let groupEnd = 0, groupTilt = 0
    for (let k = 0; k < species.segments; k++) {
      if (k === groupEnd) {
        groupEnd += 3 + Math.floor(3 * random())
        groupTilt = (random() - .5) * .62
      }
      const q = (k + .22 + .47 * random()) / species.segments
      const t = (stalk + blade * q) / ribLength
      const [d, h, s, p] = anchor(t)
      const length = size * (.083 + .45 * sin(PI * q ** .72) ** .64) * (.84 + .25 * random())
      const width = size * (.014 + .010 * sin(PI * q))
      const roll = groupTilt + .29 + side * .41 * (q - .4) + .86 * (random() - .5)
      const strip = lane(), light = .83 + random() * .28
      const base = put(at(d, h, s), leafU(strip, 0), .012, .97 * t * t, .70)
      // Splay in the rachis frame even on the nearly vertical new leaf.
      // A turned edge catches light before the distal third bends down.
      for (const along of [.19, .62, 1]) {
        for (const edge of [-1, 1]) {
          const run = length * along
          const w = width * edge * (1 - .87 * along ** 2)
          const f = run * (.12 + .73 * q) + w
          const l = run * (1 - .44 * q) * (1 - .14 * along)
          const lift = l * sin(roll) + w * (.58 - along)
          const point = at(d + f * cos(p) - lift * sin(p),
            h + f * sin(p) + lift * cos(p) - run * species.droop * along,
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

export function plantCoastalPalms(env) {
  const { add, material, colliders, brush } = env
  const leaves = material('coastal-leaf', ['FOLIAGE', 'DOUBLE', 'LOCAL_COLOR', 'FLEX', 'COAST_PALM'])
  const fiber = material('bark', ['BARK', 'DOUBLE', 'LOCAL_COLOR'])
  const cane = material('bark', ['BARK', 'DOUBLE', 'LOCAL_COLOR', 'PALM_CANE'])
  for (const [index, species] of Object.values(coastalPalms).entries()) {
    for (const [site, [x, z, h]] of species.sites.entries()) {
      const seed = 514203 + index * 389 + site * 997, random = rng(seed)
      const crown = buffer(), wood = buffer(), offset = random() * 2 * PI
      for (const [i, growth] of species.canes.entries()) {
        const angle = offset + i * goldenAngle, radius = i === 0 ? 0 : .24 + .105 * i
        const X = x + radius * cos(angle), Z = z + radius * sin(angle)
        const y = land(X, Z) - .065
        const height = h * growth, lean = .025 + i * .057 + .034 * random()
        const r = species.radius * (.7 + .3 * growth)
        const top = buildStem(wood, species, X, y, Z, height, r, lean, angle, random)
        colliders.push(trunk(X, Z, top[0] - X, top[2] - Z, r * 1.15, top[1], 'palm', y))
        const count = species.fronds - Math.floor((1 - growth) * 3)
        for (let f = 0; f < count; f++) {
          const leaf = rng(seed + 72131 * (1 + f + i * 16))
          const age = f / (count - 1), bearing = angle + f * goldenAngle + .31 * leaf()
          const collar = r * (.14 + .58 * age)
          const root = [
            top[0] + collar * cos(bearing),
            top[1] - age * (r + .022),
            top[2] + collar * sin(bearing),
          ]
          frond(crown, species, root, .71 + .29 * growth, age, bearing, leaf, brush)
        }
      }
      env.stampCrown?.(x, z, land(x, z) + h + .37, species.petiole + .66 * species.blade)
      const stem = add(geometry(wood.p, wood.i, wood.uv, wood.color), species === coastalPalms.buccaneer ? cane : fiber)
      stem.name = species.name + ' stems'
      stem.userData.foliageRange = 52
      stem.userData.waterContact = false
      const g = geometry(crown.p, crown.i, crown.uv, crown.color)
      g.setAttribute('hinge', new Float32BufferAttribute(crown.hinge, 4))
      g.setAttribute('palmFlex', new Float32BufferAttribute(crown.flex, 2))
      const canopy = add(g, leaves)
      canopy.name = species.name + ' fronds'
      canopy.userData.foliageRange = 52
    }
  }
}
