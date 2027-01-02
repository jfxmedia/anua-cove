import { Vector3 } from 'three'
import { clamp, smooth } from './coast.js'
import { nearby } from './collisions.js'
import { stepLength } from './gait.js'
import { onFootprint, standingHeight, STEP_HEIGHT, WAIST_HEIGHT } from './rock-floor.js'
import { walkingSurface } from './trail-stones.js'

const { abs, cos, sin, hypot, max, min } = Math
const spacing = 0.05

function top(o, x, z) {
  if (o.shape) return o.shape.height(x, z)
  return onFootprint(o, x, z, 0) ? (o.crossingTop ?? o.top) : -Infinity
}

// A short crest can leave no room for a shoe even when it's below
// step height. Measure the section along travel, including both feet.
function plan(p, rock, aim, base, blocked) {
  const dx = -sin(aim), dz = -cos(aim)
  const height = (d, side = 0) =>
    top(rock, p.x + dx * d - dz * side, p.z + dz * d + dx * side) - base
  // A close pair may have no landing between them. On a stalled
  // approach, include the next low stone in the same clearance envelope.
  const group = new Set([rock])
  let front, back, rise = 0, peak
  for (let i = 0; i <= 44; i++) {
    const d = i * spacing
    let y = max(height(d), height(d, 0.12), height(d, -0.12))
    if (blocked && rock.shape) {
      const x = p.x + dx * d, z = p.z + dz * d
      for (const o of nearby(p.colliders, x, z)) {
        if (!o.shape || o === rock || o === p.support || o.cascade || o.stem || o.travel ||
            o.top > base + WAIST_HEIGHT || o.bottom > base + STEP_HEIGHT) continue
        for (const lane of [0, -0.13, 0.13]) {
          const h = top(o, x - dz * lane, z + dx * lane)
          if (!Number.isFinite(h) || h <= walkingSurface(x, z) + 0.045) continue
          group.add(o)
          y = max(y, h - base, 0.04)
        }
      }
    }
    if (y <= 0.035) {
      if (back != null && d - back > (blocked ? 0.54 : 0.12)) break
      continue
    }
    front ??= d
    back = d
    if (y > rise) {
      rise = y
      peak = d
    }
  }
  if (!rise || rise > WAIST_HEIGHT || front > 0.88 || back - front > 1.4) return
  // Keep the normal walking gait on useful low treads and the existing
  // step-up on wide shelves. Retry rejected, shoe-width tips at contact.
  if (!blocked && back - front > (rise < 0.63 ? 0.61 : 0.98)) return
  const end = back + 0.59
  const drop = walkingSurface(p.x + dx * end, p.z + dz * end) - base
  if (abs(drop) > 0.6) return
  const effort = smooth(0.25, 0.94, rise - drop * peak / end)
  const lift = max(0.035, rise - drop * peak / end - 0.57) + 0.03 * effort
  const speed = min(clamp(hypot(p.vx, p.vz), 1.25, 3.35), end / (0.5 + 0.24 * effort))
  const duration = end / speed
  const strike = max(p.step + 1, Math.round(p.gaitDistance / 0.75 + (end - 0.21) / stepLength(p)))
  const r = {
    kind: 'vault', over: true, rock, base, front, back, rise, drop, lift, effort, end,
    x: p.x, z: p.z, dx, dz, heading: p.heading, aim, startY: p.y, speed, duration, time: 0,
    takeoff: min(0.13, 0.45 * front / speed), landingTime: (end - 0.21) / speed,
    side: strike % 2 ? 1 : -1, strike, gait: p.gaitDistance, step: stepLength(p),
    body: [0, 0.92], pelvis: new Vector3(), hand: new Vector3(),
  }
  // Only load a real surface. A slender post or a pointed stone gets
  // a tucked step instead of a palm hanging in space beside its summit.
  if (effort > 0.5 && rock.shape) {
    for (const d of [(front + back) / 2, peak]) {
      const side = -0.24 * r.side
      const y = height(d, side)
      if (abs(y - rise) > 0.1 || abs(height(d - 0.045, side) - y) > 0.06 ||
          abs(height(d + 0.045, side) - y) > 0.06) continue
      r.plant = d
      r.hand.set(p.x + dx * d - dz * side, base + y, p.z + dz * d + dx * side)
      break
    }
  }
  // Sweep both shoes, shoulders and the first stride beyond the exit.
  // Never skip a second solid, low roof or missing piece of bank.
  for (let i = 0; i <= Math.ceil((end + 0.33) / spacing); i++) {
    const d = i * spacing
    const x = p.x + dx * d, z = p.z + dz * d
    const floor = base + drop * clamp(d / end)
    const y = crossingHeight(r, min(d, end)) + base
    const landing = d >= end - 0.25
    const ground = walkingSurface(x, z)
    if (landing ? abs(ground - floor) > 0.21 : ground > y + STEP_HEIGHT) return
    for (const o of nearby(p.colliders, x, z)) {
      if (o.bottom > max(y, landing ? ground : base + rise) + 1.78 || o.top <= min(floor, ground) || o === p.support) continue
      if (group.has(o) && !landing) continue
      if (!o.shape) {
        const shoulder = 0.55 * effort
        if (onFootprint(o, x, z) || onFootprint(o, x - dz * shoulder, z + dx * shoulder) ||
            onFootprint(o, x + dz * shoulder, z - dx * shoulder)) return
        continue
      }
      for (const side of [0, -0.19, 0.19]) {
        const h = top(o, x - dz * side, z + dx * side)
        const next = d > end + 0.16
        if (h > (next ? ground + STEP_HEIGHT : landing ? ground + 0.07 : max(ground, floor) + 0.09)) return
      }
    }
  }
  return r
}

export function crossingHeight(r, d) {
  const up = smooth(0, r.front + 0.18, d)
  const down = smooth(r.back - 0.12, r.end - 0.12, d)
  return r.drop * smooth(0, r.end, d) + r.lift * up * (1 - down)
}

export function crossing(p, forward, side, blocked) {
  if (forward < 0.12 || abs(side) > forward || p.pivot > 0.2 || p.landedAgo < 0.16 ||
      p.swimming || p.throwTime <= 0.38 || p.airborne || p.launchIn) return
  const aim = p.yaw + Math.atan2(-side, forward)
  const dx = -sin(aim), dz = -cos(aim)
  const base = standingHeight(p)
  if (blocked) {
    for (const turn of [0, 0.18, -0.18, 0.34, -0.34, 0.41, -0.41]) {
      const r = plan(p, blocked, aim + turn, base, true)
      if (r) return r
    }
    return
  }
  if (p.vx * dx + p.vz * dz < 0.55 || p.autoGrip?.rejected) return
  // A rejected lip can stay under the probe across many substeps.
  // Only rescan after the probe has moved by most of one sample.
  const last = p.crossProbe
  if (last && cos(last.aim - aim) > 0.999 && hypot(p.x - last.x, p.z - last.z) < 0.04) return
  // Only open a search when the next stride first meets a lip.
  const x = p.x + dx * 0.82, z = p.z + dz * 0.82
  for (const o of nearby(p.colliders, x, z)) {
    if (o.stem || o.cascade || o === p.support || o.travel || o.bottom > base + WAIST_HEIGHT ||
        o.top < base + 0.09 || o.top > base + WAIST_HEIGHT + 0.1 ||
        top(o, x, z) <= base + 0.08 || top(o, x - dx * 0.05, z - dz * 0.05) > base + 0.08) continue
    p.crossProbe = { aim, x: p.x, z: p.z }
    const r = plan(p, o, aim, base, false)
    if (r) return r
  }
}
