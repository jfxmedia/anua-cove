import * as T from 'three'
import { strands, rows, rate, trajectory, maxFans } from './cascade.js'
import { changedItems } from './dynamic-attributes.js'
import { ledgeHeight } from './falls-rock.js'
import { falls } from './jungle-creek.js'

export const columns = 9
const fanRows = 4, beadRows = 4, maxBeads = 64
const { min, max, sqrt, PI, cos, sin, hypot } = Math
const circle = Array.from({ length: columns }, (_, k) => {
  const angle = 2 * PI * k / (columns - 1)
  return [cos(angle), sin(angle)]
})

// One closed cross-section per parcel. Never connect adjacent jets across
// the chute. Neighbouring sections within a jet join only while in contact.
export function cascadeSkin() {
  const geometry = new T.BufferGeometry()
  const rings = strands * (rows + 1) + maxFans * (fanRows + 1)
    + (3 * maxFans + maxBeads) * (beadRows + 1)
  function attribute(name, size) {
    const a = new T.BufferAttribute(new Float32Array(columns * rings * size), size)
    geometry.setAttribute(name, a.setUsage(T.DynamicDrawUsage))
    return a
  }
  const position = attribute('position', 3), axis = attribute('surfaceAxis', 3)
  const path = attribute('path', 4), flux = attribute('flux', 3)
  const indices = new Uint16Array(rings * 6 * (columns - 1))
  geometry.setIndex(new T.BufferAttribute(indices, 1).setUsage(T.DynamicDrawUsage))
  geometry.setDrawRange(0, 0)
  geometry.boundingSphere = new T.Sphere(new T.Vector3(falls.x - 1, falls.y + .8, falls.z), 2.7)
  const point = {}
  let v, n
  function link() {
    for (let k = v - columns + 1; k < v; k++) {
      indices[n++] = k - columns - 1
      indices[n++] = k - 1
      indices[n++] = k - columns
      indices[n++] = k - 1
      indices[n++] = k
      indices[n++] = k - columns
    }
  }

  function jet(t, flow, lane) {
    let prev = false, px, py, pz, width
    for (let j = 0; j <= rows; j++) {
      const i = flow.tick - max(0, j - 1)
      const age = j ? max(0, t - i / rate) : 0
      const p = flow.row(i)[lane]
      // Follow every parcel to the local moving water surface, including
      // slower ones that are still falling after a neighbour has landed.
      if (age > p.end + .01) {
        prev = false
        continue
      }
      const { x, y, z, vx, vy, vz, progress, run } = trajectory(point, p, age)
      const tilt = max(.0001, hypot(vx, vy))
      const speed = p.live ? max(.42, hypot(tilt, vz)) : tilt
      const stretch = run ? 0 : min(1, progress * 1.35)
      const neck = min(1, max(0, (p.load - .24 * stretch * stretch) * 3.4))
      if (!run && neck < .095) {
        prev = false
        continue
      }
      // Volume / distance gives sectional area. In the air longitudinal
      // strain narrows the section. On stone it spreads into a flatter film.
      const radius = sqrt(p.volume * rate / (PI * speed))
      const rz = run ? radius * 2.38 : radius * (1.56 - .62 * stretch) * neck
      const rn = run ? radius * .44 : radius * (.65 + .29 * stretch) * sqrt(neck)
      const across = j ? rz : .5 * falls.width / strands
      const depth = j ? rn : .034
      const support = run ? point.stage : p.live ? point.stage - 1 : p.arcs[point.stage].support
      const contact = run ? 1 : max(0, 1 - progress / .17)
      // Rotate the section about the full velocity, including lateral
      // deflection. A spreading film retains its upward-facing normal.
      const nx = vy / tilt, ny = vx / tilt
      const roll = run || !j ? 0 : vz / hypot(tilt, vz)
      const bx = ny * roll, by = -nx * roll, bz = sqrt(max(0, 1 - roll * roll))
      for (let k = 0; k < columns; k++) {
        const [a, b] = circle[k]
        const side = across * b
        const xx = x + depth * a * nx + side * bx + (j ? 0 : .026)
        const zz = z + side * bz
        let yy = y + depth * a * ny + side * by
        // The underside follows the rock even where a rivulet thins.
        // Release that constraint smoothly as it leaves the overhang.
        if (support < 0) yy -= contact * depth
        else if (a < 0 && contact > 0) {
          // The edge of a film may span a narrow fissure or reach a
          // taller neighbour. Don't pull its underside up the next face.
          const rock = ledgeHeight(support, xx, zz)
          const seat = max(y - .045, min(y, rock - .003))
          yy += contact * (y + (y - seat) * a - yy)
        }
        position.setXYZ(v, xx, yy, zz)
        axis.setXYZ(v, nx * a * across + bx * b * depth, ny * a * across + by * b * depth, bz * b * depth)
        path.setXYZW(v, b, progress, p.arcs[0].z + side, t - age)
        flux.setXYZ(v++, p.load, p.rough, p.live?.air ?? p.arcs[point.stage].air)
      }
      // Don't bridge gaps when a jet tears, or trail long triangles
      // between two parcels that took different routes over a ledge.
      const reach = .058 + 1.25 * across
      if (prev && (x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2 < min(.16, width + reach) ** 2) link()
      px = x
      py = y
      pz = z
      width = across
      prev = true
    }
  }

  // The thickest knots separate from the thinning rim of a splash fan.
  // Give each a rounded silhouette that stretches along its velocity.
  function knot(c, age, side, life) {
    const s = side * c.width
    const vx = c.vx - c.vz * s, vz = c.vz + c.vx * s
    const lift = c.lift * (1.14 - .24 * side * side + .26 * c.bias * side)
    const vy = lift - 9.81 * age
    const x = c.x + vx * age, y = c.y + age * (lift - 4.905 * age), z = c.z + vz * age
    if (y <= c.y) return
    const r = (.007 + .009 * c.width) * min(1, age * 28, (1 - life) * 6)
    bead(x, y, z, vx, vy, vz, r, life, c.t)
  }

  function bead(x, y, z, vx, vy, vz, r, life, start) {
    if (r < .0001) return
    const h = max(.001, hypot(vx, vz)), speed = hypot(h, vy)
    const length = r * (1 + .48 * speed)
    for (let j = 0; j <= beadRows; j++) {
      const u = cos(PI * j / beadRows), w = sin(PI * j / beadRows)
      for (let k = 0; k < columns; k++) {
        const [a, b] = circle[k]
        const dx = (a * vz - b * vx * vy / speed) / h
        const dy = b * h / speed
        const dz = (-a * vx - b * vz * vy / speed) / h
        const along = u * length / speed
        position.setXYZ(v, x + vx * along + dx * w * r, y + vy * along + dy * w * r, z + vz * along + dz * w * r)
        const tilt = u * r / (length * speed)
        axis.setXYZ(v, vx * tilt + dx * w, vy * tilt + dy * w, vz * tilt + dz * w)
        path.setXYZW(v, b, 4, z + b * r, start)
        flux.setXYZ(v++, 1 - life, .44, 0)
      }
      if (j) link()
    }
  }

  function update(t, flow, spray) {
    v = n = 0
    for (let lane = 0; lane < strands; lane++) jet(t, flow, lane)
    // Resolve the larger cores of the shed spray into actual geometry.
    // The same event supplies a fine glint in the spray pass.
    if (spray) {
      let count = 0
      for (const e of flow.events) {
        if (e.vy >= 0 || e.r < .0025) continue
        const age = t - e.t, life = age / min(.23, e.remaining)
        if (age <= 0 || life >= 1) continue
        const r = e.r * 2.46 * min(1, age * 50, (1 - life) * 6)
        bead(e.x + e.vx * age, e.y + age * (e.vy - 4.905 * age), e.z + e.vz * age,
          e.vx, e.vy - 9.81 * age, e.vz, r, life, e.t)
        if (++count === maxBeads) break
      }
    }
    const fans = spray ? flow.crowns.length : 0
    for (let i = 0; i < fans; i++) {
      const c = flow.crowns[i], age = max(0, t - c.t)
      const life = min(1, age * 4.905 / c.lift)
      if (life >= 1) continue
      for (let j = 0; j <= fanRows; j++) {
        const u = j / fanRows, out = age * (.64 + .36 * u)
        for (let k = 0; k < columns; k++) {
          const side = 2 * k / (columns - 1) - 1
          const bend = c.width * side
          const tip = c.lift * (1 - .31 * side * side + .26 * c.bias * side)
          const up = age * (tip - 4.905 * age)
          position.setXYZ(v, c.x + out * (c.vx - c.vz * bend),
            c.y + u * max(0, up) - .016 * (1 - u), c.z + out * (c.vz + c.vx * bend))
          axis.setXYZ(v, 0, 1, 0)
          path.setXYZW(v, side, 2 + u, c.z + .11 * side, c.t - .13 * u)
          flux.setXYZ(v++, 1 - life, .5 + .5 * u, 0)
        }
        if (j) link()
      }
      knot(c, age, -.72 + .31 * c.bias, life)
      knot(c, age, c.bias, life)
      knot(c, age, .72 + .31 * c.bias, life)
    }
    // Wider films can overlap a stone even when their particle centres
    // are clear. Seat those vertices on the same boundary as the solve.
    for (const body of flow.obstacles) {
      const { x, y, z, rx, ry, rz } = body
      const xyz = position.array
      for (let k = 0; k < 3 * v; k += 3) {
        const dx = xyz[k] - x
        if (Math.abs(dx) >= rx) continue
        const dy = xyz[k + 1] - y, dz = xyz[k + 2] - z
        const rr = (dx / rx) ** 2 + (dy / ry) ** 2 + (dz / rz) ** 2
        if (rr >= 1 || !rr) continue
        const push = 1.006 / sqrt(rr)
        xyz[k] = x + dx * push
        xyz[k + 1] = y + dy * push
        xyz[k + 2] = z + dz * push
      }
    }
    geometry.setDrawRange(0, n)
    geometry.index.needsUpdate = true
    for (const attr of [position, path, flux, axis]) changedItems(attr, v)
  }
  return { geometry, update }
}
