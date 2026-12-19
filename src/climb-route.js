import { land } from './coast.js'
import { nearby } from './collisions.js'
import { standingHeight, onFootprint } from './rock-floor.js'

// Climb coordinates in metres: distance into the wall, elevation relative
// to the starting soles and lateral displacement along the ledge.
export function locate(route, d, side = 0) {
  return [route.x + route.dx * d - route.dz * side, route.z + route.dz * d + route.dx * side]
}

function clear(route, list, d, y, pad) {
  const [x, z] = locate(route, d)
  for (const o of nearby(list, x, z, pad)) {
    if (
      o === route.rock ||
      o === route.from ||
      o.bottom > route.base + y + 1.74 ||
      o.top <= route.base + y + 0.08 ||
      !onFootprint(o, x, z, pad)
    )
      continue
    if (!o.shape || o.shape.height(x, z) > route.base + y + 0.09) return false
  }
  return true
}

// Check the entire footprint of a landing, including both feet and the
// continuation behind the lip. A narrow spire can't support a stand.
function landing(r, list) {
  const shape = r.rock.shape
  r.height = (d, x = 0) => shape.height(...locate(r, d, x)) - r.base
  r.face = (y, x = 0) => {
    const [u, v] = locate(r, -0.55, x)
    return shape.face(u, v, r.dx, r.dz, r.base + y, 3.4) - 0.55
  }
  let edge,
    high = 0
  for (let k = 1; k <= 42; k++) {
    const d = k * 0.055
    const y = r.height(d)
    if (y < r.minRise) continue
    high = Math.max(y, high)
    if (edge === undefined) {
      edge = d
      if (edge > 1.18) return
    }
    if (d - edge < 0.23 || high - y > 0.11 || y > 6.5) continue
    const left = r.height(d, -0.15),
      right = r.height(d, 0.15)
    const span = [
      y,
      left,
      right,
      r.height(d - 0.13),
      r.height(d + 0.19),
      r.height(d + 0.12, 0.12),
      r.height(d + 0.12, -0.12),
    ]
    if (Math.max(...span) - Math.min(...span) > 0.215 || Math.abs(left - right) > 0.148) continue
    const [x, z] = locate(r, d)
    if (y + r.base < land(x, z) + 0.06 || !clear(r, list, d, y, 0.267)) continue
    // Locate the upper edge rather than treating the foot of a sloping
    // formation as the lip. Measure the near wall independently at the hips.
    let lip = d
    while (lip > edge && r.height(lip - 0.04) >= y - 0.16) lip -= 0.04
    if (d - lip < 0.13) continue
    const face = r.face(Math.min(0.72, y * 0.55))
    if (y > 1.75 && (!Number.isFinite(face) || face > 1.18 || lip < face - 0.42)) return
    const front = Number.isFinite(face) ? Math.min(lip, face) : edge
    if (front > 1.15 || lip - front > 1.15 || d > lip + 0.66) continue
    if (!clear(r, list, Math.max(0, front - 0.25), 0, 0.16) || !clear(r, list, lip, y - 0.3, 0.16))
      return
    // On broad slopes take one short step. On a steeper wall the first
    // pass finds a relatively level patch well below the absolute summit.
    r.edge = edge
    r.front = front
    r.lip = lip
    r.end = d
    r.rise = y
    r.side = left < right ? -1 : 1
    r.kind = y < 0.63 ? 'step' : y < 1.74 ? 'mantle' : 'wall'
    return r
  }
}

// Probe on a jump request or a detected mid-air contact. At contact
// test only that scan, relative to the airborne feet and travel direction.
export function findRoute(p, target, base = standingHeight(p), heading = p.yaw) {
  const candidates = []
  // Jump can still request a deliberate step on a low shelf. In the air
  // use a tighter margin to catch the descending arc.
  const minRise = target ? 0.045 : 0.13
  for (const rock of target ? [target] : p.colliders) {
    if (!rock.shape?.face || rock === p.support || rock.top < base + minRise) continue
    const x = rock.x - p.x,
      z = rock.z - p.z
    const d = Math.hypot(x, z)
    if (d > Math.max(rock.rx, rock.rz) + 1.21) continue
    const yaw = Math.atan2(-x, -z)
    const delta = Math.atan2(Math.sin(yaw - heading), Math.cos(yaw - heading))
    if (Math.abs(delta) > 1.12) continue
    const aim = heading + delta * 0.61
    candidates.push({
      rock,
      from: p.support,
      x: p.x,
      z: p.z,
      base,
      minRise,
      aim,
      dx: -Math.sin(aim),
      dz: -Math.cos(aim),
      rank: d - Math.max(rock.rx, rock.rz) + 0.35 * Math.abs(delta),
    })
  }
  candidates.sort((a, b) => a.rank - b.rank)
  for (const r of candidates) {
    if (landing(r, p.colliders)) return r
  }
}
