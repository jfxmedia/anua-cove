// Broken rock at the spring. Each block has its own fracture planes,
// overhang and strike. Water moves toward -X. The two groups identify
// possible receivers for a falling parcel, not a pair of continuous steps.
const { abs, min, max, sin, cos, floor } = Math
const clamp = x => max(0, min(1, x))
const origin = 22, lipX = 15.5
const spacing = .0125

// Group, lateral centre and half width, downstream corner, skew, length,
// lip elevation, cross grade, uphill grade, base, undercut, fracture seed.
const outcrop = [
  // A high shoulder on the shaded side. A narrow crack between the
  // tilted slabs below it directs a runnel away from the main tongue.
  [0, -.92, .52, 14.48, -.37, 1.27, 2.16, -.59, .37, .23, .13, 7],
  [0, -.51, .26, 14.69, .41, .91, 1.88, -.46, .19, .48, .15, 12],
  [0, -.13, .34, 14.77, .20, .70, 1.65, -.19, .31, .54, .083, 23],
  [0, .29, .26, 14.55, -.68, .96, 1.51, -.46, .36, .31, .14, 17],
  [0, .71, .42, 14.96, -.18, .79, 1.88, .57, .34, .55, .07, 31],
  [0, 1.05, .39, 14.51, .73, 1.25, 1.54, .42, .58, .11, .11, 42],
  // A projecting, split toe on the near side and a deep slot to its
  // right. The fast branch clears the broken toe and goes straight in.
  [1, -1.06, .41, 13.92, .29, 1.01, 1.13, -.65, .41, .04, .25, 6],
  [1, -.57, .41, 13.89, -.31, 1.14, 1.28, -.53, .16, .02, .13, 37],
  [1, -.08, .32, 14.04, .34, .91, 1.025, .21, .23, .06, .072, 4],
  [1, .34, .25, 14.36, -.48, .78, .78, -.53, .35, .035, .095, 51],
  [1, .79, .39, 14.04, .61, 1.29, .93, .52, .31, .01, .16, 16],
  [1, 1.13, .39, 13.69, -.38, 1.14, .72, -.29, .57, .02, .047, 39],
]

// Sections form a clipped, irregular polyhedron. The two corners break
// at different angles. Diagonal joints cross the face below the wet lip.
function section(b, z) {
  const { center, width, front, skew, length, top, tilt, grade, seed } = b
  const d = z - center, u = d / width
  const phase = seed * 3.716
  const low = max(0, -u - .38 - .19 * cos(phase))
  const high = max(0, u - .56 + .2 * sin(phase))
  const cut = low * (.29 + .14 * sin(seed)) + high * (.4 + .17 * cos(seed))
  const fault = abs(d - .13 * sin(phase)) - abs(.13 * sin(phase))
  const chip = .024 * sin(phase + d * 13) + .009 * cos(seed - d * 39) + .005 * sin(69 * d + seed)
  const x = front + d * skew + length * cut + .27 * fault + chip
  const y = top + tilt * d - .48 * cut - .23 * fault + .51 * chip
  const back = max(x + .08, front + length - d * skew * .34 - .62 * cut)
  return { x, y, back, grade: grade + .11 * sin(phase + d * 6), phase: phase + d * 4 }
}

export const blocks = outcrop.map(([stage, offset, width, front, skew, length, top, tilt, grade, base, cavity, seed]) => {
  const center = origin + offset
  const b = { stage, center, width, front, skew, length, top, tilt, grade, base, cavity, seed }
  b.count = Math.ceil(width * 2 / spacing)
  b.sections = Array.from({ length: b.count + 1 }, (_, j) =>
    section(b, center + width * (2 * j / b.count - 1)))
  // Keep the exact wall vertices. A millimetre-scale bubble has to
  // contact the triangle between samples, even at a sharp overhang.
  for (const a of b.sections) {
    a.wall = []
    for (let i = 0; i <= 22; i++) {
      const y = a.y - (a.y - base) * (1 - i / 22) ** 1.4
      a.wall.push({ y, x: face(b, a, y) })
    }
  }
  b.first = min(...b.sections.map(s => min(...s.wall.map(p => p.x))))
  return b
})

