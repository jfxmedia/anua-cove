import * as T from 'three'
import { land, rng, smooth } from './coast.js'
import { nearbySources, surveyIndex } from './shore-pages.js'
import { head, channelWeight } from './spring-layout.js'

export const strips = 8
const maxFans = 12
export const fanStrips = maxFans * strips
// Two short jets per collision share the draw with the rock fans, with
// independent space so a busy shore cannot crowd out a rock impact.
const jetStrips = 4
const maxJets = 8
export const crossingStrips = maxJets * jetStrips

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
  const normals = geometry.attributes.normal
  const normalMatrix = new T.Matrix3().getNormalMatrix(matrix)
  const normal = new T.Vector3()
  for (let j = 0; j < points.count; j++) {
    v.fromBufferAttribute(points, j).applyMatrix4(matrix)
    const dy = Math.abs(v.y - datum - 0.045)
    if (dy > 0.27) continue
    const dx = v.x - x,
      dz = v.z - z
    const k = Math.floor((Math.atan2(dz, dx) / (2 * Math.PI) + 0.5) * bins) % bins
    const r = Math.hypot(dx, dz)
    if (r < 0.03) continue
    // A radial normal misreads a glancing blow on an elongated rock.
    // Measure the face after instance scaling, rejecting inward folds.
    if (normals) normal.fromBufferAttribute(normals, j).applyNormalMatrix(normalMatrix)
    else normal.set(dx / r, 0, dz / r)
    const horizontal = Math.hypot(normal.x, normal.z)
    if (horizontal < 0.38 || normal.x * dx + normal.z * dz < 0.22 * horizontal * r) continue
    const steep = 1 - smooth(0.17, 0.84, Math.abs(normal.y))
    const score = r - 1.7 * dy + 0.062 * steep
    if (faces[k]?.score >= score) continue
    faces[k] = {
      x: v.x,
      z: v.z,
      y: v.y,
      nx: normal.x / horizontal,
      nz: normal.z / horizontal,
      steep,
      score,
    }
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
  const jets = []
  let random = rng(14368),
    last = -Infinity
  function reset() {
    fans.length = jets.length = 0
    last = -Infinity
    random = rng(14368)
    for (const a of sites) a.until = -Infinity
  }
  function advance(list, t) {
    for (let k = list.length - 1; k >= 0; k--) {
      const f = list[k]
      f.age = t - f.t
      if (f.age >= f.life || f.age < 0) list.splice(k, 1)
    }
  }
  // Compression ejects a film either side of the seam. The tangential
  // velocity passes through both jets. Use the same launch energy as the
  // spray, with a lower ballistic apex for the coherent water underneath.
  function crossing({ x, y, z, t, nx, nz, along = 0, up = 0, power, wall }) {
    if (shore.last < last) reset()
    if (wall || power < 0.1) return
    advance(jets, t)
    if (jets.length >= maxJets) return
    const speed = Math.sqrt(Math.min(1, power))
    const phase = 13 * x + 7 * z + 11 * t
    for (let side = -1; side <= 1; side += 2) {
      const lift = up + speed * (1.11 + 0.11 * side * Math.sin(phase))
      const normal = side * speed * 0.48
      const duration = 0.026 + 0.045 * speed
      jets.push({
        x,
        y,
        z,
        t,
        nx,
        nz,
        vx: normal * nx - along * nz,
        vz: normal * nz + along * nx,
        lift,
        width: 0.044 + 0.078 * speed,
        spread: 0.38 * speed,
        fade: speed,
        life: (1.47 * lift) / 9.81 + duration,
        duration,
        age: 0,
        phase: phase + side,
      })
    }
  }
  function step(t, p, emit, onFan) {
    if (shore.last < last) reset()
    advance(fans, t)
    advance(jets, t)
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
      const steep = a.radius ? 0 : (a.steep ?? 1)
      const power = smooth(0.44, 1.28, speed) * smooth(0.003, 0.029, depth)
      const fade = (1 - smooth(25, 49, r2)) * Math.sqrt(power)
      if (fade < 0.09 || fans.some((f) => (x - f.x) ** 2 + (z - f.z) ** 2 < 0.065)) continue
      // Gravity limits the head the jet can clear. Low crowns spill
      // forward, a steep face sends the burst back out and alongshore.
      const lift = Math.min(2.07, speed * (0.85 + 0.29 * random() + 0.62 * steep * fade))
      const over = clearance < (lift * lift) / 19.62
      const normal = speed * (over ? -0.67 : 0.33 - 0.23 * steep)
      const tangent = 0.44 * (v * nx - u * nz) + (random() - 0.5) * speed * 0.25
      const vx = normal * nx - tangent * nz,
        vz = normal * nz + tangent * nx
      const width = Math.min(0.085, a.radius || 0.068) * (0.72 + 0.28 * fade)
      const spread = speed * (0.18 + 0.18 * random())
      const y = surface + 0.003
      const duration = 0.078 - 0.027 * steep
      const life = ((2 - 0.72 * steep) * lift) / 9.81 + duration
      const fan = {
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
        duration,
        age: 0,
        phase: 6.28 * random(),
      }
      fans.push(fan)
      onFan?.(fan)
      a.until = t + life + 0.12 + 0.24 * random()
      shore.bubbles(x, z, 0.34 * power)
      shore.contact.splash(a.x, surface + Math.min(clearance, (lift * lift) / 19.62), a.z, 0.012 * power)
      for (let k = 0; k < Math.ceil((11 + 6 * steep) * fade); k++) {
        const side = (random() - 0.5) * 2.9 * spread
        const offset = (0.58 * width * side) / spread
        // Part of the thin jet lands back against the face. The rest
        // clears the lip or scatters back into the water.
        const scatter = steep * speed * (random() - 0.53) * 0.82
        emit({
          x: x - offset * nz,
          y,
          z: z + offset * nx,
          t,
          vx: vx - side * nz + scatter * nx,
          vz: vz + side * nx + scatter * nz,
          vy: lift * (0.71 + 0.62 * random()),
          r: 0.0014 + 0.0036 * random(),
          natural: true,
        })
      }
    }
  }

  // The narrow tongues separate near the apex. Only the droplets
  // continue their full arcs on steep faces, with no long mesh tail.
  function writeFans(pos, film, count, rows, list, columns) {
    for (const f of list) {
      for (let i = 0; i <= columns; i++) {
        const across = (2 * i) / columns - 1
        const finger = 0.5 + 0.5 * Math.sin(f.phase + i * 2.3)
        const lift = f.lift * (0.88 - 0.17 * across * across + 0.23 * finger)
        const delay = Math.abs(across) * (0.016 + 0.011 * Math.sin(f.phase + i * 3.8))
        const breakup = smooth(0.21, 0.69, f.age / f.life)
        const strength = f.fade * (1 - across ** 4) * (1 - smooth(0.5, 1, f.age / f.life))
        for (let j = 0; j < rows; j++) {
          const s = j / (rows - 1)
          const age = Math.max(0, f.age - f.duration * (1 - s) - delay)
          const side = across * (f.width + f.spread * age)
          const x = f.x + f.vx * age - f.nz * side,
            z = f.z + f.vz * age + f.nx * side
          const y = f.y + age * (lift - 4.905 * age)
          const alpha =
            strength *
            smooth(0, 0.013, age) *
            (1 - smooth(0.83, 1, s)) *
            (1 - breakup * (1 - finger ** 2))
          const index = (count * 2 + i * 2) * rows + j
          if (i < columns) {
            pos.setXYZ(index, x, y, z)
            film.setXYZ(index, s, alpha, 3 + across)
          }
          if (i > 0) {
            pos.setXYZ(index - rows, x, y, z)
            film.setXYZ(index - rows, s, alpha, 3 + across)
          }
        }
      }
      count += columns
    }
    return count
  }
  function write(pos, film, count, rows) {
    count = writeFans(pos, film, count, rows, fans, strips)
    return writeFans(pos, film, count, rows, jets, jetStrips)
  }
  return { step, crossing, write, reset, fans }
}
