import { bodySection, insideBody } from './cascade-contact.js'
import * as T from 'three'
import { rate, maxFans } from './cascade.js'
import { beadLife, maxBeads, maxLoose, showDrop } from './cascade-packet.js'
import { drain } from './cascade-froth.js'
import { cascadeSheet, sheetVertices } from './cascade-sheet.js'
import { changedItems } from './dynamic-attributes.js'
import { ledgeHeight, ledgeWall } from './falls-rock.js'
import { falls } from './jungle-creek.js'

export const columns = 9
const fanRows = 4, beadRows = 4
const { min, max, sqrt, PI, cos, sin, hypot } = Math
// Keep the combined draw within 16-bit indices even at full occupancy.
const maxFilm = 1650
const arch = Array.from({ length: columns }, (_, k) => {
  const angle = PI * (k / (columns - 1) - .5)
  return { side: sin(angle), ridge: cos(angle) }
})
const circle = Array.from({ length: columns }, (_, k) => {
  const angle = 2 * PI * k / (columns - 1)
  return { a: cos(angle), b: sin(angle) }
})

const latitudes = Array.from({ length: beadRows + 1 }, (_, j) => ({
  u: cos(PI * j / beadRows), w: sin(PI * j / beadRows),
}))
// All drops share the same index order, including a single triangle
// per segment at the poles. Only the vertex offset changes in flight.
const beadIndices = new Uint16Array(6 * (beadRows - 1) * (columns - 1))
for (let j = 1, n = 0; j <= beadRows; j++) {
  for (let k = j * columns + 1; k < (j + 1) * columns; k++) {
    if (j !== 1) {
      beadIndices[n++] = k - columns - 1
      beadIndices[n++] = k - 1
      beadIndices[n++] = k - columns
    }
    if (j !== beadRows) {
      beadIndices[n++] = k - 1
      beadIndices[n++] = k
      beadIndices[n++] = k - columns
    }
  }
}

