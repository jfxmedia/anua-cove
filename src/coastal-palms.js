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
    segments: 29,
    sweep: 1.98,
    split: .32,
    droop: .26,
    silver: .79,
    flex: .83,
    tint: [.64, .85, 1.05],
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
    segments: 27,
    droop: .29,
    silver: .23,
    flex: 1,
    tint: [.78, .92, 1.08],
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
    segments: 23,
    sweep: 1.56,
    split: .53,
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
  const rings = smoothBark ? Math.ceil(height / .125) * 3 : Math.ceil(height / .13) * 2
  const ringPeriod = smoothBark ? 3 : 2
  const sides = smoothBark ? 12 : 9
  const dx = cos(a) * lean, dz = sin(a) * lean
  const phase = random() * .55
  tube(g, rings, sides, (j, k, u) => {
    const t = j / rings, bend = t * t
    const az = u * 2 * PI
    const bulge = smoothBark ? .76 + .34 * sin(PI * t) : 1 - .19 * t
    const root = .44 * Math.exp(-13 * t)
    const scar = j % ringPeriod === 1 ? .055 : -.012
    const collar = (smoothBark ? .27 : .4) * smooth(.76, .98, t)
    const r = radius * (bulge + root + collar + scar + .043 * cos(3 * az + phase))
    const shade = (j % ringPeriod === 1 ? .78 : 1) * (1 - .19 * smooth(.75, 1, t))
    return vertex(g, [x + dx * bend + r * cos(az), y + t * height + .009 * sin(az + 3 * t), z + dz * bend + r * sin(az)],
      u + phase, 2.2 * t * height + phase, species.bark, shade)
  })
  const top = [x + dx, y + height, z + dz]
  const center = vertex(g, top, phase + .5, 2.2 * height + phase, species.bark, .69)
  for (let k = center - sides - 1; k < center - 1; k++) g.i.push(center, k + 1, k)
  return top
}

