import { ledgeFront, ledgeHeight } from './falls-rock.js'
import { falls } from './jungle-creek.js'

const { min, max, abs, hypot, sqrt } = Math
const gravity = 9.81
const nearby = new WeakMap()

// Keep the broad phase independent of the player's static obstacle grid.
// A loose rock can enter the current at any time. The existing tufa and
// shore scans already bound the chute, so don't fill their overhangs twice.
export function fallsObstacles(player) {
  const bodies = []
  function add(id, x, y, z, rx, ry, rz) {
    if (!(rx > 0 && ry > 0 && rz > 0) || !Number.isFinite(x + y + z + rx + ry + rz)) return
    if (x + rx < 12.75 || x - rx > falls.x + .06 || abs(z - falls.z) > 1.25 + rz ||
        y + ry < falls.y - .05 || y - ry > falls.y + falls.drop + .12) return
    bodies.push({ id, x, y, z, rx, ry, rz })
  }
  for (const stone of [player.pebble, player.lodgedStone, player.sunkStone]) {
    if (!stone) continue
    const r = stone.radius ?? .046
    add(stone.id ?? stone, stone.x, stone.y, stone.z, r, r, r)
  }
  if (player.x > 12.6 && Number.isFinite(player.y)) {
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
    return { ...b, x: b.x - (steps - 1) * dx, y: b.y - (steps - 1) * dy,
      z: b.z - (steps - 1) * dz, dx, dy, dz }
  })
}

// Sweep the section centre in the moving body's unit sphere. An entering
// rock can catch an already airborne parcel, even between two 60 Hz ticks.
export function firstContact(from, to, bodies, radius) {
  let hit = null, earliest = 2
  for (const b of bodies) {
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

// Resolve relative normal velocity into an outward splash and a sliding
// film. Near the stagnation point the incoming stream supplies lateral
// pressure, strongest on the upstream side. A moving body does work too.
export function divert(s, hit, dt, side) {
  const { obstacle: b, nx, ny, nz } = hit
  const approach = nx * (s.vx - b.dx / dt) + ny * (s.vy - b.dy / dt) + nz * (s.vz - b.dz / dt)
  const speed = max(0, -approach)
  const sign = abs(nz) > .015 ? Math.sign(nz) : side
  const cross = sign * (.47 * min(4, speed) + .07) * (1 - abs(nz))
  const impulse = min(4.3, speed) - cross * nz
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

export function receiver(s, level) {
  while (s.stage < 2) {
    const edge = ledgeFront(s.stage, s.z)
    if (s.x < edge || abs(s.z - falls.z) > 1.21) {
      s.stage++
      s.run = false
      s.progress = 0
      continue
    }
    const y = ledgeHeight(s.stage, s.x, s.z)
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
