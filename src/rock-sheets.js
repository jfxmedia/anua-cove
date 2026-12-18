import * as T from 'three'
import { land, rng, smooth } from './coast.js'
import { impactLoad, surfaceRise } from './rock-contact.js'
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
  const world = new Float32Array(points.count * 3)
  for (let j = 0; j < points.count; j++) {
    v.fromBufferAttribute(points, j).applyMatrix4(matrix)
    v.toArray(world, 3 * j)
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
  // Reuse one vertex buffer for all faces of this instance.
  const projected = new Float32Array(points.count * 3)
  for (const f of faces) {
    if (!f) continue
    const floor = land(f.x, f.z)
    if (floor < datum + 0.31 && f.y > floor - 0.08) {
      sites.push({ ...f, floor, profile: rockProfile(f, world, geometry.index?.array, projected) })
    }
  }
}

// Cache narrow vertical profiles during the static survey. A missing ray at the
// crown ends the film instead of bridging empty space or a distant fold.
const pitch = 0.055
export const levels = 29
// Rasterize the nearest triangle along the face normal. This is the same
// parallel projection as 135 horizontal raycasts, with no query at impact.
export function rockProfile(a, world, index, p = new Float32Array(world.length)) {
  const offsets = new Float32Array((strips + 1) * levels).fill(-Infinity)
  for (let k = 0; k < world.length; k += 3) {
    const x = world[k] - a.x,
      z = world[k + 2] - a.z
    p[k] = (z * a.nx - x * a.nz) / pitch + strips / 2
    p[k + 1] = (world[k + 1] - a.y) / pitch + 5
    p[k + 2] = x * a.nx + z * a.nz
  }
  const n = index?.length ?? world.length / 3
  for (let k = 0; k < n; k += 3) {
    const v = 3 * (index ? index[k] : k)
    const b = 3 * (index ? index[k + 1] : k + 1)
    const c = 3 * (index ? index[k + 2] : k + 2)
    const x = p[v],
      y = p[v + 1]
    const left = Math.max(0, Math.ceil(Math.min(x, p[b], p[c])))
    const right = Math.min(strips, Math.max(x, p[b], p[c]))
    if (left > right) continue
    const low = Math.max(0, Math.ceil(Math.min(y, p[b + 1], p[c + 1])))
    const high = Math.min(levels - 1, Math.max(y, p[b + 1], p[c + 1]))
    if (low > high) continue
    const bx = p[b] - x,
      by = p[b + 1] - y,
      cx = p[c] - x,
      cy = p[c + 1] - y
    const det = bx * cy - by * cx
    if (Math.abs(det) < 1e-8) continue
    for (let i = left; i <= right; i++)
      for (let j = low; j <= high; j++) {
        const u = ((i - x) * cy - (j - y) * cx) / det
        const w = ((j - y) * bx - (i - x) * by) / det
        if (u < -1e-6 || w < -1e-6 || u + w > 1.000001) continue
        const d = (1 - u - w) * p[v + 2] + u * p[b + 2] + w * p[c + 2]
        const at = i * levels + j
        if (d >= -0.54 && d <= 0.48 && d > offsets[at]) offsets[at] = d
      }
  }
  return offsets
}

function faceOffset(a, i, y) {
  const h = (y - a.y) / pitch + 5
  if (h < 0 || h >= levels - 1) return -Infinity
  const j = Math.floor(h)
  const k = i * levels + j
  const lo = a.profile[k],
    hi = a.profile[k + 1]
  if (!(Math.abs(hi - lo) < 0.14)) return -Infinity
  return lo + (hi - lo) * (h - j)
}

// Lagrangian edge particles in the sheet's moving frame. Each particle
// owns its height and vertical velocity. Neighbour tension resists tears,
// while the root follows the local surface and the width follows the jet.
function rimParticles(phase, columns) {
  const rim = new Float32Array(3 * (columns + 1))
  for (let i = 0; i <= columns; i++) {
    const side = (2 * i) / columns - 1
    rim[i * 3 + 2] = 1 + 0.12 * Math.sin(phase + 2.3 * i) - 0.12 * side * side
  }
  return rim
}