// One draw for the open sheet, film strips, ejected fans and closed beads.
export function cascadeSkin() {
  const geometry = new T.BufferGeometry()
  const rings = maxFans * (fanRows + 1)
    + maxFilm + (3 * maxFans + maxBeads + maxLoose) * (beadRows + 1)
  function attribute(name, size) {
    const a = new T.BufferAttribute(new Float32Array((sheetVertices + columns * rings) * size), size)
    geometry.setAttribute(name, a.setUsage(T.DynamicDrawUsage))
    return a
  }
  const position = attribute('position', 3), axis = attribute('surfaceAxis', 3)
  const path = attribute('path', 4), flux = attribute('flux', 3)
  const xyz = position.array, normals = axis.array, st = path.array, loads = flux.array
  const indices = new Uint16Array(6 * (sheetVertices + rings * (columns - 1)))
  geometry.setIndex(new T.BufferAttribute(indices, 1).setUsage(T.DynamicDrawUsage))
  geometry.setDrawRange(0, 0)
  geometry.boundingSphere = new T.Sphere(new T.Vector3(falls.x - 1, falls.y + .8, falls.z), 2.7)
  const reconstruct = cascadeSheet(position, axis, path, flux, quad, seat)
  let v, n, loose, obstacles

  // Wider films can overlap a stone even when their particle centres
  // are clear. Seat those vertices on the same boundary as the solve.
  function seat(body, start, end) {
    const { x: bx, y: by, z: bz, rx: width, ry: height, rz: depth } = body
    let moved = false
    for (let k = 3 * start; k < 3 * end; k += 3) {
      if (Math.abs(xyz[k] - bx) >= width || Math.abs(xyz[k + 1] - by) >= height ||
          Math.abs(xyz[k + 2] - bz) >= depth) continue
      const { x, y, z, rx, ry, rz } = bodySection(body, xyz[k], xyz[k + 1], xyz[k + 2])
      const dx = xyz[k] - x
      const dy = xyz[k + 1] - y, dz = xyz[k + 2] - z
      const rr = (dx / rx) ** 2 + (dy / ry) ** 2 + (dz / rz) ** 2
      if (rr >= 1) continue
      moved = true
      if (!rr) {
        xyz[k] = x - rx * 1.006
        continue
      }
      const push = 1.006 / sqrt(rr)
      xyz[k] = x + dx * push
      xyz[k + 1] = y + dy * push
      xyz[k + 2] = z + dz * push
    }
    return moved
  }

  // Clip at sharp changes of depth before the two halves of a patch can
  // fold through each other. A long stretched triangle reads as a spike.
  function quad(a, b, c, d) {
    const i = 3 * a, j = 3 * b, k = 3 * c, l = 3 * d
    const ax = xyz[i] - xyz[j], ay = xyz[i + 1] - xyz[j + 1], az = xyz[i + 2] - xyz[j + 2]
    const dx = xyz[j] - xyz[l], dy = xyz[j + 1] - xyz[l + 1], dz = xyz[j + 2] - xyz[l + 2]
    const x = xyz[k] - xyz[j], y = xyz[k + 1] - xyz[j + 1], z = xyz[k + 2] - xyz[j + 2]
    const limit = .085 ** 2
    if (ax * ax + ay * ay + az * az > limit || dx * dx + dy * dy + dz * dz > limit ||
        x * x + y * y + z * z > limit || (ax - x) ** 2 + (ay - y) ** 2 + (az - z) ** 2 > limit ||
        (dx + x) ** 2 + (dy + y) ** 2 + (dz + z) ** 2 > limit) return false
    // Both triangles use the same diagonal as their second vector.
    if ((ay * z - az * y) * (dy * z - dz * y) +
        (az * x - ax * z) * (dz * x - dx * z) +
        (ax * y - ay * x) * (dx * y - dy * x) <= 0) return false
    indices[n++] = a
    indices[n++] = b
    indices[n++] = c
    indices[n++] = b
    indices[n++] = d
    indices[n++] = c
    return true
  }

  function section(join, x, y, z) {
    // A runoff section fits inside 5 cm of its centre (36 mm of rock
    // relief, 1 mm stand-off and 13 mm depth). Allow for float rounding.
    // After a deflection, check every remaining body in order. Fans do
    // not share this bound.
    let bounded = x !== undefined
    for (let j = 0; j < obstacles.length; j++) {
      const body = obstacles[j]
      if (bounded && (Math.abs(x - body.x) > body.rx + .051 ||
          Math.abs(y - body.y) > body.ry + .051 || Math.abs(z - body.z) > body.rz + .051)) continue
      if (seat(body, v - columns, v)) bounded = false
    }
    if (!join) return
    for (let k = v - columns + 1; k < v; k++)
      quad(k - columns - 1, k - 1, k - columns, k)
  }

  function detached(point, start, radius) {
    if (loose >= maxLoose) return
    loose++
    if (!showDrop(start, radius)) return
    const { x, y, z, vx, vy, vz } = point
    bead(x, y, z, -vx, vy, vz, min(.011, .0045 + .18 * radius), 0, start)
  }

  // The thickest knots separate from the thinning rim of a splash fan.
  // Give each a rounded silhouette that stretches along its velocity.
  function knot(c, age, side, life) {
    if (!showDrop(c.t, side)) return
    const s = side * c.width
    const vx = c.vx - c.vz * s, vz = c.vz + c.vx * s
    const lift = c.lift * (1.14 - .24 * side * side + .26 * c.bias * side)
    const vy = lift - 9.81 * age
    const x = c.x + vx * age, y = c.y + age * (lift - 4.905 * age), z = c.z + vz * age
    if (y <= c.y) return
    const r = (.007 + .009 * c.width) * min(1, age * 28, (1 - life) * 6)
    bead(x, y, z, vx, vy, vz, r, life, c.t)
  }

  // Resolve the spin basis once per longitude and longitudinal
  // displacement once per ring, retaining doubles until the vertex write.
  const ribs = new Float64Array(columns * 3)
  function bead(x, y, z, vx, vy, vz, r, life, start) {
    if (r < .0001) return
    // A swept stone can swallow a detached bead before it expires.
    for (const b of obstacles) if (insideBody(b, x, y, z)) return
    // A bead released straight down still needs a horizontal basis.
    const h = hypot(vx, vz), speed = max(.001, hypot(h, vy))
    const ux = h ? vx / h : 1, uz = h ? vz / h : 0
    const length = r * (1 + .48 * speed)
    for (let k = 0; k < columns; k++) {
      const { a, b } = circle[k]
      ribs[3 * k] = a * uz - b * ux * vy / speed
      ribs[3 * k + 1] = b * h / speed
      ribs[3 * k + 2] = -a * ux - b * uz * vy / speed
    }
    for (let i = 0; i < beadIndices.length; i++) indices[n++] = v + beadIndices[i]
    for (let j = 0; j <= beadRows; j++) {
      const { u, w } = latitudes[j]
      const along = u * length / speed, tilt = u * r / (length * speed)
      const px = x + vx * along, py = y + vy * along, pz = z + vz * along
      const nx = vx * tilt, ny = vy * tilt, nz = vz * tilt
      for (let k = 0; k < columns; k++, v++) {
        const dx = ribs[3 * k], dy = ribs[3 * k + 1], dz = ribs[3 * k + 2]
        const i = 3 * v, m = 4 * v, b = circle[k].b
        xyz[i] = px + dx * w * r
        xyz[i + 1] = py + dy * w * r
        xyz[i + 2] = pz + dz * w * r
        normals[i] = nx + dx * w
        normals[i + 1] = ny + dy * w
        normals[i + 2] = nz + dz * w
        st[m] = b
        st[m + 1] = 4
        st[m + 2] = z + b * r
        st[m + 3] = start
        loads[i] = 1 - life
        loads[i + 1] = .44
        loads[i + 2] = 0
      }
    }
    for (const body of obstacles) {
      if (Math.abs(x - body.x) < body.rx + length && Math.abs(y - body.y) < body.ry + length &&
          Math.abs(z - body.z) < body.rz + length) seat(body, v - (beadRows + 1) * columns, v)
    }
  }

  // Neighbouring packets from the same wet groove form a strip until
  // stretching opens a neck. A detached knot has its own curved surface.
  // Never connect across missed ticks, separate faces or a dry gap.
  function together(a, b) {
    if (!a || !b || b.born - a.born > 2 || a.stage !== b.stage) return false
    if (a.wall !== b.wall || a.run !== b.run) return false
    const reach = a.wall || a.run ? .066 : min(.079, .015 + 9 * sqrt(min(a.volume, b.volume)))
    return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2 < reach ** 2
  }

  function runoff(t, flow, spray) {
    const lag = max(0, min(1 / rate, t - flow.tick / rate))
    const onStone = drain(1, lag, true), inFlight = drain(1, lag, false)
    let sections = 0
    for (const { points } of flow.film.channels) {
      let join = false
      for (let i = 0; i < points.length; i++) {
        const p = points[i], start = p.born / rate
        const { stage, wall, run, vx, vy, vz, rough } = p
        const speed = max(.28, hypot(vx, vy, vz))
        const radius = min(.023, sqrt(p.volume * rate / (PI * speed)))
        let x = p.x + lag * vx, y = p.y + lag * vy
        const z = p.z + lag * vz
        const next = together(p, points[i + 1])
        if (!join && !next) {
          if (spray && loose < maxLoose) {
            // A pinched thread resolves into a head and sometimes a
            // trailing satellite. Their separation follows the velocity.
            const r = min(.0105, .005 + .24 * radius)
            if (run || wall || showDrop(start, p.volume)) bead(x, y, z, vx, vy, vz, r, 0, start)
            loose++
            if (!run && !wall && p.rough > .37 && loose < maxLoose) {
              const dt = 3.8 * r / speed
              if (showDrop(start, -p.volume))
                bead(x - vx * dt, y - vy * dt, z - vz * dt, vx, vy, vz, .57 * r, 0, start)
              loose++
            }
          }
          continue
        }
        if (++sections > maxFilm) return
        let across = min(.034, .004 + radius * 1.39)
        let depth = min(.013, .004 + radius * .56)
        if (!join || !next) { across *= .64; depth *= .79 }
        // A render fraction can cross a fracture ahead of the next
        // simulation tick. Extrapolate only along the present facet.
        const center = wall ? ledgeWall(stage, y, z) : run ? ledgeHeight(stage, x, z) : 0
        if (wall) x += min(.019, max(-.019, center - x))
        else if (run) y += min(.017, max(-.017, center - y))
        const mass = min(1, radius * 54)
        const froth = p.froth * (run || wall ? onStone : inFlight)
        const stretch = min(1, speed / 2.4)
        const grade = wall ? min(1.7, max(-1.7, -vx / speed)) : 0
        for (let k = 0; k < columns; k++) {
          const { side: u, ridge } = arch[k]
          if (wall || run) {
            const zz = z + across * u
            // Sample across the width, so the rim of the moving film
            // sits on the scanned face, including diagonal joints.
            if (wall) {
              const seat = u ? ledgeWall(stage, y, zz) : center
              const bend = min(.036, max(-.036, seat - x))
              position.setXYZ(v, x + bend - .001 - depth * ridge, y, zz)
              axis.setXYZ(v, -1, grade, .56 * u + bend / across)
            } else {
              const seat = u ? ledgeHeight(stage, x, zz) : center
              const rise = min(.029, max(-.029, seat - y))
              position.setXYZ(v, x, y + rise + .001 + depth * ridge, zz)
              axis.setXYZ(v, -.28, 1, .56 * u - rise / across)
            }
          } else {
            // Keep the rounded front of a detached thread without
            // blending a second, opaque-looking wall through the first.
            const r = min(.014, radius) * (join && next ? .87 : .52)
            const tilt = min(.65, max(-.65, -vx / speed))
            position.setXYZ(v, x - ridge * r, y + tilt * ridge * r, z + u * r)
            axis.setXYZ(v, -ridge, tilt * ridge, u)
          }
          path.setXYZW(v, u, -1 - stretch, z + u * across, start)
          flux.setXYZ(v++, mass, rough, froth)
        }
        section(join, x, y, z)
        join = next
      }
    }
  }

  function update(t, flow, spray) {
    obstacles = flow.obstacles
    v = sheetVertices
    n = loose = 0
    reconstruct(t, flow, spray ? detached : null)
    runoff(t, flow, spray)
    // Resolve the larger cores of the shed spray into actual geometry.
    // The same event supplies a fine glint in the spray pass.
    if (spray) {
      let count = 0
      for (const e of flow.events) {
        const life = beadLife(t, e)
        if (life === undefined) continue
        // Count candidates before selection to match the worker packet.
        if (count++ === maxBeads) break
        if (!showDrop(e.t, e.r)) continue
        const age = t - e.t
        const r = e.r * 2.46 * min(1, age * 50, (1 - life) * 6)
        bead(e.x + e.vx * age, e.y + age * (e.vy - 4.905 * age), e.z + e.vz * age,
          e.vx, e.vy - 9.81 * age, e.vz, r, life, e.t)
      }
    }
    const fans = spray ? flow.crowns.length : 0
    for (let i = 0; i < fans; i++) {
      const c = flow.crowns[i], age = max(0, t - c.t)
      const life = min(1, age * 4.905 / c.lift)
      if (life >= 1) continue
      // The membrane thins as its area increases. Fast, wide ejecta
      // turn into separate ballistic knots long before they land.
      const reach = age * hypot(c.vx, c.vz, c.lift)
      const film = max(0, 1 - (reach * (2.15 + 2.2 * c.width)) ** 2)
      for (let j = 0; film && j <= fanRows; j++) {
        // Follow a short segment of the ejection arc. Its rim breaks
        // into knots as the impact drains away from the root.
        const u = j / fanRows
        const trail = min(age, .078, .14 * age / max(.001, reach))
        const out = age - (1 - u) * trail * .91
        for (let k = 0; k < columns; k++) {
          const side = 2 * k / (columns - 1) - 1
          const bend = c.width * side * (.36 + .51 * u)
          const tip = c.lift * (1.04 - .21 * side * side + .26 * c.bias * side)
          const flight = out * (1 - .15 * side * side + .07 * c.bias * side)
          const up = flight * (tip - 4.905 * flight)
          position.setXYZ(v, c.x + flight * (c.vx - c.vz * bend),
            c.y + up, c.z + flight * (c.vz + c.vx * bend))
          axis.setXYZ(v, 0, 1, 0)
          path.setXYZW(v, side, 2 + u, c.z + .11 * side, t - flight)
          flux.setXYZ(v++, film * (1 - life) * (1 - .64 * side * side), .5 + .5 * u, 0)
        }
        section(j)
      }
      knot(c, age, -.72 + .31 * c.bias, life)
      knot(c, age, c.bias, life)
      knot(c, age, .72 + .31 * c.bias, life)
    }
    geometry.setDrawRange(0, n)
    changedItems(geometry.index, n)
    for (const attr of [position, path, flux, axis]) changedItems(attr, v)
  }
  return { geometry, update }
}
