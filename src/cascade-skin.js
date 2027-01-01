import { bodySection, insideBody } from './cascade-contact.js'
import * as T from 'three'
import { beadLife, rimLaunch, rate, maxFans } from './cascade.js'
import { maxBeads, maxLoose, showDrop } from './cascade-packet.js'
import { cascadeSheet, curtainCapacity, sheetVertices, spillVertices } from './cascade-sheet.js'
import { changedItems } from './dynamic-attributes.js'
import { cascadeCoating, coatingVertices } from './cascade-coating.js'
import { maxWallDrops } from './falls-drips.js'
import { falls } from './jungle-creek.js'
import { drain } from './cascade-froth.js'
import { cascadeJets, jetVertices } from './cascade-jets.js'

export const columns = 9
const fanRows = 4, beadRows = 4
const { min, max, sqrt, PI, cos, sin, hypot } = Math
const circle = Array.from({ length: columns }, (_, k) => {
  const angle = 2 * PI * k / (columns - 1)
  return { a: cos(angle), b: sin(angle) }
})

// Each pole needs one coincident vertex per wireframe colour, not
// per longitude. Both fit in row zero; the remaining rings keep their
// original offsets and the next fan still begins on a whole row.
const beadVertices = columns * beadRows
const latitudes = Array.from({ length: beadRows + 1 }, (_, j) => ({
  u: cos(PI * j / beadRows), w: sin(PI * j / beadRows),
  offset: j === beadRows ? 3 : j * columns,
  count: j === 0 || j === beadRows ? 3 : columns,
}))
// All drops share the same index order, including a single triangle
// per segment at the poles. Only the vertex offset changes in flight.
const beadIndices = new Uint16Array(6 * (beadRows - 1) * (columns - 1))
for (let j = 1, n = 0; j <= beadRows; j++) {
  for (let k = j * columns + 1; k < (j + 1) * columns; k++) {
    if (j !== 1) {
      beadIndices[n++] = k - columns - 1
      // Moving the last pole to row zero must preserve (column - row) % 3.
      beadIndices[n++] = j === beadRows ? 3 + ((k - 1) % columns + 3 - j % 3) % 3 : k - 1
      beadIndices[n++] = k - columns
    }
    if (j !== beadRows) {
      beadIndices[n++] = k - 1
      beadIndices[n++] = k
      beadIndices[n++] = j === 1 ? (k - columns) % 3 : k - columns
    }
  }
}

