import { nearby } from './collisions.js'
import { falls } from './jungle-creek.js'
import { ledgeBack, ledgeFront, ledgeHeight, ledgeWall } from './falls-rock.js'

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

function rebound(b, x) {
  b.x = x
  b.vx *= -.28
  b.vz *= .61
  return null
}

// A single collider spans both ledges. Resolve the sloping stone
// before the broad scenery filter can swallow a throw.
export function stepCascadeStone(b, dt, colliders) {
  const { x, y, z, vx, vy, vz } = b
  b.x += vx * dt
  b.y += (vy - 4.905 * dt) * dt
  b.z += vz * dt
  b.vy -= 9.81 * dt
  if (abs(b.z - falls.z) > .8 || b.x < ledgeFront(1, b.z) - radius - .1) return null
  for (const stage of [0, 1]) {
    const lip = ledgeFront(stage, b.z)
    const back = stage ? ledgeFront(0, b.z) : ledgeBack(b.z)
    if (b.x > back || b.x < lip - radius - .1) continue
    // A low throw bounces off the face and can still splash in the pool.
    // Round the corner by the ball radius so a grazing throw cannot
    // vanish inside the crest between two substeps.
    const rise = b.y - ledgeHeight(stage, lip, b.z)
    if (vx > 0 && rise < radius && x < lip) {
      const stop = rise < 0 ? ledgeWall(stage, b.y, b.z) - radius : lip - sqrt(radius ** 2 - rise ** 2)
      if (b.x >= stop) return rebound(b, stop)
    }
    if (b.x < lip || b.vy >= 0 || b.y - radius > ledgeHeight(stage, b.x, b.z)) continue
    if (y - radius < ledgeHeight(stage, x, z)) continue
    // Refine the first downward crossing within this physics substep.
    let lo = 0, hi = dt
    for (let i = 0; i < 10; i++) {
      const t = .5 * (lo + hi)
      const bottom = y + t * (vy - 4.905 * t) - radius
      if (bottom > ledgeHeight(stage, x + vx * t, z + vz * t)) lo = t
      else hi = t
    }
    const X = x + vx * hi, Z = z + vz * hi
    if (X >= ledgeFront(stage, Z))
      return { x: X, y: ledgeHeight(stage, X, Z) + radius, z: Z, radius, id: b }
  }
  // Higher throws can glance off the steep chute behind the top step.
  // Probe the leading quadrant against the same triangles as the player.
  const nose = radius * Math.SQRT1_2
  if (vx > 0 && b.x + nose > ledgeBack(b.z) && b.x < falls.x) {
    for (const o of nearby(colliders, b.x, b.z)) {
      if (o.creek && o.shape?.height(b.x + nose, b.z) > b.y - nose) return rebound(b, x)
    }
  }
  return null
}
