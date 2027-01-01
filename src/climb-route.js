import { land } from './coast.js'
import { falls } from './jungle-creek.js'
import { walkingSurface } from './trail-stones.js'
import { nearby } from './collisions.js'
import { standingHeight, onFootprint, STEP_HEIGHT } from './rock-floor.js'

// Climb coordinates in metres: distance into the wall, elevation relative
// to the starting soles and lateral displacement along the ledge.
export function locate(route, d, side = 0) {
  return [route.x + route.dx * d - route.dz * side, route.z + route.dz * d + route.dx * side]
}

function clear(route, list, d, y, pad, side = 0) {
  const [x, z] = locate(route, d, side)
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
  // A planted pair of feet can fit on a short wet tread. Keep the
  // same cross-slope and height spread limits as a full rock landing.
  const cascade = r.cascade
  const side = cascade ? 0.12 : 0.15
  const heel = cascade ? 0.09 : 0.13
  const toe = cascade ? 0.09 : 0.19
  r.height = (d, x = 0) => {
    const [u, v] = locate(r, d, x)
    const y = shape.height(u, v)
    return (cascade ? Math.max(y, walkingSurface(u, v)) : y) - r.base
  }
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
    if (cascade && (y > 1.16 || d > 0.94)) return
    if (d - edge < (cascade ? 0.16 : 0.23) || high - y > 0.11 || y > 6.5) continue
    const left = r.height(d, -side),
      right = r.height(d, side)
    const span = [
      y,
      left,
      right,
      r.height(d - heel),
      r.height(d + toe),
      r.height(d + 0.12, 0.12),
      r.height(d + 0.12, -0.12),
    ]
    if (Math.max(...span) - Math.min(...span) > 0.215 || Math.abs(left - right) > 0.148) continue
    const [x, z] = locate(r, d)
    // From the pool the incline of the scoured bed alone isn't a grip.
    // Wait for a real tread on the rock. The final step into the feeder
    // above the falls can still straddle rock and gravel.
    if (cascade && r.base < falls.y && shape.height(x, z) < r.base + y - .001) continue
    // The last step out of the chute can straddle rock and stream bed.
    if (!cascade && y + r.base < land(x, z) + 0.06) continue
    if (!clear(r, list, d, y, 0.267)) continue
    // Locate the upper edge rather than treating the foot of a sloping
    // formation as the lip. Measure the near wall independently at the hips.
    let lip = d
    while (lip > edge && r.height(lip - 0.04) >= y - 0.16) lip -= 0.04
    if (d - lip < (cascade ? 0.075 : 0.13)) continue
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

// A clear landing alone can miss a low branch crossing the pull-up or
// an object behind the hips during the initial load against a tall wall.
export function clearAscent(r, list) {
  for (const [, d, hip, side] of r.tracks[0]) {
    if (!clear(r, list, d, Math.max(0, hip - 0.92), 0.24, side)) return false
  }
  return true
}

// A blocking face can belong to the current support. Probe along the
// attempted stride, or along the view for a deliberate Jump at rest.
export function* shelfRoutes(p, rock, heading) {
  if (!rock?.shape?.face) return
  const base = standingHeight(p)
  const cascade = !!rock.cascade
  const offset = p.z - falls.z
  if (cascade) {
    if (Math.abs(offset) > falls.width / 2 + 0.2) return
    // The waterfall has a single broad footprint. While wading, wait
    // for a riser under the next stride or the inside foot.
    if (heading !== undefined) {
      const x = p.x - 0.4 * Math.sin(heading), z = p.z - 0.4 * Math.cos(heading)
      if (rock.shape.height(x, z) < base + 0.22 &&
        (p.support || rock.shape.height(x, z - Math.sign(offset) * 0.13) < base + 0.22)) return
    }
  } else if (rock.top <= base + STEP_HEIGHT) return
  // Try straight ahead, then reach to either side. At the falls prefer
  // the open channel when both banks could support the same stride.
  const turns = cascade ? [0, 0.19, -0.19, 0.38, -0.38, 0.57, -0.57] : [0, 0.21, -0.21, 0.41, -0.41]
  for (const turn of turns) {
    const aim = (heading ?? p.yaw) + (cascade && offset <= 0 ? -turn : turn)
    const r = {
      rock, from: p.support, x: p.x, z: p.z, base, minRise: cascade ? 0.18 : STEP_HEIGHT,
      cascade, aim, dx: -Math.sin(aim), dz: -Math.cos(aim),
    }
    if ((!cascade || r.dx > 0.55) && landing(r, p.colliders)) yield r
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
