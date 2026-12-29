import { nearby } from './collisions.js'
import { falls } from './jungle-creek.js'
import { ledgeFront } from './falls-rock.js'

const radius = .15
const { abs, hypot, max, min, sqrt, tan } = Math

// A throw aimed through the cascade needs a longer arc than the short
// beach toss. Compensate for gravity and the hand's offset at the lower
// shelf. Both height and lateral placement still follow the camera ray.
export function aimCascadeStone(player, b, dx, dz) {
  if (dx <= 0 || player.swimming) return
  const x = ledgeFront(1, falls.z) + .33
  const range = (x - player.x) / dx
  if (range < .6 || range > 5.5) return
  const z = player.z + range * dz
  const y = player.y + range * tan(player.pitch)
  if (abs(z - falls.z) > .9 || y < falls.y || y > falls.y + falls.drop + .18) return
  // Even a close lob must clear the hand before it reaches the ledge.
  const flight = max(.3, hypot(x - b.x, z - b.z) / min(6.4, 3.5 + .7 * range))
  b.vx = (x - b.x) / flight
  b.vz = (z - b.z) / flight
  b.vy = (y - b.y) / flight + 4.905 * flight
  b.radius = radius
}

// Cast the lower hemisphere onto the same triangles the player walks on.
// The ball can bridge a fracture with its centre above empty space. The
// leading rim catches glances against the steep rock behind a landing.
function ring(r, samples, leading = false) {
  const points = []
  for (let j = 0; j < samples; j++) {
    const a = j * Math.PI * 2 / samples
    const dx = r * Math.cos(a)
    if (!leading || dx >= -.001) points.push([dx, r * Math.sin(a), sqrt(radius ** 2 - r ** 2)])
  }
  return points
}
const cap = [[0, 0, radius], ...ring(.046, 12), ...ring(.093, 12)]
const hemisphere = [...cap, ...ring(.138, 12, true), ...ring(.149, 24, true)]

function sweep(faces, x, y, z, vx, vy, vz, dt) {
  const probes = vx > 0 ? hemisphere : cap
  const unsupported = (x, y, z) => !faces.some(face => face.height(x, z) > y - 1.35 * radius)
  // Refine only the contacts reached within this substep. A throw over
  // a clear segment should do no bisections at all.
  function hit(probes, t, collect) {
    const X = x + vx * t, Y = y + t * (vy - 4.905 * t), Z = z + vz * t
    const clear = vx <= 0 && unsupported(X, Y, Z)
    for (const probe of probes) {
      const [dx, dz, h] = probe
      if (clear && dx > .01) continue
      for (const face of faces) {
        if (face.height(X + dx, Z + dz) < Y - h) continue
        if (!collect) return probe
        collect.push(probe)
        break
      }
    }
  }
  const touching = []
  let lo = 0, hi = dt
  // Catch the short contact window on the far side of a crack just
  // after the ball has glanced off a higher block.
  if (vx < 0) hit(probes, dt * .5, touching)
  if (touching.length) hi = dt * .5
  else hit(probes, dt, touching)
  let probe = touching[0]
  if (!probe) return null
  for (let i = 0; i < 11; i++) {
    const t = .5 * (lo + hi)
    const q = hit(touching, t)
    if (q) {
      hi = t
      probe = q
    } else lo = t
  }
  const [dx, dz, h] = probe
  const X = x + vx * hi, Y = y + hi * (vy - 4.905 * hi), Z = z + vz * hi
  // A front corner can clip the ball above the pool. A sideways point
  // of support in the fracture can still hold it up.
  const glance = h < .5 * radius || vy - 9.81 * hi > 0 ||
    (dx > .01 && unsupported(X, Y, Z))
  return { x: X, y: Y, z: Z, t: hi, dx, dz, glance }
}

// Refine the point of support on the tilted face around the first probe.
// A steep joint above the ball's underside is a side wall, not support.
function settle(faces, hit, id) {
  const { x, y, z } = hit
  let { dx, dz } = hit, top = y
  for (const step of [.028, .014, .007]) {
    const cx = dx, cz = dz
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const u = cx + i * step, v = cz + j * step
      const h2 = radius ** 2 - u * u - v * v
      if (h2 <= 0) continue
      const h = sqrt(h2)
      for (const face of faces) {
        const support = face.height(x + u, z + v) + h
        if (support > top && support < y + .02) {
          top = support
          dx = u
          dz = v
        }
      }
    }
  }
  return { x, y: top, z, radius, id }
}

export function stepCascadeStone(b, dt, colliders) {
  const { x, y, z, vx, vy, vz } = b
  b.x += vx * dt
  b.y += (vy - 4.905 * dt) * dt
  b.z += vz * dt
  b.vy -= 9.81 * dt
  if (abs(b.z - falls.z) > 1.25 || b.x < falls.x - 2.5 || b.x > falls.x + .4) return null
  const faces = []
  for (const o of nearby(colliders, b.x, b.z)) {
    if (!o.creek || !o.shape) continue
    const { min, max } = o.shape.bounds
    if (b.y - radius < max.y && b.x + radius >= min.x && b.x - radius <= max.x &&
        b.z + radius >= min.z && b.z - radius <= max.z) faces.push(o.shape)
  }
  if (!faces.length) return null
  let hit = sweep(faces, x, y, z, vx, vy, vz, dt)
  if (vx > 0 && hit?.glance) {
    b.bounceTime = hit.t
    // Impact on one side also deflects the rebound laterally.
    b.vx *= -.46
    b.vz = .4 * vz - .33 * hypot(vx, vz) * hit.dz / radius
    // The remaining fraction of this substep can already reach a lower
    // block. Reuse the same collision time for water entry in Walker.
    hit = sweep(faces, hit.x, hit.y, hit.z, b.vx, vy - 9.81 * hit.t, b.vz, dt - hit.t)
  }
  return hit && !hit.glance ? settle(faces, hit, b) : null
}