// Index the survey laterally. Keep the original block order, exact
// footprint test and full-precision interpolation at every query.
const extent = max(...blocks.map(b => abs(b.center - origin) + b.width))
const binsPerMetre = 32, mid = Math.ceil(extent * binsPerMetre)
const tiers = [0, 1].map(stage => Array.from({ length: 2 * mid + 1 }, (_, i) => {
  const z = origin + (i - mid) / binsPerMetre
  return blocks.filter(b => b.stage === stage && b.center + b.width >= z && b.center - b.width <= z + 1 / binsPerMetre)
}))
const empty = []
const binAt = z => floor((z - origin) * binsPerMetre) + mid
const candidates = (stage, z) => tiers[stage][binAt(z)] ?? empty
const coordinate = (b, z) => clamp(.5 + (z - b.center) / (2 * b.width)) * b.count
// Before intersecting the wet wall, reject foam and spray still downstream
// of every possible triangle and dry lip in their lateral bin. Pad by a
// section on each side so a rounded bin edge cannot miss a projecting toe.
const rockBins = tiers[0].map((list, i) => list.concat(tiers[1][i]))
const poolBounds = Float64Array.from(rockBins, (list, i) => {
  const z = origin + (i - mid) / binsPerMetre
  let x = lipX
  for (const b of list) {
    const lo = max(0, floor(coordinate(b, z)) - 1)
    const hi = min(b.count, Math.ceil(coordinate(b, z + 1 / binsPerMetre)) + 1)
    for (let j = lo; j <= hi; j++) {
      const a = b.sections[j]
      x = min(x, a.x)
      for (const p of a.wall) x = min(x, p.x)
    }
  }
  return x - 1e-6
})
export function poolWallBound(z) {
  return poolBounds[binAt(z)] ?? lipX
}

function sample(b, z, out) {
  const u = coordinate(b, z)
  const i = min(b.count - 1, floor(u)), f = u - i
  const a = b.sections[i], c = b.sections[i + 1]
  out.x = a.x + f * (c.x - a.x)
  out.y = a.y + f * (c.y - a.y)
  out.back = a.back + f * (c.back - a.back)
  out.grade = a.grade + f * (c.grade - a.grade)
  out.phase = a.phase + f * (c.phase - a.phase)
  return out
}

export function crown(s, x) {
  const run = max(0, x - s.x)
  if (run === 0) return s.y
  const joint = .014 * (cos(s.phase + 17 * run) - cos(s.phase))
  return s.y + s.grade * run + .028 * run / (.033 + run) + joint
}

export function face(b, s, y) {
  const h = max(0, s.y - y), u = h / (s.y - b.base)
  const cleft = abs(sin(s.phase * 1.8 + h * 3.6))
  const plane = .115 * cleft + .029 * cos(5 * s.phase - 4 * h) +
    .013 * sin(11 * s.phase + h * 24) + .012 * sin(s.phase * 2 + 37 * h)
  return s.x + h / (h + .074) * (b.cavity + plane - .083) +
    u * (.12 * cos(s.phase) - .14 * u + .07 * abs(sin(h * 9 + s.phase)))
}

const s = {}
// A dry lip is not a vertical wall: let spray reach the water inside
// a recess, and stop it at the actual projecting toe of a lower block.
const firstRock = min(...blocks.map(b => b.first))
function onBlock(b, x, y, z) {
  sample(b, z, s)
  if (x > s.back || y < b.base) return false
  if (y >= s.y) return x >= s.x && y <= crown(s, x)
  const u = coordinate(b, z), i = min(b.count - 1, floor(u))
  return x >= wallPoint(b.sections[i].wall, b.sections[i + 1].wall, u - i, (s.y - y) / (s.y - b.base), y)
}
export function sprayHitsRock(x, y, z, x0 = x, y0 = y, z0 = z) {
  const far = max(x, x0)
  if (far < firstRock || abs(z - origin) > extent) return false
  const bin = binAt(z), list = rockBins[bin]
  if (far < poolBounds[bin] && bin === binAt(z0)) return false
  for (let k = 0; k < list.length; k++) {
    const b = list[k]
    if (far < b.first || abs(z - b.center) > b.width) continue
    if (onBlock(b, x, y, z)) return true
    // A bead can cross the edge in either direction between frames.
    // Intersect its last chord with the lip height, then
    // confirm against the local facet, not an extrapolated cliff.
    const depth = s.y - y
    if (depth * (y0 - y) <= 0) continue
    const above = y0 - sample(b, z0, s).y
    if (depth > 0 ? above < 0 : above >= 0) continue
    const t = depth / (depth + above), side = z + (z0 - z) * t
    if (abs(side - b.center) <= b.width && onBlock(b, x + (x0 - x) * t, y + (y0 - y) * t, side)) return true
  }
  return false
}