function advanceRim(f, dt) {
  const r = f.rim
  const impulse = f.lift - f.applied
  f.applied = f.lift
  // Bound integration even on a skipped frame. Expired sheets are
  // already culled, so there is never more than one short arc to solve.
  const steps = Math.ceil(dt * 90)
  const h = dt / steps
  for (let n = 0; n < steps; n++) {
    for (let k = 0; k < r.length; k += 3) {
      const left = k ? r[k - 3] : r[k]
      const right = k + 3 < r.length ? r[k + 3] : r[k]
      if (!n) r[k + 1] += impulse * r[k + 2]
      r[k + 1] += h * (74 * (left + right - 2 * r[k]) - 9.81)
    }
    for (let k = 0; k < r.length; k += 3) {
      r[k] = Math.max(0, r[k] + h * (r[k + 1] + 4.905 * h))
    }
  }
}

// Only the leading part can supply more upward momentum. Once the rim
// clears a real ledge, let it peel off and turn outward. Never switch
// back and forth between attached and invisible on a ragged scan.
function climb(f, shore, t, onFan) {
  const a = f.wall
  const dt = f.age - f.elapsed
  if (dt <= 0) return
  f.elapsed = f.age
  f.base = Math.max(a.floor, shore.level(f.x, f.z, t))
  const speed = -(shore.velocityX[a.i] * f.nx + shore.velocityZ[a.i] * f.nz)
  if (f.age < 0.16 && speed > f.peak && f.base > a.floor + 0.003) {
    const wet = smooth(0.003, 0.035, f.base - a.floor)
    const lift = Math.min(2.35, speed * (1.35 + 0.58 * a.steep)) * Math.sqrt(wet)
    if (lift > f.lift) {
      f.vy += lift - f.lift
      f.lift = lift
      f.peak = speed
      f.fade = Math.max(f.fade, f.distance * Math.sqrt(wet * smooth(0.21, 0.94, speed)))
    }
  }
  advanceRim(f, dt)
  f.height = Math.max(0, f.height + dt * (f.vy - 4.905 * dt))
  f.vy -= 9.81 * dt
  // Shed beads from the moving lip, after it has cleared the crest.
  // A second burst from the original impact point would be underwater.
  const rim = f.base + f.height
  const contact = faceOffset(a, strips / 2, rim)
  const d = Number.isFinite(contact)
    ? contact
    : f.edge[strips] + 0.26 * Math.max(0, rim - f.edge[strips + 1])
  if (!f.burst && f.lift > 1.12 && f.vy < 0.5 * f.lift && f.height > 0.035 && Number.isFinite(d)) {
    f.burst = true
    const out = d + 0.02 + 0.17 * f.height
    onFan?.({
      ...f,
      t,
      x: a.x + out * a.nx,
      y: rim,
      z: a.z + out * a.nz,
      lift: 0.68 * f.lift,
      width: 0.1,
      spread: 0.29 * f.lift,
      vx: f.vx + 0.23 * f.nx,
      vz: f.vz + 0.23 * f.nz,
    })
  }
  if (f.vy <= 0 && !f.wetted && Number.isFinite(contact)) {
    f.wetted = true
    shore.contact.splash(a.x + d * a.nx, rim, a.z + d * a.nz, 0.012 * f.fade)
  }
  if (f.vy < 0 && f.height <= 0) {
    if (f.base > a.floor + 0.003) shore.bubbles(f.x, f.z, 0.21 * f.fade)
    f.life = 0
  }
}

