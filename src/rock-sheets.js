import * as T from 'three'
import { land, rng, smooth } from './coast.js'
import { nearbySources, surveyIndex } from './shore-pages.js'
import { head, channelWeight } from './spring-layout.js'

const strips = 4
const maxFans = 12
export const fanStrips = maxFans * strips

// Keep the little stones that fall between cells on the rock survey.
// Larger faces get spaced probes on the transformed scan near tide height.
export function rockSites(sites, geometry, matrix) {
  const m = matrix.elements,
    x = m[12],
    z = m[14]
  const datum = head(z) * channelWeight(x, z)
  const size = Math.hypot(m[8], m[10])
  if (m[13] > datum + 0.36 || m[13] + geometry.boundingBox.max.y * m[5] < datum - 0.23) return
  const v = new T.Vector3()
  const points = geometry.attributes.position
  if (size < 0.61) {
    let top = -Infinity
    for (let j = 0; j < points.count; j++) {
      v.fromBufferAttribute(points, j).applyMatrix4(matrix)
      top = Math.max(v.y, top)
    }
    const floor = land(x, z)
    if (top > floor + 0.004) sites.push({ x, z, top, floor, radius: size * 0.26 })
    return
  }
  const bins = Math.ceil(8 * size)
  const faces = new Array(bins)
  for (let j = 0; j < points.count; j++) {
    v.fromBufferAttribute(points, j).applyMatrix4(matrix)
    const dy = Math.abs(v.y - datum - 0.045)
    if (dy > 0.27) continue
    const dx = v.x - x,
      dz = v.z - z
    const k = Math.floor((Math.atan2(dz, dx) / (2 * Math.PI) + 0.5) * bins) % bins
    const r = Math.hypot(dx, dz)
    const score = r - 1.7 * dy
    if (r < 0.03 || faces[k]?.score >= score) continue
    faces[k] = { x: v.x, z: v.z, y: v.y, nx: dx / r, nz: dz / r, score }
  }
  for (const f of faces) {
    if (!f) continue
    const floor = land(f.x, f.z)
    if (floor < datum + 0.31 && f.y > floor - 0.08) sites.push({ ...f, floor })
  }
}

