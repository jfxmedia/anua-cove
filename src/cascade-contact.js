import { ledgeFront, ledgeHeight } from './falls-rock.js'
import { falls } from './jungle-creek.js'

const { min, max, abs, hypot, sqrt } = Math
const gravity = 9.81
const nearby = new WeakMap()

// Keep the broad phase independent of the player's static obstacle grid.
// A loose rock can enter the current at any time. The existing tufa and
// shore scans already bound the chute, so don't fill their overhangs twice.
export function fallsObstacles(player, pose) {
  const bodies = []
  function add(id, x, y, z, rx, ry, rz, segment) {
    if (!(rx > 0 && ry > 0 && rz > 0) || !Number.isFinite(x + y + z + rx + ry + rz)) return
    if (x + rx < 12.75 || x - rx > falls.x + .06 || abs(z - falls.z) > 1.25 + rz ||
        y + ry < falls.y - .05 || y - ry > falls.y + falls.drop + .12) return
    bodies.push({ id, x, y, z, rx, ry, rz, ...segment })
  }
  for (const stone of [player.pebble, player.lodgedStone, player.sunkStone]) {
    if (!stone) continue
    const r = stone.radius ?? .046
    add(stone.id ?? stone, stone.x, stone.y, stone.z, r, r, r)
  }
  if (pose) {
    // Capture both endpoints by value. The box only culls candidates.
    // A bent elbow or an open stride leaves a real passage for the jet.
    for (const { from, a, b, radius } of pose) {
      const hx = .5 * (b.x - a.x), hy = .5 * (b.y - a.y), hz = .5 * (b.z - a.z)
      add('traveler:' + from.name, a.x + hx, a.y + hy, a.z + hz,
        radius + abs(hx), radius + abs(hy), radius + abs(hz),
        { limb: from.name, radius, hx, hy, hz, dx: 0, dy: 0, dz: 0, dhx: 0, dhy: 0, dhz: 0 })
    }
  } else if (player.x > 12.6 && Number.isFinite(player.y)) {
    // The head and shoulders may be in the lower jet even with both feet
    // still on the shallow bed. Coordinates are relative to the eye.
    add('head', player.x, player.y - .01, player.z, .128, .155, .128)
    add('body', player.x, player.y - .76, player.z, .222, .84, .222)
  }
  const list = player.colliders
  if (list) {
    let cache = nearby.get(list)
    if (cache?.length !== list.length) {
      cache = { length: list.length, rocks: list.filter(o => o.kind === 'rock' && !o.creek) }
      nearby.set(list, cache)
    }
    for (const rock of cache.rocks) {
      if (abs(rock.x - 14.25) > 1.6 + rock.rx || abs(rock.z - falls.z) > 1.25 + rock.rz) continue
      const bounds = rock.shape?.bounds
      if (bounds) {
        const { min: lo, max: hi } = bounds
        add(rock, (lo.x + hi.x) / 2, (lo.y + hi.y) / 2, (lo.z + hi.z) / 2,
          (hi.x - lo.x) / 2, (hi.y - lo.y) / 2, (hi.z - lo.z) / 2)
      } else {
        const bottom = rock.bottom ?? rock.top - 2 * min(rock.rx, rock.rz)
        add(rock, rock.x, (rock.top + bottom) / 2, rock.z, rock.rx, (rock.top - bottom) / 2, rock.rz)
      }
    }
  }
  return bodies
}

// Interpolate the obstacle, not the resulting particle displacement.
// Store values rather than mutable actor positions for multi-tick frames.
export function sweepBodies(before, after, steps = 1) {
  return after.map(b => {
    const a = before.find(o => o.id === b.id) ?? b
    const span = hypot(b.x - a.x, b.y - a.y, b.z - a.z)
    const f = span < .4 * steps ? 1 / steps : 0
    const dx = (b.x - a.x) * f, dy = (b.y - a.y) * f, dz = (b.z - a.z) * f
    const body = { ...b, x: b.x - (steps - 1) * dx, y: b.y - (steps - 1) * dy,
      z: b.z - (steps - 1) * dz, dx, dy, dz }
    if (b.limb) {
      body.dhx = (b.hx - a.hx) * f
      body.dhy = (b.hy - a.hy) * f
      body.dhz = (b.hz - a.hz) * f
      body.hx -= (steps - 1) * body.dhx
      body.hy -= (steps - 1) * body.dhy
      body.hz -= (steps - 1) * body.dhz
      body.rx = b.radius + abs(body.hx)
      body.ry = b.radius + abs(body.hy)
      body.rz = b.radius + abs(body.hz)
    }
    return body
  })
}

