import { ledgeFront, ledgeHeight, ledgeWall } from './falls-rock.js'
import { bodySection, firstContact, poolContact, divert } from './cascade-contact.js'
import { churn, drain } from './cascade-froth.js'
import { falls } from './jungle-creek.js'

const { abs, max, min, hypot, round } = Math
const clamp = (v, a, b) => max(a, min(b, v))
const cell = .043
const bead = .000006
const width = 16
const columns = width * 2 + 1
const g = 9.81

// Gather the slower boundary layer crossing the lip in short spans of
// stone. A hollow between high spots retains more than an exposed point.
// Each packet carries its share of the parent parcel all the way to water.
export function cascadeFilm(rate) {
  const dt = 1 / rate
  const onStone = drain(1, dt, true), inFlight = drain(1, dt, false)
  const channels = Array.from({ length: 2 * columns }, (_, i) => ({
    stage: i < columns ? 0 : 1, points: [], pending: 0, z: 0, air: 0, froth: 0, rough: 0, age: 0,
  }))
  const spare = []
  function reset() {
    for (const c of channels) {
      for (const p of c.points) spare.push(p)
      c.points.length = c.pending = c.age = c.z = c.rough = c.air = c.froth = 0
    }
  }

  const lip = {}, face = {}
  function feed(p, stage, x, z, speed, air, froth = 0) {
    if (abs(z - falls.z) > cell * width) return
    const edge = ledgeFront(stage, z)
    if (abs(x - edge) > .032) return
    const y = ledgeHeight(stage, edge, z, lip)
    const left = z - .026, right = z + .026
    const l = ledgeHeight(stage, ledgeFront(stage, left), left)
    const r = ledgeHeight(stage, ledgeFront(stage, right), right)
    const cut = clamp((l + r - 2 * y) * 20, -.55, 1)
    const aim = z + clamp(.45 * (l - r), -.023, .023)
    const i = clamp(round((aim - falls.z) / cell), -width, width)
    const c = channels[stage * columns + width + i]
    // A wetted outlet can pull more of the next sheet around the corner.
    // Count the previous tick's connected water only. A detached jet,
    // the other side of a fracture and this tick's pending mass cannot
    // prime the outlet. Once the tail passes, the dry threshold returns.
    let attached = 0
    for (const q of c.points) {
      if (!q.wall || q.stage !== stage) continue
      const d2 = (q.x - edge) ** 2 + (q.y - y) ** 2 + (q.z - z) ** 2
      if (d2 >= cell * cell) continue
      ledgeWall(stage, min(y - .001, q.y), q.z, face)
      if (face.block && face.block === lip.block) attached += q.volume * (1 - d2 / (cell * cell))
    }
    // Match the 3D pressure field's precision for this feedback signal.
    // Otherwise sub-resolution differences left by a departing obstacle
    // can feed the next sheet indefinitely. Keep both volumes in doubles.
    const wet = Math.fround(attached / (attached + bead))
    // The sharp turn into a deep undercut sheds a faster film sooner.
    // Slower, thinner margins can wrap around a rounded, wet corner.
    const bend = clamp((ledgeWall(stage, y - .04, z) - edge) * 16, 0, 1)
    const retained = clamp((.127 + .094 * cut - .061 * bend + .05 * wet) /
      (.32 + .43 * speed ** 2 + .34 * p.load), .018, .31)
    const volume = p.volume * retained
    p.volume -= volume
    c.z += z * volume
    c.rough += p.rough * volume
    c.air += air * volume
    c.froth += froth * volume
    c.pending += volume
  }

  function release(c, tick) {
    if (!c.pending) return
    // A starved outlet swells for a few ticks before a bead can escape.
    if (c.pending < bead && ++c.age < 4) {
      c.froth *= onStone
      return
    }
    const p = spare.pop() ?? {}
    const z = c.z / c.pending, stage = c.stage
    const x = ledgeFront(stage, z)
    p.stage = stage
    p.x = x - .004
    p.y = ledgeHeight(stage, x, z) + .012
    p.z = z
    p.born = tick
    p.volume = c.pending
    p.rough = c.rough / c.pending
    p.air = c.air / c.pending
    p.froth = c.froth / c.pending
    p.vx = -.12
    p.vz = 0
    p.vy = -.39 - .35 * p.rough
    p.wall = true
    p.run = false
    p.touch = null
    p.airborne = 0
    c.points.push(p)
    c.pending = c.age = c.z = c.rough = c.air = c.froth = 0
  }

  // A pocket held by a rock can drain more slowly than the entire
  // free-flight history. Keep its position and mass when the row wraps.
  function retain(parent, tick) {
    const s = parent.live, stage = min(1, s.stage)
    const i = clamp(round((s.z - falls.z) / cell), -width, width)
    const p = spare.pop() ?? {}
    Object.assign(p, s, { stage, born: tick, volume: parent.volume, rough: parent.rough,
      airborne: 0, wall: false, touch: s.touch ?? null })
    channels[stage * columns + width + i].points.push(p)
  }

  // Gravity projected into the local fold. The normal component of the
  // incoming velocity is lost at contact. A convex break can demand more
  // inward acceleration than a thin wet film will sustain.
  function cling(p) {
    const { stage, x, y, z } = p
    const down = min(1.93, -p.vy + dt * (g - 2.8 * p.vy ** 2))
    const nextY = y - dt * down
    const here = ledgeWall(stage, nextY, z)
    const left = ledgeWall(stage, nextY, z - .01)
    const right = ledgeWall(stage, nextY, z + .01)
    const slope = clamp((right - left) * 50, -2, 2)
    // Follow a recess while it bends across the stone. Resist jumping
    // between blocks at a lateral discontinuity.
    const offset = clamp((here - x - .004) * 28, -.8, .8)
    const vz = clamp(.82 * p.vz + (.046 - .17 * offset) * slope / (1 + slope * slope), -.32, .32)
    const nextZ = z + dt * vz
    const wall = ledgeWall(stage, nextY, nextZ)
    const turn = wall - .004 - x - p.vx * dt
    const hold = .009 + .011 / (1 + 45000 * p.volume)
    if (turn > hold || abs(wall - here) > .041 || abs(wall - x) > .048) {
      p.wall = false
      p.vx = min(-.065, p.vx)
      return
    }
    p.vx = clamp((wall - .004 - x) * rate, -.9, .91)
    p.vy = -down
    p.vz = vz
    p.x = wall - .004
    p.y = nextY
    p.z = nextZ
  }

  // Runoff that reaches another boulder fans along its crown before
  // rounding that lip too. A step down releases the film into free fall.
  function cross(p) {
    const { stage, x, z } = p
    const slope = (ledgeHeight(stage, x, z + .018) - ledgeHeight(stage, x, z - .018)) / .036
    p.vz = .92 * p.vz - .051 * clamp(slope, -1, 1)
    p.vx = min(-.65, p.vx - .033)
    const nextZ = z + p.vz * dt
    const edge = ledgeFront(stage, nextZ)
    const nextX = max(x + p.vx * dt, edge)
    const y = ledgeHeight(stage, nextX, nextZ) + .009
    if (nextX > x + .01 || y < p.y - .066) {
      p.run = false
      return
    }
    if (y > p.y + .046) {
      p.vz *= -.65
      p.y = ledgeHeight(stage, nextX, z) + .009
    } else {
      p.z = nextZ
      p.y = y
    }
    p.x = nextX
    p.vy = -.18
    if (p.x <= edge + .001) {
      p.wall = true
      p.run = false
      p.vx = -.1
      p.vy = -.51
    }
  }

  const from = {}
  function poolHit(p, level, hit, free, before = Infinity) {
    if (p.y >= falls.y + .18) return false
    let fraction = 1
    if (free) {
      fraction = poolContact(from, p, level, rate, before)
      if (fraction === undefined) return false
    } else {
      const y = level(p.x, p.z, falls.y)
      if (p.y > y) return false
      p.y = y
    }
    p.stage = 2
    p.wall = false
    hit(p, max(.1, -p.vy), undefined, fraction)
    return true
  }

  function move(p, level, bodies, hit, bounds) {
    from.x = p.x
    from.y = p.y
    from.z = p.z
    p.froth *= p.run || p.wall ? onStone : inFlight
    if (p.run) cross(p)
    else if (p.wall) cling(p)
    if (!p.wall && !p.run) {
      p.airborne += dt
      p.x += dt * p.vx
      p.y += dt * (p.vy - .5 * g * dt)
      p.z += dt * p.vz
      p.vy -= g * dt
    } else {
      p.airborne = 0
      p.air *= .976
    }
    const body = bodies.length && firstContact(from, p, bodies, .006, bounds)
    if (body) {
      // A submerged stone cannot intercept a drop after it landed.
      if (p.airborne && poolHit(p, level, hit, true, body.u)) return false
      const speed = divert(p, body, dt, Math.sign(p.z - falls.z) || 1)
      if (speed > .28 && body.obstacle.id !== p.touch) {
        p.froth = churn(p.froth, speed, p.rough)
        hit(p, speed, body)
      }
      p.touch = body.obstacle.id
      p.wall = p.run = false
    } else p.touch = null

    // A free bead can be caught again by a protruding facet below it.
    if (!p.wall && !p.run && !body) {
      const wall = ledgeWall(p.stage, p.y, p.z)
      if (p.x > wall + .033 && p.x >= ledgeFront(p.stage, p.z)) {
        // The forward edge moved under the falling bead at a notch.
        // Catch the new crown here instead of snapping to its far lip.
        const top = ledgeHeight(p.stage, p.x, p.z)
        if (p.y <= top && top < from.y + .015) {
          p.y = top
          p.run = true
          p.froth = churn(p.froth, max(.1, -p.vy), p.rough)
          hit(p, max(.1, -p.vy))
          p.y += .009
          p.vy = -.16
        } else if (p.y < top) {
          p.z = from.z
          p.vz *= -.5
        }
      } else if (p.x >= wall - .003 && p.y < ledgeHeight(p.stage, wall, p.z)) {
        const speed = max(.1, (p.x - wall + .003) * rate)
        p.x = wall - .004
        p.wall = true
        if (p.airborne > .04 && speed > .22) {
          const strike = min(speed, hypot(p.vx, p.vy))
          p.froth = churn(p.froth, strike, p.rough)
          hit(p, strike)
        }
        p.vx = 0
        p.vy = min(-.25, .57 * p.vy)
      }
    }
    if (!p.stage && p.x >= ledgeFront(1, p.z)) {
      const y = ledgeHeight(1, p.x, p.z)
      if (p.y <= y + .006 && y <= from.y + .027) {
        p.stage = 1
        p.wall = false
        p.run = true
        p.y = y
        p.froth = churn(p.froth, max(.1, -p.vy), p.rough)
        hit(p, max(.1, -p.vy))
        p.air = min(.83, p.air + .035 * p.vy ** 2)
        p.vx = -.58 - .13 * abs(p.vy)
        p.vy = -.19
        p.y += .009
      }
    }
    return !poolHit(p, level, hit, !body && !p.wall && !p.run)
  }

  function step(tick, level, bodies, hit, bounds) {
    for (const c of channels) {
      let n = 0
      for (const p of c.points) {
        if (move(p, level, bodies, hit, bounds)) c.points[n++] = p
        else spare.push(p)
      }
      c.points.length = n
      release(c, tick)
      if (!bodies.length) continue
      // A newly wetted lip or a projection onto a crown can close the
      // last millimetres of a gap under a lodged stone. Keep the film
      // on the wet perimeter at that height rather than pushing it down.
      for (const p of c.points) {
        if (bounds && (p.x < bounds.left || p.x > bounds.right || p.y < bounds.bottom || p.y > bounds.top)) continue
        seat(p, bodies)
      }
    }
  }

  function seat(p, bodies) {
    for (const solid of bodies) {
      if (Math.abs(p.x - solid.x) >= solid.rx || Math.abs(p.y - solid.y) >= solid.ry ||
          Math.abs(p.z - solid.z) >= solid.rz) continue
      const b = bodySection(solid, p.x, p.y, p.z)
      const x = (p.x - b.x) / b.rx, y = (p.y - b.y) / b.ry, z = (p.z - b.z) / b.rz
      const r2 = x * x + z * z
      if (r2 + y * y >= 1) continue
      const radius = Math.sqrt(1 - y * y)
      const scale = r2 > 1e-9 ? radius / Math.sqrt(r2) : 0
      p.x = b.x + b.rx * (scale ? scale * x : -radius)
      p.z = b.z + b.rz * z * scale
      p.wall = p.run = false
    }
  }
  return { channels, feed, retain, step, reset }
}