// Sample incoming momentum just outside the region that already turns
// the current along the wall. A glancing current cannot climb a high face.
export function rockSheets(shore) {
  const sites = shore.rocks.impacts
  const index = (x, z) => surveyIndex(x, z, shore.w, shore.pages)
  for (const a of sites) {
    const offset = a.radius ? 0 : 0.23
    a.i = index(a.x + offset * (a.nx || 0), a.z + offset * (a.nz || 0))
    a.until = -Infinity
  }
  const near = nearbySources(sites, 7)
  const fans = []
  let random = rng(14368),
    last = -Infinity
  function reset() {
    fans.length = 0
    last = -Infinity
    random = rng(14368)
    for (const a of sites) a.until = -Infinity
  }
  function step(t, p, emit) {
    if (shore.last < last) reset()
    for (let k = fans.length - 1; k >= 0; k--) {
      const f = fans[k]
      f.age = t - f.t
      if (f.age >= f.life) fans.splice(k, 1)
    }
    if (shore.last === last) return
    last = shore.last
    for (const a of near(p)) {
      if (fans.length >= maxFans) break
      const r2 = (a.x - p.x) ** 2 + (a.z - p.z) ** 2
      if (t < a.until || a.i < 0 || r2 > 49) continue
      const u = shore.velocityX[a.i],
        v = shore.velocityZ[a.i]
      const speed = a.radius ? Math.hypot(u, v) : -(u * a.nx + v * a.nz)
      if (speed < 0.46) continue
      const nx = a.radius ? -u / speed : a.nx,
        nz = a.radius ? -v / speed : a.nz
      const radius = a.radius || 0.035
      const x = a.x + radius * nx,
        z = a.z + radius * nz
      const surface = shore.level(x, z, t)
      const depth = surface - a.floor
      if (depth < 0.003 || (!a.radius && Math.abs(surface - a.y) > 0.21)) continue
      const clearance = a.radius ? a.top - surface : Infinity
      if (a.radius && clearance < -Math.min(0.024, radius)) continue
      const power = smooth(0.44, 1.37, speed) * smooth(0.003, 0.029, depth)
      const fade = (1 - smooth(25, 49, r2)) * Math.sqrt(power)
      if (fade < 0.09 || fans.some((f) => (x - f.x) ** 2 + (z - f.z) ** 2 < 0.065)) continue
      // Gravity limits the head the jet can clear. Low crowns spill
      // forward, a steep face sends the burst back out and alongshore.
      const lift = Math.min(1.94, speed * (0.85 + 0.29 * random()))
      const over = clearance < (lift * lift) / 19.62
      const normal = speed * (over ? -0.67 : 0.33)
      const tangent = 0.52 * (v * nx - u * nz) + (random() - 0.5) * speed * 0.36
      const vx = normal * nx - tangent * nz,
        vz = normal * nz + tangent * nx
      const width = Math.min(0.085, a.radius || 0.076)
      const spread = speed * (0.24 + 0.25 * random())
      const y = surface + 0.003
      const life = (2 * lift) / 9.81 + 0.092
      fans.push({
        x,
        y,
        z,
        t,
        nx,
        nz,
        vx,
        vz,
        lift,
        spread,
        width,
        fade,
        life,
        age: 0,
        phase: 6.28 * random(),
      })
      a.until = t + life + 0.12 + 0.24 * random()
      shore.bubbles(x, z, 0.34 * power)
      shore.contact.splash(a.x, surface + Math.min(clearance, (lift * lift) / 19.62), a.z, 0.012 * power)
      for (let k = 0; k < Math.ceil(11 * fade); k++) {
        const side = (random() - 0.5) * 2.9 * spread
        const offset = (0.58 * width * side) / spread
        emit({
          x: x - offset * nz,
          y,
          z: z + offset * nx,
          t,
          vx: vx - side * nz,
          vz: vz + side * nx,
          vy: lift * (0.64 + 0.91 * random()),
          r: 0.0017 + 0.0047 * random(),
          natural: true,
        })
      }
    }
  }

  // Four connected strips in the existing spilling-crest draw. Each row
  // leaves the rock slightly later, stretches, and falls back under gravity.
  function write(pos, film, count, rows) {
    for (const f of fans) {
      for (let i = 0; i <= strips; i++) {
        const across = (2 * i) / strips - 1
        const lift = f.lift * (1 - 0.25 * across * across + 0.09 * Math.sin(f.phase + i * 2.3))
        const delay = Math.abs(across) * (0.022 + 0.014 * Math.sin(f.phase + i * 3.8))
        const strength = f.fade * (1 - across ** 4) * (1 - smooth(f.life * 0.62, f.life, f.age))
        for (let j = 0; j < rows; j++) {
          const s = j / (rows - 1)
          const age = Math.max(0, f.age - 0.092 * (1 - s) - delay)
          const side = across * (f.width + f.spread * age)
          const x = f.x + f.vx * age - f.nz * side,
            z = f.z + f.vz * age + f.nx * side
          const y = f.y + age * (lift - 4.905 * age)
          const alpha = strength * smooth(0, 0.022, age) * (1 - smooth(0.83, 1, s))
          const index = (count * 2 + i * 2) * rows + j
          if (i < strips) {
            pos.setXYZ(index, x, y, z)
            film.setXYZ(index, s, alpha, 3 + across)
          }
          if (i > 0) {
            pos.setXYZ(index - rows, x, y, z)
            film.setXYZ(index - rows, s, alpha, 3 + across)
          }
        }
      }
      count += strips
    }
    return count
  }
  return { step, write, reset, fans }
}