// Bound every swept body once per tick. Include motion of both ends
// of a rotating segment and a margin for contact tolerance. This is a
// rejection test only. Surviving pairs retain their exact evaluation order.
export function sweptBounds(bodies) {
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity
  for (const b of bodies) {
    const x = b.rx + abs(b.dx) + abs(b.dhx ?? 0) + .00002
    const y = b.ry + abs(b.dy) + abs(b.dhy ?? 0) + .00002
    left = min(left, b.x - x)
    right = max(right, b.x + x)
    bottom = min(bottom, b.y - y)
    top = max(top, b.y + y)
  }
  return { left, right, bottom, top }
}

// Closest material point on the bone, with -1 and +1 at its two ends.
function along(x, y, z, hx, hy, hz) {
  const l2 = hx * hx + hy * hy + hz * hz
  return l2 ? max(-1, min(1, (x * hx + y * hy + z * hz) / l2)) : 0
}

function section(out, b, k) {
  out.x = b.x + k * b.hx
  out.y = b.y + k * b.hy
  out.z = b.z + k * b.hz
  out.dx = b.dx + k * b.dhx
  out.dy = b.dy + k * b.dhy
  out.dz = b.dz + k * b.dhz
  out.rx = out.ry = out.rz = b.radius
  return out
}

// The nearest sphere of a capsule can use the existing ellipsoid contact
// and drainage rules. Scratch is only valid until the next lookup.
const scratch = {}
export function bodySection(b, x, y, z, lag = 0) {
  if (!b.limb) return b
  const k = along(x - b.x + lag * b.dx, y - b.y + lag * b.dy, z - b.z + lag * b.dz,
    b.hx - lag * b.dhx, b.hy - lag * b.dhy, b.hz - lag * b.dhz)
  return section(scratch, b, k)
}

export function insideBody(b, x, y, z) {
  if (abs(x - b.x) >= b.rx || abs(y - b.y) >= b.ry || abs(z - b.z) >= b.rz) return false
  const s = bodySection(b, x, y, z)
  return ((x - s.x) / s.rx) ** 2 + ((y - s.y) / s.ry) ** 2 + ((z - s.z) / s.rz) ** 2 < 1
}

// Advance to the moving capsule's separating plane. Either end of the
// bone can rotate towards the water faster than its centre translates.
function limbContact(from, to, b, radius, earliest) {
  const x = to.x - b.x, y = to.y - b.y, z = to.z - b.z
  const dx = to.x - from.x - b.dx
  const dy = to.y - from.y - b.dy
  if (abs(y) > b.ry + radius + abs(dy) + abs(b.dhy)) return
  const dz = to.z - from.z - b.dz
  if (abs(z) > b.rz + radius + abs(dz) + abs(b.dhz)) return
  const r = b.radius + radius
  let u = 0
  for (let i = 0; i < 10 && u <= 1 && u < earliest; i++) {
    const t = u - 1
    const hx = b.hx + t * b.dhx, hy = b.hy + t * b.dhy, hz = b.hz + t * b.dhz
    const px = x + t * dx, py = y + t * dy, pz = z + t * dz
    const k = along(px, py, pz, hx, hy, hz)
    const ax = px - k * hx, ay = py - k * hy, az = pz - k * hz
    const distance = sqrt(ax * ax + ay * ay + az * az)
    if (distance <= r + .00001) {
      const nx = distance ? ax / distance : -1
      const ny = distance ? ay / distance : 0, nz = distance ? az / distance : 0
      // Store the contact velocity at the wrist, shin, etc. The splash
      // and wet patch outlive the temporary nearest-point calculation.
      const obstacle = section({ id: b.id, limb: b.limb }, b, k)
      return { obstacle, u, nx, ny, nz,
        x: obstacle.x + nx * r, y: obstacle.y + ny * r, z: obstacle.z + nz * r }
    }
    const closing = abs(ax * b.dhx + ay * b.dhy + az * b.dhz) - (ax * dx + ay * dy + az * dz)
    if (closing <= 0) return
    u += (distance - r) * distance / closing
  }
}

