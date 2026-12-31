import { land, smooth } from './coast.js'
import { surfaceRise } from './rock-contact.js'
import { fixedTide } from './surf.js'

// A row samples the flux across a strip of wall during a shore update.
// Adjacent parcels carry a common film until it tears. These are limits
// on active geometry, independent of the duration of the incoming wave.
export const sheetRows = 15
export const webLimit = 32
const g = 9.81,
  rho = 1025,
  tension = 0.073
const distance = (p, q) => Math.sqrt((p.x - q.x) ** 2 + (p.y - q.y) ** 2 + (p.z - q.z) ** 2)

// Estimate the fast surface fraction of the incident flux. The rest
// stays in the depth solver. A glancing current does no normal work.
// The Weber threshold and partition are subgrid approximations.
function supply(speed, rise, depth) {
  if (speed <= 0 || rise <= 0 || depth <= 0.003) return 0
  const skin = Math.min(0.005, depth * 0.09)
  const weber = (rho * speed * speed * skin) / tension
  return skin * speed * smooth(28, 64, weber) * smooth(0.035, 0.16, rise)
}

export function rockWebs(shore, strips, pitch, index, faceOffset, deposit) {
  const webs = [],
    sources = []
  let remaining = 0
  const width = strips + 1
  const slot = () => ({ rows: 0, points: Array.from({ length: sheetRows * width }, () => ({})) })
  function feed(wall, t, dt, rise) {
    const { x, z, nx, nz, i } = wall
    const u = shore.velocityX[i],
      v = shore.velocityZ[i]
    const speed = -(u * nx + v * nz)

    const base = shore.level(x, z, t)
    const depth = base - wall.floor
    if (!supply(speed, rise, depth) || Math.abs(base - wall.y) > 0.21) return
    let web = webs.find((w) => w.rows && w.rows < sheetRows && w.wall === wall)
    if (!web) {
      // Do not count the same wave twice where two face scans overlap.
      if (
        webs.some(
          (w) =>
            w.rows &&
            w.wall !== wall &&
            (w.wall.x - x) ** 2 + (w.wall.z - z) ** 2 < (0.75 * pitch * strips) ** 2,
        )
      )
        return
      web = webs.find((w) => !w.rows)
      if (!web) {
        if (webs.length === webLimit) return
        web = slot()
        webs.push(web)
      }
      web.wall = wall
    }
    const start = web.rows * width
    let fed = false
    for (let k = 0; k < width; k++) {
      const p = web.points[start + k]
      const side = (k - strips / 2) * pitch
      const bx = x - nz * side,
        bz = z + nx * side
      const probe = index(bx + 0.23 * nx, bz + 0.23 * nz)
      const level = shore.level(bx, bz, t)
      p.volume = 0
      p.offshore = null
      p.x = bx
      p.y = level
      p.z = bz
      if (probe < 0) continue
      const du = shore.velocityX[probe],
        dv = shore.velocityZ[probe]
      const inward = -(du * nx + dv * nz)
      const rate = surfaceRise(shore.contact.signal, probe)
      const flux = supply(inward, rate, level - wall.floor)
      const foot = faceOffset(wall, k, level)
      if (!flux || !Number.isFinite(foot)) continue
      // Follow the connected face until the last measured lip. Its
      // recession and the incoming tangent determine the lateral flow.
      let crown = level,
        edge = foot
      for (let h = level + pitch; ; h += pitch) {
        const d = faceOffset(wall, k, h)
        if (!(Math.abs(d - edge) < 0.14)) break
        edge = d
        crown = h
      }
      const lean = (edge - foot) / Math.max(pitch, crown - level)
      // Redirect a fraction of the normal energy flux into the much
      // thinner jet. Limit the head by the water available at this rib.
      const focus = Math.min(10, (0.22 * inward * (level - wall.floor)) / flux)
      const energy = (focus * (inward * inward + rate * rate)) / (1 + lean * lean)
      const excess = energy - 2 * g * (crown - level)
      const tangent = dv * nx - du * nz
      // Partition the available squared speed once between the rising
      // jet and the spill. Reserve the head to get over the crown.
      const normal =
        excess > 0
          ? -Math.min(1.8 * inward, 0.7 * Math.sqrt(excess))
          : Math.min(inward * 0.48, 0.5 * Math.sqrt(energy))
      const up = Math.sqrt(energy - normal * normal)
      const prev = web.points[start + k - width]
      p.x = bx + nx * (foot + 0.022)
      p.z = bz + nz * (foot + 0.022)
      p.y = level
      p.vx = nx * normal - nz * tangent
      p.vz = nz * normal + nx * tangent
      p.vy = up
      p.crown = crown
      p.volume = flux * dt * pitch
      p.area = pitch * up * dt
      p.link = !!(prev?.volume && !prev.hit && Math.abs(prev.tick - (t - dt)) < 1e-6)
      p.hit = 0
      p.tick = t
      p.torn = false
      p.mass = p.volume * rho
      p.air = smooth(0, 0.003, flux)
      fed = true
    }
    if (fed) {
      web.rows++
    }
  }

  function move(p, w, h, t) {
    const { nx, nz } = w.wall
    const normal = p.vx * nx + p.vz * nz
    // Redirect onto the top only after clearing this rib of the scan.
    const blocked = normal < 0 && p.y < p.crown && p.vy > 0 ? normal : 0
    const last = p.y
    p.x += (p.vx - blocked * nx) * h
    p.z += (p.vz - blocked * nz) * h
    p.y += h * (p.vy - 0.5 * g * h)
    p.vy -= g * h
    if (p.vy > 0) return
    const stone = shore.rocks.at(p.x, p.z)
    const water = shore.level(p.x, p.z, t)
    const rock = stone && stone[1] > water && last >= stone[0]
    const floor = rock ? stone[1] : land(p.x, p.z)
    if (p.y > Math.max(water, floor)) return
    const radius = Math.cbrt((0.75 * p.volume) / Math.PI)
    if (rock) {
      p.hit = 1
      p.y = Math.min(floor, last)
      shore.contact.splash(p.x, p.y, p.z, radius)
    } else if (floor > water) {
      p.hit = 1
      p.y = floor
      deposit?.(p.x, p.z, radius, t)
    } else {
      p.hit = 2
      p.y = water
      shore.bubbles(p.x, p.z, Math.min(0.14, 4 * radius * Math.abs(p.vy)))
    }
  }

  // Extension thins the film. Compare separation speed to the
  // Taylor-Culick retraction speed of a sheet with two free surfaces.
  function stretch(p, q, h, time, emit) {
    const span = distance(p, q)
    if (span <= pitch) return
    const vx = q.vx - p.vx,
      vy = q.vy - p.vy,
      vz = q.vz - p.vz
    const separation = (vx * (q.x - p.x) + vy * (q.y - p.y) + vz * (q.z - p.z)) / span
    if (separation <= 0) return
    const thickness = p.volume / ((p.area * span) / pitch)
    const retract = Math.sqrt((2 * tension) / (rho * thickness))
    if (span > 1.6 * pitch && separation > retract) {
      // Thin ligaments pinch off once, keeping their local momentum.
      p.torn = true
      // Retracting film pulls the two ends apart. A drop comes from
      // each edge, retaining its own velocity and part of that recoil.
      if (emit)
        for (const edge of [p, q]) {
          const r = Math.min(0.006, Math.cbrt((edge.volume * 0.075) / Math.PI))
          if (r < 0.001) continue
          const recoil = ((edge === p ? -1 : 1) * Math.min(retract, separation)) / span
          emit({
            x: edge.x,
            y: edge.y,
            z: edge.z,
            t: time,
            vx: edge.vx + recoil * (q.x - p.x),
            vy: edge.vy + recoil * (q.y - p.y),
            vz: edge.vz + recoil * (q.z - p.z),
            r,
          })
          edge.volume -= (4 * Math.PI * r ** 3) / 3
          edge.mass = edge.volume * rho
        }
      return
    }
    // Equal and opposite impulses along stretching links.
    const pull = Math.min(2 * tension * pitch * h, separation / (1 / p.mass + 1 / q.mass)) / span
    const a = pull / p.mass,
      b = pull / q.mass
    const dx = q.x - p.x,
      dy = q.y - p.y,
      dz = q.z - p.z
    p.vx += a * dx
    p.vy += a * dy
    p.vz += a * dz
    q.vx -= b * dx
    q.vy -= b * dy
    q.vz -= b * dz
  }

  function step(t, dt, emit) {
    if (!dt) return
    if (dt > 0.25) {
      reset()
      return
    }
    // Substep at a fixed rate. Paused renders inject no volume.
    remaining += dt
    const h = 1 / 60
    while (remaining + 1e-9 >= h) {
      remaining -= h
      const time = t - remaining
      for (const w of webs) {
        if (!w.rows) continue
        const end = w.rows * width

        for (let k = 0; k < end; k++) {
          const p = w.points[k]
          if (!p.volume || p.hit) continue
          move(p, w, h, time)
          if (p.hit || p.torn) continue
          const q = w.points[k - 1]
          if (k % width && q.volume && !q.hit) stretch(p, q, h, time, emit)
        }
        let alive = false
        for (let k = 0; k < end; k++) {
          const p = w.points[k]
          if (!p.volume) continue
          if (p.hit) {
            // Overtopping water can lift a landed patch off the rock.
            // The original impact dose has already been delivered.
            if (p.hit === 1) {
              // While pinned, only the offshore coefficients are fixed.
              // Query the live surface height on each 60 Hz step, and
              // retire the old position before the parcel moves again.
              p.offshore ??= fixedTide(p.x, p.z)
              if (shore.level(p.x, p.z, time, p.offshore) > p.y + 0.008) {
                p.hit = 2
                p.offshore = null
              }
            }
            if (p.hit === 2) {
              const i = index(p.x, p.z)
              if (i >= 0) {
                const drag = 1 - Math.exp(-h * 11)
                p.vx += (shore.velocityX[i] - p.vx) * drag
                p.vz += (shore.velocityZ[i] - p.vz) * drag
              }
              const x = p.x + h * p.vx,
                z = p.z + h * p.vz
              let water = shore.level(x, z, time)
              let rock = shore.rocks.at(x, z)
              // The film can climb a small step, not pass inside a tall
              // face. Pin on the incoming side at its own waterline.
              const reach = p.y + 0.03
              if (rock && rock[0] < water && rock[1] > Math.max(water, reach)) {
                p.hit = 1
                water = shore.level(p.x, p.z, time)
                rock = shore.rocks.at(p.x, p.z)
              } else {
                p.x = x
                p.z = z
              }
              const floor = rock && rock[0] < water ? rock[1] : land(p.x, p.z)
              if (floor > water) p.hit = 1
              p.y = Math.max(water, Math.min(reach, floor))
            }
            p.air *= Math.exp(-h * (p.hit === 1 ? 3.7 : 5.2))
            if (p.air < 0.025) {
              p.volume = 0
              p.offshore = null
            }
          }
          alive ||= p.volume > 0
        }
        if (!alive) w.rows = 0
      }
      for (const wall of sources) feed(wall, time, h, surfaceRise(shore.contact.signal, wall.i))
    }
  }

  function write(pos, film, at, capacity) {
    for (const w of webs) {
      if (w.rows < 2 || at + strips > capacity) continue
      for (let i = 0; i < strips; i++) {
        for (let j = 0; j < sheetRows; j++) {
          const row = Math.min(w.rows - 1, j)
          const k = row * width + i,
            left = w.points[k],
            right = w.points[k + 1]
          // Cut both ends of a broken quad. Otherwise interpolation
          // draws a long bright triangle out to an unrelated particle.
          const span = distance(left, right)
          const intact = left.volume && right.volume && !right.torn && span < 2 * pitch
          const neck = intact ? 1 - smooth(pitch, 2 * pitch, span) : 0
          for (let b = 0; b < 2; b++) {
            const p = w.points[k + b],
              prev = w.points[k + b - width]
            const length = row && prev.volume ? distance(p, prev) : pitch
            const joined = (!row || (p.link && prev.volume)) && length < 2.4 * pitch
            const thickness = p.volume / Math.max(p.area || 0, span * length, 1e-8)
            const cover = joined ? p.air * neck * smooth(0, 0.00048, thickness) : 0
            const vertex = (2 * at + b) * sheetRows + j
            pos.setXYZ(vertex, p.x, p.y, p.z)
            film.setXYZ(vertex, 1 - row / (sheetRows - 1), cover || -10, 7.5 + (i + b) / strips)
          }
        }
        at++
      }
    }
    return at
  }
  // A film seen edge-on still has a rim. Reuse the foam shell mesh for
  // the bubbly volume around each parcel. Stretch along a surviving link,
  // allowing detached liquid to contract into separate, rounder clusters.
  function froth(clusters, at) {
    for (const w of webs)
      for (let k = 0; k < w.rows * width; k++) {
        const p = w.points[k]
        if (!p.volume || p.air < 0.035) continue
        const prev = w.points[k - width]
        const span = p.link && prev?.volume && prev.hit === p.hit ? distance(p, prev) : 0
        // Distribute the aerated volume along the full link. Longer
        // separations pull a narrower neck between the two endpoints.
        const linked = !p.hit && span > 0.001 && span < 2.4 * pitch
        const liquid = Math.cbrt((0.75 * p.volume) / Math.PI)
        const loose = liquid * (1 + (p.hit ? 1.95 : 0.34) * p.air)
        const radius = linked
          ? Math.min(loose, Math.sqrt(((1 + 4 * p.air) * p.volume) / (Math.PI * span)))
          : loose
        const dx = linked ? (prev.x - p.x) / span : 0,
          dy = linked ? (prev.y - p.y) / span : 1,
          dz = linked ? (prev.z - p.z) / span : 0
        const reach = linked ? Math.max(1, (0.69 * span) / radius) : 1
        const offset = linked ? 0.5 * span : 0
        const seed =
          (Math.imul((k + 1) ^ (Math.round(p.tick * 60) * 131), 2654435761) >>> 0) / 4294967296
        clusters.parcel.setXYZW(
          at,
          p.x + dx * offset,
          p.y + dy * offset + (p.hit ? 0.24 * radius : 0),
          p.z + dz * offset,
          radius,
        )
        clusters.roll.setXYZW(at, dx, dy, dz, seed)
        clusters.foam.setXYZW(at++, p.air, reach, p.hit, -2)
      }
    return at
  }
  function reset() {
    webs.length = 0
    sources.length = 0
    remaining = 0
  }
  return { sources, step, write, webs, reset, froth, capacity: webLimit * width * sheetRows }
}