// One draw for the open sheet, rock film, jets, thrown threads and beads.
export function cascadeSkin() {
  const geometry = new T.BufferGeometry()
  // Keep the combined draw within 16-bit indices even at full occupancy.
  const beads = 3 * maxFans + maxBeads + maxLoose + maxWallDrops
  const capacity = Math.ceil((curtainCapacity + coatingVertices + spillVertices + jetVertices) / columns) * columns
    + maxFans * (fanRows + 1) * columns + beads * beadVertices
  function attribute(name, size) {
    const a = new T.BufferAttribute(new Float32Array(capacity * size), size)
    geometry.setAttribute(name, a.setUsage(T.DynamicDrawUsage))
    return a
  }
  const position = attribute('position', 3), axis = attribute('surfaceAxis', 3)
  const path = attribute('path', 4), flux = attribute('flux', 3)
  const xyz = position.array, normals = axis.array, st = path.array, loads = flux.array
  const indices = new Uint16Array(6 * (sheetVertices + coatingVertices + spillVertices + jetVertices
    + maxFans * fanRows * (columns - 1)) + beads * beadIndices.length)
  const curtainStart = indices.length - 6 * sheetVertices
  geometry.setIndex(new T.BufferAttribute(indices, 1).setUsage(T.DynamicDrawUsage))
  geometry.setDrawRange(0, 0)
  geometry.boundingSphere = new T.Sphere(new T.Vector3(falls.x - 1, falls.y + .8, falls.z), 2.7)
  const jets = cascadeJets(position, axis, path, flux, quad, seat)
  const { reconstruct, connect, exposure, spill } = cascadeSheet(position, axis, path, flux, quad, seat, jets.gather)
  const coat = cascadeCoating(position, axis, path, flux, quad, seat)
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

  function detached(point, start, radius, fraction, froth) {
    if (loose >= maxLoose) return
    loose++
    if (!showDrop(start, radius)) return
    const { x, y, z, vx, vy, vz } = point
    // A starved neck sheds fine spray. A fixed minimum here can make
    // an isolated drop visibly wider than the stream that released it.
    bead(x, y, z, -vx, vy, vz, min(.008, .48 * radius) * Math.cbrt(fraction), 0, start, froth)
  }

  // Follow the three independently launched rim tips. A short, thick
  // connection at the impact splits into thinning threads as their arcs
  // diverge. Nothing spans the opening between two departing drops.
  // Pack three threads across the old nine-column rows, even when they
  // come from different impacts. Each pole has all three wire colours.
  let nextThread, threadsLeft
  const rim = {}
  const radial = [1, -.5, -.5], vertical = [0, sqrt(.75), -sqrt(.75)]
  const profile = [0, 1, .73, .42, 0]
  function ligament(c, age, bit, vy) {
    const { vx, vz, vy: lift } = rim
    const h = hypot(vx, vz), launch = hypot(h, lift)
    // Reach stretches the neck faster on a wide, fast impact. Stop
    // feeding it before the tip turns back, leaving its bead in flight.
    const strain = age * launch * (2.15 + 2.2 * c.width)
    const supply = min(1 - strain * strain, vy / (.42 * lift))
    if (supply <= 0) return
    // Fine necks pinch off early. Estimate the capillary time from
    // the launch radius, then narrow the connecting thread as the
    // remaining time to breakup falls. The tip keeps its own arc.
    const radius0 = .0032 + .0075 * c.width
    const remaining = 1 - age / (1.32 * sqrt(radius0 ** 3 / .0000728))
    if (remaining <= 0) return
    const trail = min(age, .078, .15 / launch)
    const width = min(radius0, .19 * trail * hypot(h, vy)) * sqrt(supply) * Math.cbrt(remaining * remaining)
    if (width < .0001) return
    if (!threadsLeft) {
      nextThread = v
      threadsLeft = 3
      v += (fanRows + 1) * columns
    }
    const start = nextThread
    nextThread += 3
    threadsLeft--
    const ux = h ? vx / h : 1, uz = h ? vz / h : 0
    for (let j = 0; j <= fanRows; j++) {
      const row = start + j * columns
      const u = j / fanRows
      const lag = trail * (1 - u), flight = age - lag
      const x = c.x + vx * flight, y = c.y + flight * (lift - 4.905 * flight), z = c.z + vz * flight
      const rise = vy + 9.81 * lag, speed = hypot(h, rise)
      const radius = width * profile[j]
      const froth = drain(c.froth ?? 0, flight, false)
      const load = supply * (.23 + .77 * profile[j]) * min(1, width / .005)
      // Sweep perpendicular to the instantaneous tangent. The narrow
      // ends close along that tangent, one inside the actual rim bead.
      const end = !j ? -1 : j === fanRows ? 1 : 0
      for (let k = 0; k < 3; k++) {
        const a = radial[k], b = vertical[k]
        const dx = a * uz - b * ux * rise / speed, dy = b * h / speed, dz = -a * ux - b * uz * rise / speed
        const id = row + k
        position.setXYZ(id, x + radius * dx, y + radius * dy, z + radius * dz)
        if (end) axis.setXYZ(id, end * vx / speed, end * rise / speed, end * vz / speed)
        else axis.setXYZ(id, dx, dy, dz)
        path.setXYZW(id, end ? 0 : b, 2 + u, c.z + .03 * bit + b * radius, c.t + lag)
        flux.setXYZ(id, load, .26 + .38 * u, froth)
      }
      for (const body of obstacles) seat(body, row, row + 3)
      if (!j) continue
      // Close the third rib back onto the first. Omit the duplicate
      // triangle at each pole, keeping 18 facets per complete thread.
      for (let k = 0; k < 3; k++) {
        const a = row + k, b = row + (k + 1) % 3
        if (j !== 1) {
          indices[n++] = a - columns
          indices[n++] = b - columns
          indices[n++] = a
        }
        if (j !== fanRows) {
          indices[n++] = b - columns
          indices[n++] = b
          indices[n++] = a
        }
      }
    }
  }

  function knot(c, age, bit, life) {
    rimLaunch(c, bit, rim)
    const { vx, vz, vy: lift } = rim
    const vy = lift - 9.81 * age
    const x = c.x + vx * age, y = c.y + age * (lift - 4.905 * age), z = c.z + vz * age
    if (y <= c.y) return
    if (vy > 0) ligament(c, age, bit, vy)
    const r = (.0043 + .006 * c.width) * min(1, age * 39, (1 - life) * 6)
    bead(x, y, z, vx, vy, vz, r, life, c.t, drain(c.froth ?? 0, age, false))
  }

  // Resolve the spin basis once per longitude and longitudinal
  // displacement once per ring, retaining doubles until the vertex write.
  const ribs = new Float64Array(columns * 3)
  function bead(x, y, z, vx, vy, vz, r, life, start, froth = 0, wall = false) {
    if (r < .0001) return
    // A swept stone can swallow a detached bead before it expires.
    for (const b of obstacles) if (insideBody(b, x, y, z)) return
    // A bead released straight down still needs a horizontal basis.
    if (!(vx || vy || vz)) vy = -.001
    const h = hypot(vx, vz), speed = hypot(h, vy)
    const ux = h ? vx / h : 1, uz = h ? vz / h : 0
    // Keep the bead's volume as it elongates. Limit deformation so
    // gravity cannot turn an already detached drop into a long rod.
    // A pinned trailing edge draws out a sliding bead. Bias its volume
    // toward the downhill end, with matching normals on the narrow tail.
    const draw = wall ? min(1, speed / .11) : 0
    const stretch = wall ? 1 + .74 * draw : 1 + .86 * speed / (1.8 + speed)
    const taper = .31 * draw
    // A tiny bead has a short optical path even if the parent sheet
    // was strongly aerated. Keep its trapped air, attenuate scattering.
    froth *= min(1, r / .009)
    r /= Math.cbrt(stretch * (1 + .2 * taper * taper))
    const length = r * stretch
    for (let k = 0; k < columns; k++) {
      const { a, b } = circle[k]
      ribs[3 * k] = a * uz - b * ux * vy / speed
      ribs[3 * k + 1] = b * h / speed
      ribs[3 * k + 2] = -a * ux - b * uz * vy / speed
    }
    for (let i = 0; i < beadIndices.length; i++) indices[n++] = v + beadIndices[i]
    for (let j = 0; j <= beadRows; j++) {
      const { u, w, offset, count } = latitudes[j]
      const ring = w * (1 + taper * u)
      const along = u * length / speed, tilt = (u + taper * (u * u - w * w)) * r / (length * speed)
      const px = x + vx * along, py = y + vy * along, pz = z + vz * along
      const nx = vx * tilt, ny = vy * tilt, nz = vz * tilt
      for (let k = 0; k < count; k++) {
        const dx = ribs[3 * k], dy = ribs[3 * k + 1], dz = ribs[3 * k + 2]
        const id = v + offset + k, i = 3 * id, m = 4 * id, b = circle[k].b
        xyz[i] = px + dx * ring * r
        xyz[i + 1] = py + dy * ring * r
        xyz[i + 2] = pz + dz * ring * r
        normals[i] = nx + dx * w
        normals[i + 1] = ny + dy * w
        normals[i + 2] = nz + dz * w
        st[m] = b
        st[m + 1] = 4
        st[m + 2] = z + b * r
        st[m + 3] = start
        loads[i] = 1 - life
        loads[i + 1] = wall ? .14 : .44
        loads[i + 2] = froth
      }
    }
    for (const body of obstacles) {
      if (Math.abs(x - body.x) < body.rx + length && Math.abs(y - body.y) < body.ry + length &&
          Math.abs(z - body.z) < body.rz + length) seat(body, v, v + beadVertices)
    }
    v += beadVertices
  }

  // Transfer the thinning neck into a moving bead. Keep the same stable
  // spray selection for its lifetime and place a satellite in its wake.
  function shed(a, fraction) {
    if (loose >= maxLoose) return
    const { x, y, z, p, speed, vy } = a
    const { vx, vz, volume } = p
    const start = p.born / rate
    const r = min(.0075, .54 * a.radius) * Math.cbrt(fraction)
    loose++
    if (showDrop(start, volume)) bead(x, y, z, vx, vy, vz, r, 0, start, a.froth)
    if (p.rough > .37 && loose < maxLoose) {
      loose++
      const dt = 3.8 * r / speed
      if (showDrop(start, -volume))
        bead(x - vx * dt, y - vy * dt, z - vz * dt, vx, vy, vz, .57 * r, 0, start, a.froth)
    }
  }

  function update(t, flow, spray) {
    obstacles = flow.obstacles
    v = n = loose = 0
    jets.reset()
    const lag = max(0, min(1 / rate, t - flow.tick / rate))
    reconstruct(t, flow, spray ? detached : null, lag, spray ? shed : null)
    // Validate the curtain before testing for submerged film. Stage its
    // triangles in the reserved tail of this same index allocation.
    const first = n
    n = curtainStart
    v = connect(v, obstacles)
    const curtainEnd = n
    n = first
    v = coat(flow, lag, v, exposure)
    v = Math.ceil(spill(v, obstacles) / columns) * columns
    // Seat the cap partly in the surface. Its far side is cut by the
    // actual opaque rock depth. The curtain must composite over it.
    if (spray && flow.drips) for (const d of flow.drips.drops) {
      const dt = d.released ? lag : 0
      bead(d.x + d.vx * dt - (d.released ? 0 : .24 * d.radius),
        d.y + dt * (d.vy - 4.905 * dt), d.z + d.vz * dt, d.vx, d.vy - 9.81 * dt, d.vz,
        d.radius, 0, d.born, 0, !d.released)
    }
    // Composite the curtain over the runoff, then the projecting folds.
    indices.copyWithin(n, curtainStart, curtainEnd)
    n += curtainEnd - curtainStart
    v = Math.ceil(jets.sweep(v, obstacles) / columns) * columns
    // Resolve the larger cores of the shed spray into actual geometry.
    // The same event supplies a fine glint in the spray pass.
    if (spray) {
      let count = 0
      for (const e of flow.beads ?? flow.events) {
        const life = beadLife(t, e, flow)
        if (life === undefined) continue
        // Count candidates before selection to match the worker packet.
        if (count++ === maxBeads) break
        if (!showDrop(e.t, e.r)) continue
        const age = t - e.t
        const r = e.r * 2.46 * min(1, age * 50, (1 - life) * 6)
        bead(e.x + e.vx * age, e.y + age * (e.vy - 4.905 * age), e.z + e.vz * age,
          e.vx, e.vy - 9.81 * age, e.vz, r, life, e.t, drain(e.froth ?? 0, age, false))
      }
    }
    threadsLeft = 0
    const fans = spray ? flow.crowns.length : 0
    for (let i = 0; i < fans; i++) {
      const c = flow.crowns[i], age = max(0, t - c.t)
      const life = min(1, age * 4.905 / c.lift)
      if (life >= 1) continue
      // The worker receives a mask already filtered at the render time.
      const mask = flow.rimMask ? flow.rimMask(c, t) : c.knots
      for (let bit = 1; bit <= mask; bit *= 2) if (mask & bit) knot(c, age, bit, life)
    }
    geometry.setDrawRange(0, n)
    changedItems(geometry.index, n)
    for (const attr of [position, path, flux, axis]) changedItems(attr, v)
  }
  return { geometry, update }
}