// Sweep the section centre in the moving body's unit sphere. An entering
// rock can catch an already airborne parcel, even between two 60 Hz ticks.
export function firstContact(from, to, bodies, radius, bounds) {
  if (bounds && (min(from.x, to.x) - radius > bounds.right || max(from.x, to.x) + radius < bounds.left ||
      min(from.y, to.y) - radius > bounds.top || max(from.y, to.y) + radius < bounds.bottom)) return null
  let hit = null, earliest = 2
  const travel = to.x - from.x
  for (const b of bodies) {
    if (abs(to.x - b.x) > b.rx + radius + abs(travel - b.dx) + abs(b.dhx ?? .00002)) continue
    if (b.limb) {
      const contact = limbContact(from, to, b, radius, earliest)
      if (contact) {
        hit = contact
        earliest = hit.u
      }
      continue
    }
    const rx = b.rx + radius, ry = b.ry + radius, rz = b.rz + radius
    const x = (from.x - b.x + b.dx) / rx, y = (from.y - b.y + b.dy) / ry
    const z = (from.z - b.z + b.dz) / rz
    const dx = (to.x - b.x) / rx - x, dy = (to.y - b.y) / ry - y, dz = (to.z - b.z) / rz - z
    const dot = x * dx + y * dy + z * dz
    const c = x * x + y * y + z * z - 1
    let u = 0
    if (c >= 0) {
      if (dot >= 0) continue
      const len = dx * dx + dy * dy + dz * dz
      const disc = dot * dot - len * c
      if (disc < 0) continue
      u = c / (sqrt(disc) - dot)
    }
    if (u > 1 || u >= earliest) continue
    earliest = u
    const ax = x + u * dx, az = z + u * dz
    let ay = y + u * dy
    if (!(ax || ay || az)) ay = 1
    const d = hypot(ax, ay, az)
    const nx = ax / rx, ny = ay / ry, nz = az / rz
    const n = hypot(nx, ny, nz)
    hit = { obstacle: b, u, nx: nx / n, ny: ny / n, nz: nz / n,
      x: b.x + ax * rx / d, y: b.y + ay * ry / d, z: b.z + az * rz / d }
  }
  return hit
}

// Both the curtain and free runoff travel ballistically between ticks.
// Intersect the arc with the slope of the latest pool solve. A rock can
// intercept it first, in which case leave the entire trajectory intact.
export function poolContact(from, p, level, rate, before = Infinity) {
  const y = level(p.x, p.z, falls.y)
  // Airborne or just emerging: no descending crossing. Only sample
  // the start for candidates, including an already covered parcel.
  if (p.y > y) return
  const start = level(from.x, from.z, falls.y)
  const relative = p.vy + gravity / rate - (y - start) * rate
  const disc = relative ** 2 + 2 * gravity * (from.y - start)
  // A rising parcel may need more than one tick to emerge. The
  // descending root is still ahead; don't clamp it to this endpoint.
  if (disc > 0 && relative > gravity / rate) return
  // Use the descending root even if the parcel rose and came back
  // in one tick. If it stayed covered, it arrived at the start.
  const fraction = disc > 0 ? max(0, min(1, rate * (relative + sqrt(disc)) / gravity)) : 0
  if (fraction >= before) return
  if (fraction < 1) {
    p.x = from.x + (p.x - from.x) * fraction
    p.z = from.z + (p.z - from.z) * fraction
    p.vy += gravity / rate * (1 - fraction)
    p.y = level(p.x, p.z, falls.y)
  } else p.y = y
  return fraction
}

