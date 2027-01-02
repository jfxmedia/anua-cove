import { crossing, crossingHeight } from './crossing.js'
import { Vector3 } from 'three'
import { clamp, smooth } from './coast.js'
import { nearby } from './collisions.js'
import { stepLength } from './gait.js'
import { standingHeight, onFootprint, STEP_HEIGHT } from './rock-floor.js'
import { walkingSurface } from './trail-stones.js'

const { abs, atan2, hypot, max, sin, PI } = Math

// Sweep the torso, the supporting shoulder and the outside shoe. Test
// the landing and the following running step before committing to flight.
function clear(p, r, side) {
  const end = r.speed * r.duration
  for (let d = 0.12; d < end + 0.45; d += 0.12) {
    const f = clamp((d / r.speed - r.takeoff) / (r.landingTime - r.takeoff))
    const sweep = smooth(0, 0.2, f) * (1 - smooth(0.76, 1, f))
    const floor = r.base + r.drop * d / end
    const head = floor + 1.78 + r.lift * 4 * f * (1 - f)
    for (const lateral of [0, -0.39 * sweep, 0.37 * sweep, 0.75 * sweep]) {
      const x = r.x + r.dx * d - r.dz * lateral * side
      const z = r.z + r.dz * d + r.dx * lateral * side
      if (!lateral && abs(walkingSurface(x, z) - floor) > (f === 1 ? 0.12 : 0.23)) return false
      for (const o of nearby(p.colliders, x, z)) {
        if (o.top < floor || o.bottom > head || !onFootprint(o, x, z)) continue
        if (f === 1 && !o.cascade) return false
        if (o !== r.rock) {
          if (!o.shape || o.shape.height(x, z) > floor + 0.12) return false
        } else {
          const y = o.shape.height(x, z) - r.base
          if (y > r.rise + 0.07 || ((f < 0.15 || f > 0.85) && y > STEP_HEIGHT)) return false
        }
      }
    }
  }
  return true
}

function plan(p, rock, base, speed, dx, dz, ahead) {
  const height = (d, side = 0) =>
    rock.shape.height(p.x + dx * d - dz * side, p.z + dz * d + dx * side) - base
  // A single look-ahead sample on the leading edge gates the scan.
  if (height(ahead) <= STEP_HEIGHT || height(ahead - 0.1) > STEP_HEIGHT) return
  let back = ahead, rise = height(ahead)
  while (height(back + 0.055) > STEP_HEIGHT) {
    back += 0.055
    rise = max(rise, height(back))
    if (back - ahead > 1.4 || rise > 1.18) return
  }
  if (rise < 0.5 || back - ahead < 0.16) return
  const middle = (ahead + back) * 0.5
  const takeoff = clamp((middle - speed * 0.32) / speed, 0.085, 0.135)
  const landingTime = 2 * middle / speed - takeoff
  const duration = landingTime + 0.14
  const stop = duration * speed
  const drop = walkingSurface(p.x + dx * stop, p.z + dz * stop) - base
  const heightAtCrest = rise - drop * middle / stop
  if (heightAtCrest < 0.63 || heightAtCrest > 1.18 || landingTime - takeoff > 0.78 ||
      abs(drop) > 0.62 || p.waterY > base + drop + 0.12) return
  const r = {
    kind: 'vault', rock, base, rise, drop, front: ahead, back, speed, dx, dz, x: p.x, z: p.z, startY: p.y,
    heading: p.heading, aim: atan2(-dx, -dz), time: 0, takeoff, landingTime, duration,
    lift: max(0.16, heightAtCrest - 0.58), pelvis: new Vector3(), hand: new Vector3(), body: [0, 0.92],
    gait: p.gaitDistance, step: stepLength(p),
  }
  // Prefer the inside foot nearest its natural strike. Mirror the vault
  // if that hand has no stable patch or the free leg would hit something.
  const strike = Math.round(r.gait / 0.75 + speed * landingTime / r.step)
  const preferred = strike % 2 ? 1 : -1
  for (const side of [preferred, -preferred]) {
    const across = -0.27 * side
    for (const d of [middle, middle - 0.1, middle + 0.1]) {
      const y = height(d, across)
      if (abs(y - rise) > 0.095 ||
        abs(height(d - 0.052, across) - y) > 0.05 ||
        abs(height(d + 0.052, across) - y) > 0.05 ||
        abs(height(d, across + 0.045 * side) - y) > 0.05) continue
      if (!clear(p, r, side)) break
      r.side = side
      r.strike = strike + Number(side !== preferred)
      r.plant = d
      r.hand.set(r.x + dx * d - dz * across, base + y, r.z + dz * d + dx * across)
      return r
    }
  }
}