function frond(g, species, root, scale, age, angle, random, brush) {
  const A = cos(angle), B = sin(angle), pitch = 1.22 - 1.40 * age + .24 * (random() - .5)
  const arch = .20 + .40 * age, skew = .26 * (random() - .5)
  const size = scale * (.85 + .28 * sin(PI * age) + .18 * random())
  const stalk = size * species.petiole, blade = size * species.blade
  const dry = age > .88 && random() < .42
  const tint = dry ? [1.62, .81, .39] : species.tint
  const tone = .83 + .34 * random()
  const slot = brush?.register(...root, species.flex) ?? 0
  const put = (p, u, v, strength, shade = 1, tissue = true) => {
    g.hinge.push(...root, slot)
    g.flex.push(strength * species.flex, tissue && !dry ? species.silver : 0)
    return vertex(g, p, u, v, tint, shade * tone)
  }
  const at = (d, h, s) => [root[0] + A * d - B * s, root[1] + h, root[2] + B * d + A * s]
  const sample = (p, width) => brush?.sample(slot, ...p, width)
  const profile = (t, length) => {
    const pitchAt = pitch - arch * t
    const angle = pitch - .5 * arch * t
    return [length * t * cos(angle), length * t * sin(angle), skew * t * t, pitchAt]
  }
  const fan = species.sweep !== undefined
  const ribLength = fan ? stalk : stalk + blade
  const rows = fan ? 4 : 8
  tube(g, rows, 4, (j, k, u) => {
    const t = j / rows, [d, h, s, p] = profile(t, ribLength)
    const az = u * 2 * PI, r = size * ((fan ? .015 : .021) * (1 - t) + .0035)
    if (k === 0 && j > 1) sample(at(d, h, s), r + .045)
    return put(at(d - r * sin(az) * sin(p), h + r * sin(az) * cos(p), s + r * cos(az)),
      .890 + .098 * u, .05 + .90 * t, (fan ? .52 : .97) * t * t, .97, false)
  })

  if (fan) {
    const [d, h, s, p] = profile(1, stalk)
    const tilt = (random() - .5) * .65
    const hub = put(at(d, h, s), .78125, .025, .52)
    const levels = [species.split, .76, 1]
    const span = 2 * species.sweep / species.segments
    // Many narrow sections share an unbroken pleated web close to the
    // hastula, then split into free, individually recurved segments.
    for (let k = 0; k < species.segments; k++) {
      const center = -species.sweep + (k + .5) * span
      const reach = .88 + .22 * random() - (random() < .056 ? .23 : 0)
      const droop = species.droop * (.6 + .82 * random()) * (.55 + .70 * age)
      for (let j = 0; j < levels.length; j++) {
        const t = levels[j]
        for (const side of j === 2 ? [0] : [-1, 0, 1]) {
          const spread = j === 0 ? .5 : .38
          const a = center + side * span * spread
          const broad = 1 - .31 * (Math.abs(a) / species.sweep) ** 1.55
          const r = blade * broad * t * (j === 0 ? 1 : reach)
          const f = r * cos(a), l = r * sin(a)
          const ridge = (1 - Math.abs(side)) * r * .055 * (1 - .67 * t)
          const curl = j === 0 ? 0 : droop * blade * t ** 3
          const point = at(d + f * cos(p) - ridge * sin(p),
            h + f * sin(p) + l * sin(tilt) + ridge * cos(p) - curl, s + l * cos(tilt))
          const v = put(point, .78125 + side * .0275, .025 + .958 * t,
            .52 + .63 * t * t, (1 - .11 * Math.abs(side)) * (.78 + .22 * t))
          if (j === 0 && side > -1) g.i.push(hub, v, v - 1)
          if (j === 1 && side > -1) quad(g, v - 4, v - 3, v, v - 1)
          if (j === 1 && side === 0 && k % 3 === 0) sample(point, .103)
          if (j === 2) {
            g.i.push(v - 3, v - 2, v, v - 2, v - 1, v)
            if (k % 3 === 1) sample(point, .095)
          }
        }
      }
    }
    // Paurotis petioles carry small reddish teeth along the edges.
    if (species === coastalPalms.paurotis) {
      for (let n = 0; n < 11; n++) {
        const t = .12 + .063 * n, [d, h, s] = profile(t, stalk)
        const weight = .52 * t * t, reach = .004 + .002 * random()
        for (const side of [-1, 1]) {
          const edge = s + side * size * (.019 - .015 * t)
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
      const q = (k + .3 + .26 * random()) / species.segments
      const t = (stalk + blade * q) / ribLength
      const [d, h, s, p] = profile(t, ribLength)
      const length = size * (.045 + .35 * sin(PI * q ** .64) ** .7) * (.81 + .26 * random())
      const width = size * (.015 + .008 * sin(PI * q)),
        roll = groupTilt + .73 * q + .39 * (random() - .5)
      const strip = .78125 + .0625 * (k % 2)
      for (const [along, edge] of [[0, 0], [.24, -1], [.24, 0], [.24, 1], [.68, -1], [.68, 0], [.68, 1], [1, 0]]) {
        const f = length * along * (.12 + .66 * q)
        const w = width * edge * (1 - .60 * along), l = length * along * (1 - .24 * along)
        const fold = (1 - Math.abs(edge)) * width * .33 * sin(PI * along)
        const fall = length * species.droop * along * along
        const point = at(d + f * cos(p) + w, h + f * sin(p) - fall + l * sin(roll) + fold, s + side * l * cos(roll))
        const v = put(point, strip + .0275 * edge, .012 + .981 * along,
          .85 * t * t + .31 * along * along, .83 + .17 * along)
        if (along === 1) {
          const i = v - 7
          const face = [i, i + 2, i + 1, i, i + 3, i + 2,
            i + 1, i + 2, i + 5, i + 1, i + 5, i + 4, i + 2, i + 3, i + 6, i + 2, i + 6, i + 5,
            i + 4, i + 5, v, i + 5, i + 6, v]
          if (side < 0) g.i.push(...face)
          else for (let j = 0; j < face.length; j += 3) g.i.push(face[j], face[j + 2], face[j + 1])
          if (k % 4 === 2) sample(point, .088)
        }
      }
    }
  }
}

export function plantCoastalPalms(env) {
  const { add, material, colliders, brush } = env
  const leaves = material('frond', ['FOLIAGE', 'DOUBLE', 'LOCAL_COLOR', 'FLEX', 'COAST_PALM'])
  const fiber = material('coastal-palm-bark', ['BARK', 'DOUBLE', 'LOCAL_COLOR'])
  const cane = material('bark', ['BARK', 'DOUBLE', 'LOCAL_COLOR', 'PALM_CANE'])
  for (const [index, species] of Object.values(coastalPalms).entries()) {
    for (const [site, [x, z, h]] of species.sites.entries()) {
      const random = rng(514203 + index * 389 + site * 997)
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
          const age = f / (count - 1), bearing = angle + f * goldenAngle + .31 * random()
          const collar = r * (.14 + .58 * age)
          const root = [
            top[0] + collar * cos(bearing),
            top[1] - age * (r + .022),
            top[2] + collar * sin(bearing),
          ]
          frond(crown, species, root, .71 + .29 * growth, age, bearing, random, brush)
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