const transferLimit = 4.3

// A quick pose change can move the wrist or knee by tens of m/s.
// Launch spray with the same limited transfer as its parent parcel.
// Preserve the jet's own incoming speed, and leave thrown stones alone.
export function sprayApproach(hit, speed, rate) {
  const b = hit?.obstacle
  if (!b?.limb || speed <= transferLimit) return speed
  const drive = (b.dx * hit.nx + b.dy * hit.ny + b.dz * hit.nz) * rate
  return min(speed, max(transferLimit, speed - drive))
}

// Resolve relative normal velocity into an outward splash and a sliding
// film. Near the stagnation point the incoming stream supplies lateral
// pressure, strongest on the upstream side. A moving body does work too.
export function divert(s, hit, dt, side) {
  const { obstacle: b, nx, ny, nz } = hit
  const approach = nx * (s.vx - b.dx / dt) + ny * (s.vy - b.dy / dt) + nz * (s.vz - b.dz / dt)
  const speed = max(0, -approach)
  const sign = abs(nz) > .015 ? Math.sign(nz) : side
  const cross = sign * (.47 * min(4, speed) + .07) * (1 - abs(nz))
  const impulse = min(transferLimit, speed) - cross * nz
  s.vx = min(.45, max(-2.45, s.vx + nx * impulse))
  s.vy = min(1.15, max(-4.7, s.vy + ny * impulse))
  s.vz = min(2.2, max(-2.2, s.vz + nz * impulse + cross))
  const remaining = (1 - hit.u) * dt
  s.x = hit.x + (s.vx - b.dx / dt) * remaining
  s.y = hit.y + (s.vy - b.dy / dt) * remaining
  s.z = hit.z + (s.vz - b.dz / dt) * remaining
  s.air = min(1, s.air + min(1, speed * .105))
  return speed
}

// Once displaced, a parcel retains its own momentum all the way to the
// pool. It can miss an entire shelf, reattach or strike another object.
export function advect(s, dt) {
  if (s.run) {
    const grade = (ledgeHeight(s.stage, s.x, s.z + .02) - ledgeHeight(s.stage, s.x, s.z - .02)) / .04
    s.vx += (-1.2 - s.vx) * .11
    s.vz = s.vz * .966 - .19 * gravity * dt * min(.85, max(-.85, grade))
    s.vy = .14 * s.vx
    s.air *= 1 - dt
  } else {
    s.vx += (-1.02 - s.vx) * .021
    s.vz *= .989
    s.vy -= gravity * dt
  }
  s.x += s.vx * dt
  s.y += s.vy * dt
  s.z += s.vz * dt
}

export function receiver(s, level, from) {
  while (s.stage < 2) {
    const edge = ledgeFront(s.stage, s.z)
    if (s.x < edge || abs(s.z - falls.z) > 1.21) {
      s.stage++
      s.run = false
      s.progress = 0
      continue
    }
    const y = ledgeHeight(s.stage, s.x, s.z)
    // A parcel pushed across a fracture can encounter a vertical side
    // before it reaches the crown. Keep the tangential travel instead
    // of lifting the water onto a higher block.
    if (from && y > from.y + .01) {
      const along = ledgeHeight(s.stage, s.x, from.z)
      if (along <= from.y + .01) {
        s.z = from.z
        s.vz = 0
        continue
      }
      const across = ledgeHeight(s.stage, from.x, s.z)
      if (across <= from.y + .01) {
        s.x = from.x
        s.vx = 0
        continue
      }
    }
    if (s.y > y + .045) {
      s.run = false
      return
    }
    const hit = !s.run && s.vy < 0
    s.y = y + .03
    s.run = true
    s.progress = min(1, .26 + 2.6 * (s.x - edge))
    return hit ? y : undefined
  }
  const y = level(s.x, s.z, falls.y)
  if (s.y <= y) return y
}