function writeClimb(f, pos, film, count, rows) {
  const a = f.wall
  const drain = smooth(0, f.lift, -f.vy)
  const slip = (f.vz * f.nx - f.vx * f.nz) * f.age * 0.15
  const spread = 0.13 + 0.09 * smooth(0, 0.12, f.age) * (0.55 + 0.45 * f.fade)
  for (let i = 0; i <= strips; i++) {
    const side = (i - strips / 2) * pitch
    const across = (side - slip) / spread
    const finger = 0.5 + 0.5 * Math.sin(f.phase + 2.3 * i)
    const envelope = 1 - smooth(0.23, 1, Math.abs(across))
    const top = f.rim[i * 3] * Math.sqrt(envelope)
    const strength = f.fade * envelope * smooth(0, 0.025, top) * (1 - drain * (0.82 - 0.45 * finger))
    // Above the last connected rock sample the sheet turns back into
    // free water. The takeoff point is fixed for the life of this rib.
    const marker = 2 * i
    const crown = f.edge[marker + 1]
    for (let j = 0; j < rows; j++) {
      const s = j / (rows - 1)
      const y = f.base - 0.009 * (1 - s) + s * top
      const d = faceOffset(a, i, y)
      const attached = y <= crown && Number.isFinite(d)
      const offset = attached ? d : f.edge[marker] + Math.max(0, y - crown) * (0.16 + 0.21 * finger)
      // A thick foot and a curling, aerated lip separated by clear film.
      const off = offset + 0.016 + top * (0.32 * (1 - s) ** 3 + 0.17 * s ** 5)
      const x = a.x + f.nx * off - f.nz * side
      const z = a.z + f.nz * off + f.nx * side
      const alpha = strength * (1 - smooth(0.87, 1, s)) * (attached ? 1 : 0.82)
      const k = (count * 2 + i * 2) * rows + j
      if (i < strips) {
        pos.setXYZ(k, x, y, z)
        film.setXYZ(k, s, alpha, 6 + side)
      }
      if (i > 0) {
        pos.setXYZ(k - rows, x, y, z)
        film.setXYZ(k - rows, s, alpha, 6 + side)
      }
    }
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
  }
  const near = nearbySources(sites, 7, (a) => {
    a.loaded = false
  })
  const fans = []
  const jets = []
  let random, last
  function reset() {
    fans.length = jets.length = 0
    last = -Infinity
    random = rng(14368)
    for (const a of sites) {
      a.until = -Infinity
      a.loaded = false
    }
  }
  reset()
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
  function crossing({ x, y, z, t, nx, nz, along = 0, up = 0, drift = 0, power, wall }) {
    if (shore.last < last) reset()
    if (wall || power < 0.1) return
    advance(jets, t)
    if (jets.length >= maxJets) return
    const speed = Math.sqrt(Math.min(1, power))
    const phase = 13 * x + 7 * z + 11 * t
    for (let side = -1; side <= 1; side += 2) {
      const lift = up + speed * (1.11 + 0.11 * side * Math.sin(phase))
      const normal = drift + side * speed * 0.48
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
        life: (2 * lift) / 9.81 + 0.018,
        age: 0,
        phase: phase + side,
        rim: rimParticles(phase + side, jetStrips),
        elapsed: 0,
        applied: 0,
        base: y,
      })
    }
  }
  function step(t, p, emit, onFan) {
    if (shore.last < last) reset()
    advance(fans, t)
    for (const f of fans) if (f.wall) climb(f, shore, t, onFan)
    advance(jets, t)
    for (const f of jets) {
      const dt = f.age - f.elapsed
      if (dt <= 0) continue
      f.elapsed = f.age
      advanceRim(f, dt)
      const x = f.x + f.vx * f.age,
        z = f.z + f.vz * f.age
      f.base = shore.level(x, z, t)
      if (!f.returned && f.age >= (f.lift / 9.81) * 1.55) {
        f.returned = true
        shore.bubbles(x, z, 0.15 * f.fade)
      }
    }
    if (shore.last === last) return
    last = shore.last
    for (const a of near(p)) {
      if (a.i < 0) continue
      // A long rising face only strikes once. Rearm during the lull,
      // even if the previous sheet is still draining or the pool is full.
      const rise = surfaceRise(shore.contact.signal, a.i)
      if (rise < 0.018) {
        a.loaded = false
        continue
      }
      if (a.loaded || t < a.until || fans.length >= maxFans) continue
      const load = impactLoad(rise)
      if (!load) continue
      const r2 = (a.x - p.x) ** 2 + (a.z - p.z) ** 2
      if (r2 > 49) continue
      const u = shore.velocityX[a.i],
        v = shore.velocityZ[a.i]
      const speed = a.radius ? Math.hypot(u, v) : -(u * a.nx + v * a.nz)
      if (speed < (a.profile ? 0.26 : 0.46)) continue
      const nx = a.radius ? -u / speed : a.nx,
        nz = a.radius ? -v / speed : a.nz
      const radius = a.radius || 0.035
      let x = a.x + radius * nx,
        z = a.z + radius * nz
      const surface = shore.level(x, z, t)
      const depth = surface - a.floor
      if (depth < 0.003 || (!a.radius && Math.abs(surface - a.y) > 0.21)) continue
      if (a.profile) {
        const d = faceOffset(a, strips / 2, surface)
        if (!Number.isFinite(d)) continue
        x = a.x + (d + 0.025) * nx
        z = a.z + (d + 0.025) * nz
      }
      const clearance = a.radius ? a.top - surface : Infinity
      if (a.radius && clearance < -Math.min(0.024, radius)) continue
      const steep = a.radius ? 0 : (a.steep ?? 1)
      const power =
        load *
        (a.profile ? smooth(0.21, 0.94, speed) : smooth(0.44, 1.28, speed)) *
        smooth(0.003, 0.029, depth)
      const fade = (1 - smooth(25, 49, r2)) * Math.sqrt(power)
      if (fade < 0.09 || fans.some((f) => (x - f.x) ** 2 + (z - f.z) ** 2 < 0.065)) continue
      // Gravity limits the head the jet can clear. Low crowns spill
      // forward, a steep face sends the burst back out and alongshore.
      const lift = Math.min(2.07, speed * Math.sqrt(load) * (0.85 + 0.29 * random() + 0.62 * steep * fade))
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
      if (a.profile) {
        fan.life = 0.55
        Object.assign(fan, {
          wall: a,
          rim: rimParticles(fan.phase, strips),
          applied: 0,
          edge: new Float32Array(2 * (strips + 1)),
          lastFace: (x - a.x) * nx + (z - a.z) * nz - 0.025,
          base: surface,
          height: 0,
          vy: lift,
          peak: speed,
          elapsed: 0,
          distance: 1 - smooth(25, 49, r2),
          burst: false,
        })
        for (let j = 0; j <= strips; j++) {
          let offset = faceOffset(a, j, surface)
          let crown = surface
          if (Number.isFinite(offset)) {
            const first = Math.floor((surface - a.y) / pitch) + 6
            for (let row = first; row < levels; row++) {
              const next = a.profile[j * levels + row]
              if (!(Math.abs(next - offset) < 0.14)) break
              crown = a.y + (row - 5) * pitch
              offset = next
            }
          }
          fan.edge[2 * j] = Number.isFinite(offset) ? offset : fan.lastFace
          fan.edge[2 * j + 1] = crown
        }
      }
      fans.push(fan)
      a.loaded = true
      onFan?.(fan)
      a.until = t + fan.life + 0.12 + 0.24 * random()
      shore.bubbles(x, z, 0.34 * power)
      if (!a.profile)
        shore.contact.splash(
          a.x,
          surface + Math.min(clearance, (lift * lift) / 19.62),
          a.z,
          0.012 * power,
        )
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
      if (f.wall) {
        writeClimb(f, pos, film, count, rows)
        count += columns
        continue
      }
      for (let i = 0; i <= columns; i++) {
        const across = (2 * i) / columns - 1
        const finger = 0.5 + 0.5 * Math.sin(f.phase + i * 2.3)
        const lift = f.lift * (0.88 - 0.17 * across * across + 0.23 * finger)
        const delay = Math.abs(across) * (0.016 + 0.011 * Math.sin(f.phase + i * 3.8))
        const breakup = smooth(0.21, 0.69, f.age / f.life)
        const strength = f.fade * (1 - across ** 4) * (1 - smooth(0.5, 1, f.age / f.life))
        for (let j = 0; j < rows; j++) {
          const s = j / (rows - 1)
          const age = f.rim ? f.age * s : Math.max(0, f.age - f.duration * (1 - s) - delay)
          const side = across * (f.width + f.spread * age)
          const x = f.x + f.vx * age - f.nz * side,
            z = f.z + f.vz * age + f.nx * side
          const y = f.rim
            ? f.base + s * f.rim[3 * i] - 0.007 * (1 - s)
            : f.y + age * (lift - 4.905 * age)
          const alpha =
            strength *
            smooth(0, 0.013, age) *
            (1 - smooth(0.83, 1, s)) *
            (1 - breakup * (1 - finger ** 2))
          const index = (count * 2 + i * 2) * rows + j
          if (i < columns) {
            pos.setXYZ(index, x, y, z)
            film.setXYZ(index, s, alpha, f.rim ? 7 + across * f.width : 3 + across)
          }
          if (i > 0) {
            pos.setXYZ(index - rows, x, y, z)
            film.setXYZ(index - rows, s, alpha, f.rim ? 7 + across * f.width : 3 + across)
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