function sprintVault(p, forward, side) {
  if (forward < 0.55 || abs(side) > forward || p.pivot > 0.2 || p.climb ||
    p.airborne || p.launchIn || p.landedAgo < 0.16 || p.swimming || p.depth > 0.16 ||
    p.throwTime < 0.38 || p.running < 0.15) return false
  const speed = hypot(p.vx, p.vz)
  if (speed < 2.85) return false
  const dx = p.vx / speed, dz = p.vz / speed
  const ahead = 0.33 * speed
  const x = p.x + dx * ahead, z = p.z + dz * ahead
  const base = standingHeight(p)
  for (const rock of nearby(p.colliders, x, z)) {
    if (!rock.shape?.face || rock.stem || rock.cascade || rock === p.support ||
      (rock.shape.bounds?.max.y ?? rock.top) < base + 0.5) continue
    const r = plan(p, rock, base, speed, dx, dz, ahead)
    if (r) return r
  }
}

export function tryVault(p, forward, side, fast, blocked) {
  const r = (!blocked && fast && sprintVault(p, forward, side)) || crossing(p, forward, side, blocked)
  if (!r) return false
  p.climb = r
  p.footAim = p.autoGrip = p.blockedRock = null
  p.launchSpeed = p.lift = p.vy = p.landing = 0
  sample(p, r)
  return true
}

function sample(p, r, runout = 0) {
  const { time, takeoff, landingTime, duration, dx, dz, speed, lift, drop } = r
  const air = landingTime - takeoff
  const f = r.flight = clamp((time - takeoff) / air)
  r.phase = time / duration
  // Keep the fraction of the last physics substep beyond the clip.
  // This stride was already swept by clear(); truncating it can leave
  // a frame nearly motionless when landing on a high-refresh display.
  const d = (time + runout) * speed
  const reach = d - r.plant
  r.contact = r.plant == null ? 0 : smooth(-0.69, r.over ? -0.2 : -0.3, reach) * (1 - smooth(0.025, 0.42, reach))
  const shift = r.over ? 0 : 0.085 * r.side * sin(PI * f) ** 2
  // Fit a ballistic arc to the measured crest and exit. Cubic compression
  // before toe-off and after footstrike matches its vertical velocity.
  const load = clamp(time / takeoff)
  const absorb = clamp((time - landingTime) / (duration - landingTime))
  const y = r.over ? crossingHeight(r, d) : 4 * lift * f * (1 - f) + drop * r.phase
    - 4 * lift / air * takeoff * load * load * (1 - load)
    - 4 * lift / air * (duration - landingTime) * absorb * (1 - absorb) ** 2
  r.body[1] = 0.92 + y
  p.x = r.x + dx * d - dz * shift
  p.z = r.z + dz * d + dx * shift
  r.pelvis.set(p.x, r.base + r.body[1], p.z)
  const turn = r.aim - r.heading
  p.heading = r.heading + atan2(sin(turn), Math.cos(turn)) * smooth(0, r.over ? 0.14 : takeoff, time)
  p.y = r.base + 1.62 + y - (r.over ? 0.08 * r.effort : 0.16) * sin(PI * f) ** 2 +
    (r.startY - r.base - 1.62) * (1 - smooth(0, r.over ? 0.14 : takeoff, time))
  p.gaitDistance = time < landingTime
    ? r.gait + (r.strike * 0.75 - r.gait) * time / landingTime
    : 0.75 * (r.strike + (time + runout - landingTime) * speed / r.step)
}

export function advanceVault(p, dt, level, time) {
  const r = p.climb
  const prior = r.time, x = p.x, z = p.z
  r.time = Math.min(r.duration, prior + dt)
  sample(p, r, prior + dt - r.time)
  p.distance += hypot(p.x - x, p.z - z)
  p.waterY = level
  p.depth = max(0, level - standingHeight(p))
  if (prior < r.landingTime && r.time >= r.landingTime) {
    p.step = r.strike
    const d = r.landingTime * r.speed + 0.27
    p.strike(r.x + d * r.dx + 0.06 * r.side * r.dz, r.z + d * r.dz - 0.06 * r.side * r.dx,
      r.aim, -r.side, time - (r.time - r.landingTime), r.over ? 1.08 + 0.3 * r.effort : 1.38)
  }
  if (r.time === r.duration) {
    p.climb = p.support = p.departed = null
    if (r.over) {
      p.vx = r.dx * r.speed
      p.vz = r.dz * r.speed
    }
    p.pivot = 0
  }
}