export function ledgeBack(z) {
  const d = z - origin
  return 15.15 + .052 * sin(9.1 * d) - .056 * d + .021 * sin(23 * d)
}

// Contact probes the edge, the crown and often the same crown again for
// flight progress. Keep one exact cross section, including overlapping
// blocks. A gradient along X can reuse it too, without rounding Z.
const strip = blocks.map(() => ({}))
const probe = { stage: -1, z: NaN, count: 0, front: Infinity, lip: .5, x: NaN, y: NaN, block: null }
function survey(stage, z) {
  if (stage === probe.stage && z === probe.z) return
  probe.stage = stage
  probe.z = z
  probe.count = 0
  probe.front = Infinity
  probe.lip = .5
  probe.x = NaN
  for (const b of candidates(stage, z)) {
    if (abs(z - b.center) > b.width) continue
    const point = sample(b, z, strip[probe.count++])
    point.block = b
    if (point.x < probe.front) {
      probe.front = point.x
      probe.lip = point.y
    }
  }
}

export function ledgeFront(stage, z) {
  survey(stage, z)
  return min(lipX, probe.front)
}

// The film mesh also needs the supporting block. The collision queries
// use the same envelope without requesting a material boundary.
export function ledgeHeight(stage, x, z, support) {
  survey(stage, z)
  if (x !== probe.x) {
    probe.x = x
    probe.block = null
    let y = -Infinity
    for (let i = 0; i < probe.count; i++) {
      const point = strip[i]
      if (x >= point.x - 1e-6 && x <= point.back) {
        const top = crown(point, x)
        if (top > y) probe.block = point.block
        y = max(y, top)
      }
    }
    probe.y = y === -Infinity ? probe.lip : y
  }
  if (support) support.block = probe.block
  return probe.y
}

// The nonlinear row index decreases monotonically with normalized depth.
// If both ends of a bin select the same row, so does every point inside.
// Evaluate the original power at any bin containing a row boundary.
const wallRow = depth => max(0, min(21, floor(22 * (1 - depth ** (1 / 1.4)))))
const wallRows = Uint8Array.from({ length: 257 }, (_, i) => wallRow(i / 256))
function wallPoint(left, right, f, depth, y) {
  const bin = floor(256 * depth)
  const i = wallRows[bin] === wallRows[bin + 1] ? wallRows[bin] : wallRow(depth)
  const lo = left[i], top = left[i + 1], rightLo = right[i], rightTop = right[i + 1]
  // Intersect the same diagonal as the index buffer.
  const h = top.y + f * (rightLo.y - top.y)
  const x = top.x + f * (rightLo.x - top.x)
  return x + (y - h) * (y < h ? (top.x - lo.x) / (top.y - lo.y)
    : (rightTop.x - rightLo.x) / (rightTop.y - rightLo.y))
}

export function ledgeWall(stage, y, z, support) {
  let x = Infinity, closest = Infinity, lip = lipX
  if (support) support.block = null
  for (const b of candidates(stage, z)) {
    if (abs(z - b.center) > b.width) continue
    const u = coordinate(b, z), i = min(b.count - 1, floor(u)), f = u - i
    const a = b.sections[i], c = b.sections[i + 1]
    const top = a.y + f * (c.y - a.y)
    if (y < b.base || y > top) {
      if (abs(y - top) < closest) {
        closest = abs(y - top)
        lip = a.x + f * (c.x - a.x)
      }
    } else {
      const front = wallPoint(a.wall, c.wall, f, (top - y) / (top - b.base), y)
      if (support && front < x) support.block = b
      x = min(x, front)
    }
  }
  return x === Infinity ? lip : x
}
