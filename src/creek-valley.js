import { course } from './upper-course.js'

const { sin, cos, sqrt, max, min, floor } = Math
const mix = (a, b, f) => a + (b - a) * f
function fade(a, b, x) {
  const t = max(0, min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

// An apron below the lower divide connects the old points. Keep the
// seaward face continuous all the way down to the submerged toe. Lengths
// follow the coastline, independent of the inland bends and their widths.
function headland(x, z, h) {
  if (x < 25 || x > 84 || z <= -35 || z >= 38) return h
  const shoulder = fade(25, 41, x) * fade(84, 62, x)
  const shore = -22 + 24 * fade(33, 83, x) - 2.2 * cos(.24 * x) + .53 * sin(.57 * x)
  const d = z - shore
  const toe = .163 * d - .021 * min(0, d + 3) ** 2
  const inland = .087 * d + 1.21 * fade(3, 25, d)
  const swale = .34 * cos(.24 * x + .12 * z) + .19 * sin(.32 * z - .16 * x)
  const point = mix(toe, inland + swale, fade(.1, 12, d)) +
    .057 * sin(.74 * x + .4 * z) + .038 * sin(1.37 * z - .32 * x)
  return mix(h, max(h, point), shoulder * fade(-35, -23, z) * fade(38, 26, z))
}

// Reconstruct a broad valley around the line of flow. A straight extrusion
// of each cross section would leave seams at the bisectors of sharp turns.
// Blend nearby water levels before grading the hillsides, then let creekBed
// cut the individual bars and rock faces at full terrain resolution.
const x0 = 12, z0 = 2, nx = 258, nz = 76
const relief = new Float32Array(nx * nz)
const radius = 22
function gradeValley() {
  const mass = new Float32Array(relief.length)
  const nearest = new Float32Array(relief.length).fill(radius * radius)
  const spacing = 4
  for (let k = 0; k < course.length; k += spacing) {
    const p = course[k]
    const length = course[min(k + spacing, course.length - 1)].s - p.s
    const X = p.x - x0, Z = p.z - z0
    for (let j = max(0, floor(Z) - radius); j <= min(nz - 1, Z + radius); j++) {
      for (let i = max(0, floor(X) - radius); i <= min(nx - 1, X + radius); i++) {
        const d2 = (i - X) ** 2 + (j - Z) ** 2
        if (d2 >= radius * radius) continue
        const a = j * nx + i
        // A small neighbourhood at the channel, broader on interfluves.
        const weight = length * ((1 - d2 / (radius * radius)) / (9 + d2)) ** 2
        nearest[a] = min(nearest[a], d2)
        mass[a] += weight
        relief[a] += weight * p.level
      }
    }
  }
  // Store height and influence separately so the perimeter dissolves
  // into the existing mountain survey, including at the spring.
  for (let a = 0; a < mass.length; a++) {
    if (!mass[a]) continue
    const x = x0 + a % nx, z = z0 + floor(a / nx)
    const d = sqrt(nearest[a])
    const side = .19 * sin(.23 * x + .18 * z) + .14 * cos(.41 * z - .11 * x)
    const crest = 10 + 2.9 * sin(.121 * x) + 1.6 * cos(.28 * x + .15 * z)
    const spur = fade(1, crest, d)
    const height = .34 + 1.11 * fade(.9, 6.5, d) + spur * (1.24 + 2.4 * side)
    relief[a] = relief[a] / mass[a] + height
    mass[a] = fade(radius - 1, crest, d)
  }
  return mass
}
const weight = gradeValley()

function sample(field, i, u, v) {
  return mix(mix(field[i], field[i + 1], u), mix(field[i + nx], field[i + nx + 1], u), v)
}

export function valleyFloor(x, z, base, trail) {
  const h = headland(x, z, base)
  if (x <= 15.7 || x >= x0 + nx - 1 || z <= z0 || z >= z0 + nz - 1) return h
  const X = floor(x), Z = floor(z), i = (Z - z0) * nx + X - x0
  const w = sample(weight, i, x - X, z - Z)
  if (!w) return h
  const foot = fade(15.7, 21.8, x) * fade(8, 19, z)
  if (!foot) return h
  const surface = sample(relief, i, x - X, z - Z)
  const folds = .064 * sin(.93 * x + .45 * z) + .049 * sin(1.36 * z - .54 * x)
  const raise = surface + folds - h
  if (raise < -.32) return h
  // Preserve the trail grade and higher shoulders. Blend the intersection
  // with the natural slope over a few decimetres to avoid a hard crease.
  const path = trail(x, z)
  const gain = raise > .32 ? raise : (raise + .32) ** 2 / 1.28
  return h + gain * w * foot * (path ? fade(1.7, 5.1, path.distance) : 1)
}
