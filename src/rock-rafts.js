import { clamp, rng, smooth } from './coast.js'
import { creekAt, falls, landing, pool } from './jungle-creek.js'
import { flowFraction } from './rain-cycle.js'

const { sqrt, hypot, sin, cos, min, max, atan2, PI } = Math
export const raftCapacity = 48
const rate = 20, dt = 1 / rate, minArea = .024 ** 2, maxArea = .13 ** 2
const near = 9.5, far = near + 1.5

// Wet foam is a surface transport problem, not a new bulk-water solver.
// See Wretborn, Flynn & Stomakhin (SIGGRAPH 2022), section 5 on separation
// of wet bubbles. Approximate a group by its area, age and local drift.
// No secondary feedback to pressure, water volume or player collisions.

function upperFloor(rocks, x, z) {
  let height = -Infinity
  for (const rock of rocks) height = max(height, rock.shape.height(x, z))
  return height
}

// The downstream-facing contact line on the REAL emerged rocks gives
// sheltered seeds; do not sample or draw an authored ring around a stone.
// A horizontal face hit has to be reachable from the open surface with
// room for a small packet, including beneath a wide overhang.
function survey(colliders) {
  const rocks = (colliders ?? []).filter(o => o.creek && o.shape?.face && o.shape?.height &&
    o.shape.bounds.max.y >= falls.y - .08 && o.shape.bounds.min.x < falls.x &&
    o.shape.bounds.max.x > pool.x && Math.abs(o.z - falls.z) < 3.4)
  const sites = []
  for (const side of [-1, 1]) {
    const candidates = []
    for (let d = .76; d <= 2.25; d += .13) {
      const z = falls.z + side * d
      let reach = Infinity
      for (const o of rocks) reach = min(reach, o.shape.face(pool.x, z, 1, 0, falls.y))
      const edge = pool.x + reach
      if (!(reach > .65 && edge < landing + .35)) continue
      const x = edge - .075, c = creekAt(x, z)
      if (!c || c.depth < .09 || c.level !== falls.y) continue
      if (upperFloor(rocks, x, z) > falls.y - .012 ||
          upperFloor(rocks, x - .14, z) > falls.y - .012) continue
      candidates.push({ x, z, edge, side, score: d + .24 * Math.abs(x - landing) })
    }
    candidates.sort((a, b) => a.score - b.score)
    for (let count = 0; count < 3 && candidates.length;) {
      const a = candidates.shift()
      if (sites.some(b => hypot(b.x - a.x, b.z - a.z) < .28)) continue
      sites.push(a)
      count++
    }
  }
  return { rocks, sites }
}

export function rockRafts(creek) {
  const parcels = Array.from({ length: raftCapacity }, () => ({ area: 0, displayArea: 0, previous: {}, sample: {} }))
  const visible = [], jet = {}, stats = { sites: 0, emitted: 0, split: 0, merged: 0, released: 0, retained: 0, live: 0 }
  let rocks, sites, source, tick, random, inputCredit = 0

  function reset() {
    for (const p of parcels) { p.area = p.displayArea = 0; p.merging = null }
    visible.length = 0
    tick = undefined
    inputCredit = 0
    for (const key in stats) if (key !== 'sites') stats[key] = 0
  }

  function position(x, z) {
    const c = creekAt(x, z)
    if (!c || c.level !== falls.y || c.depth <= .035 || !creek.inPool(x, z)) return NaN
    const y = creek.level(x, z, falls.y)
    return upperFloor(rocks, x, z) < y - .004 ? y : NaN
  }

  function put(site, t, initial, q) {
    const p = parcels.find(p => p.area === 0 && !p.merging)
    if (!p) return null
    const seed = random(), theta = random() * 2 * PI, radius = .039 + .055 * random()
    let x, z, y
    if (q) {
      x = q.x; z = q.z; y = position(x, z)
    } else {
      // Bubbles rise into the wake and are captured by the low-velocity
      // boundary; births need a clear receiving surface, not a rock.
      x = site.x - .005 - .075 * random()
      z = site.z + .15 * sin(theta)
      y = position(x, z)
      if (!Number.isFinite(y)) {
        x = site.x; z = site.z
        y = position(x, z)
      }
    }
    if (!Number.isFinite(y)) return null
    p.x = x; p.y = y; p.z = z
    p.radius = radius
    p.aspect = 1.05 + .35 * random()
    p.angle = theta
    p.seed = seed
    p.alpha = 0; p.air = .72 + .27 * random()
    p.area = radius * radius
    p.displayArea = q ? 0 : p.area
    p.merging = null
    p.birth = t - (initial ? .45 + 1.5 * random() : 0)
    p.life = 3.8 + 5 * random()
    p.hold = .65 + .32 * random()
    p.orbit = .065 + .08 * random()
    p.site = site; p.vx = p.vz = p.shear = 0
    p.released = false
    p.splitAfter = t + .6 + .55 * random()
    remember(p)
    stats.emitted++
    return p
  }

  function start(t) {
    random = rng(978724 + Math.floor(t / 360) * 43)
    const flow = flowFraction(t)
    const n = 1 + Math.floor(flow * 3)
    for (let j = 0; j < n; j++)
      for (const site of sites) put(site, t, true)
  }

  function remember(p) {
    const a = p.previous
    a.x = p.x; a.z = p.z; a.angle = p.angle; a.aspect = p.aspect; a.area = p.displayArea
  }

  function advance(t) {
    for (const p of parcels) if (p.area || p.merging) remember(p)
    const flow = flowFraction(t)
    // Guide newly risen foam into both flanks of the actual plunge.
    // The base input follows discharge; the impact field adds only a
    // local pulse, not a second simulated source. Sparse under low flow.
    inputCredit += dt * (.42 + 2.6 * flow) * min(1, sites.length / 2)
    if (inputCredit >= 1) {
      inputCredit -= 1
      put(sites[Math.floor(random() * sites.length)], t, false)
    }
    for (const p of parcels) {
      if (!p.area) continue
      const age = t - p.birth, c = creekAt(p.x, p.z)
      if (!c || age > p.life) { p.area = 0; continue }
      const { site } = p
      const lifted = creek.jetDrift(p.x, p.z, jet)
      const jx = lifted ? jet.x : 0, jz = lifted ? jet.z : 0, spin = lifted ? jet.spin : 0
      const strength = hypot(jx, jz), gain = 1 / sqrt(1 + 4 * strength * strength)
      const u = c.vx * flow + jx * gain, v = c.vz * flow + jz * gain
      let targetX = u, targetZ = v
      const rx = p.x - site.x + .035 * sin(2.9 * t + p.seed * 6),
        rz = p.z - site.z + .031 * cos(1.7 * t + p.seed * 3)
      const r = hypot(rx, rz)
      // A recirculating lee cell slows the current, but packs arriving
      // at its margins slip away under the jet's fluctuating shear.
      const strain = Math.abs(spin * gain) + .65 * strength +
        flow * (.72 + .62 * smooth(.07, .20, r))
      if (!p.released && (r > .4 || age > p.life * (.53 + .2 * p.seed) ||
          strain * (.34 + .20 * p.seed) > p.hold)) {
        stats.released++
        p.released = true
      }
      const eddy = p.released ? 0 : (1 - smooth(.16, .38, r)) * p.hold
      const omega = site.side * (.85 + .48 * flow + .25 * sin(t * 2 + p.seed * 6))
      const spring = 3.6 * (p.orbit - r) / max(.06, r)
      targetX = u * (1 - eddy) + eddy * (rx * spring - rz * omega)
      targetZ = v * (1 - eddy) + eddy * (rz * spring + rx * omega)
      // Gradual response limits displacements at a wild impact.
      p.vx += .38 * (clamp(targetX, -.65, .65) - p.vx)
      p.vz += .38 * (clamp(targetZ, -.65, .65) - p.vz)
      let x = p.x + p.vx * dt, z = p.z + p.vz * dt
      let y = position(x, z)
      if (!Number.isFinite(y)) {
        // Slip around a rock rather than crossing a submerged triangle
        // or teleporting back to the spawn. Check both tangents.
        x = p.x
        y = position(x, z)
        if (!Number.isFinite(y)) {
          x += p.vx * dt
          z = p.z
          y = position(x, z)
          p.vz *= -.22
        } else p.vx *= -.22
      }
      if (Number.isFinite(y)) { p.x = x; p.z = z; p.y = y }
      else {
        // If the water level drops below a trapped centre, give up the
        // packet there instead of flashing a dry mark.
        y = position(p.x, p.z)
        if (!Number.isFinite(y)) { p.area = 0; continue }
        p.y = y
        p.vx *= -.22; p.vz *= -.22
      }
      p.shear += .22 * (strain - p.shear)
      p.air *= Math.exp(-dt * (.067 + .055 * flow + (p.released ? .18 : 0)))
      p.area *= 1 - dt * (.035 + .04 * flow + (p.released ? .16 : 0))
      if (p.area < minArea) { p.area = 0; continue }
      const speed = hypot(p.vx, p.vz), targetAngle = speed > .02 ? atan2(p.vz, p.vx) : p.angle
      // An ellipse is invariant under a half-turn, so interpolate its
      // axis across the short arc. Preserve area as the mat neck extends.
      p.angle += .15 * atan2(sin(2 * (targetAngle - p.angle)), cos(2 * (targetAngle - p.angle))) * .5
      p.aspect += .19 * ((1.05 + .95 * smooth(.18, 1.5, p.shear) + .75 * smooth(.02, .4, speed)) - p.aspect)
      if (p.area > .071 ** 2 && t > p.splitAfter && p.shear > .62 + .40 * p.seed) {
        // A sheared neck becomes two rafts with complementary area.
        // Put the child ahead of the parent, following the actual flow.
        const theta = p.angle + (p.seed < .5 ? PI : 0)
        const distance = 1.08 * sqrt(p.area)
        const child = put(site, t, false, { x: p.x + distance * cos(theta), z: p.z + distance * sin(theta) })
        if (child) {
          child.area = p.area * (.29 + .22 * p.seed)
          p.area -= child.area
          child.vx = p.vx + .06 * cos(theta); child.vz = p.vz + .06 * sin(theta)
          child.air = p.air; child.life = max(.8, p.life - age)
          child.hold = p.hold; child.released = p.released
          p.splitAfter = child.splitAfter = t + 1.2
          stats.split++
        }
      }
    }
    // Same lee, relaxed local shear, gentle relative motion and actual
    // overlap: neighboring bubble groups can connect again. No all-pairs
    // water pressure work. The maximum here is only 1,128 cheap checks.
    for (let i = 0; i < parcels.length; i++) {
      const a = parcels[i]
      if (!a.area || a.released || a.shear > 1.6 || t - a.birth < .45 || t < a.splitAfter) continue
      for (let j = i + 1; j < parcels.length; j++) {
        const b = parcels[j]
        if (!b.area || b.released || t - b.birth < .45 || t < b.splitAfter || a.site !== b.site) continue
        if (a.area + b.area > maxArea || hypot(a.vx - b.vx, a.vz - b.vz) > .12) continue
        const dx = b.x - a.x, dz = b.z - a.z, reach = .83 * (sqrt(a.area) + sqrt(b.area))
        if (dx * dx + dz * dz >= reach * reach) continue
        const m = a.area + b.area, w = b.area / m
        const x = a.x + w * dx, z = a.z + w * dz, y = position(x, z)
        if (!Number.isFinite(y)) continue
        a.x = x; a.y = y; a.z = z
        a.air += w * (b.air - a.air)
        a.area = m
        a.splitAfter = t + .43
        b.area = 0
        b.merging = a
        b.mergeSeed = a.seed
        stats.merged++
        break
      }
    }
    // Keep both silhouettes through a breakup/reconnection. Their area
    // transfers at the same rate, so no frame gains a second full raft.
    for (const p of parcels) {
      if (!(p.area || p.merging)) { p.displayArea = 0; continue }
      p.displayArea += .2 * (p.area - p.displayArea)
      if (p.merging) {
        const a = p.merging
        if (a.seed === p.mergeSeed && a.area) {
          const x = p.x + .18 * (a.x - p.x), z = p.z + .18 * (a.z - p.z)
          if (Number.isFinite(position(x, z))) { p.x = x; p.z = z }
        }
        if (p.displayArea < minArea * .08) {
          p.displayArea = 0
          p.merging = null
        }
      }
    }
  }

  // Called once after scenery registration, before presenting the
  // first view. A matching Walker.colliders reference reuses this survey.
  function prepare(colliders) {
    if (source === colliders && sites) return
    reset()
    source = colliders
    ;({ rocks, sites } = survey(source))
    stats.sites = sites.length
  }

  function step(t, player) {
    const distance = player ? hypot(player.x - pool.x, player.z - pool.z) : Infinity
    if (distance > far) {
      if (tick !== undefined) reset()
      return visible
    }
    prepare(player.colliders)
    if (!sites.length) return visible
    const i = Math.floor(t * rate + 1e-6)
    // A seek or wide hitch resets only this cosmetic surface population,
    // never the waterfall or creek. Up to four ticks of work per frame.
    if (tick === undefined || i < tick || i - tick > 4) {
      reset()
      tick = i
      start(tick / rate)
    } else while (tick < i) advance(++tick / rate)
    visible.length = 0
    stats.retained = 0; stats.live = 0
    for (const p of parcels) {
      if (!(p.area || p.merging)) continue
      if (p.area) stats.live++
      const a = p.previous, b = p.sample
      const f = clamp(t * rate - tick, 0, 1)
      b.x = a.x + f * (p.x - a.x)
      b.z = a.z + f * (p.z - a.z)
      b.y = position(b.x, b.z)
      if (!Number.isFinite(b.y)) continue
      b.area = max(0, a.area + f * (p.displayArea - a.area))
      b.radius = sqrt(b.area)
      if (b.radius < .009) continue
      b.aspect = a.aspect + f * (p.aspect - a.aspect)
      b.angle = a.angle + f * (p.angle - a.angle)
      b.seed = p.seed; b.air = p.air; b.site = p.site; b.released = p.released
      const age = max(0, t - p.birth)
      b.alpha = smooth(0, .36, age) * (1 - smooth(.7 * p.life, p.life, age)) *
        (1 - smooth(near, far, distance))
      if (b.alpha <= .002) continue
      // Count actual forward overlap of the ellipse with rock only in
      // integrated tests; the renderer uses depth to clip it.
      if (!p.released && hypot(b.x - p.site.x, b.z - p.site.z) < .14) stats.retained++
      visible.push(b)
    }
    return visible
  }
  // Impulses from a foot or stone open a local gap in the patch.
  // Keep the velocity bounded even for two impacts in one tick. The
  // normal drift integrator damps it; no extra bubbles are created.
  function splash(x, z, power) {
    if (tick === undefined || !(power > 0) || !creek.inPool(x, z)) return
    for (const p of parcels) {
      if (!p.area) continue
      const dx = p.x - x, dz = p.z - z, d = hypot(dx, dz)
      if (d >= .4) continue
      const impulse = min(1, power) * (1 - smooth(.03, .4, d))
      const gain = .48 * impulse / max(.012, d)
      p.vx = clamp(p.vx + dx * gain, -.65, .65)
      p.vz = clamp(p.vz + dz * gain, -.65, .65)
      p.shear = max(p.shear, 1.8 * impulse)
      if (!p.released && impulse > p.hold * .85) {
        p.released = true
        stats.released++
      }
    }
  }
  return { prepare, step, splash, reset, stats }
}
