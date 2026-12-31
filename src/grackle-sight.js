import { pressure } from './grackle-day.js'
import { angle, heading, distance } from './grackle-flight.js'
import { bathBlink, bodyScale, cheekDip, sipPitch } from './grackle-posture.js'

// Reconstruct the head from the fixed-step pose instead of reading the
// previous rendered frame. Two lateral eyes leave a small rear blind area.
// Exact fields, visual range and retention are estimates for this species.
export function canSee(b, target, t, height = 0.1) {
  if (b.sleep > 0.55 || b.blink > 0.85) return false
  const { drink = 0, bathe = 0, flutter = 0, waterDepth = 0 } = b
  const dunk = cheekDip(flutter, b.bathPhase)
  // The third eyelid sweeps across during the submerged portion of a
  // bath. A bird dipping its bill can still see the nearby surface.
  if (dunk && bathBlink(dunk) > 0.85) return false
  const p = b.position
  const scale = bodyScale(b.profile)
  const yaw = b.yaw + b.headYaw * (1 - drink) * (1 - flutter)
  const end = { x: target.x, y: target.y + height, z: target.z }
  const bearing = angle(yaw, heading(p, end))
  const flat = distance(p, end)
  const reach = scale * 0.052 * (1 - drink) + 0.08 * drink + 0.023 * dunk
  const base = (0.14 + 0.015 * b.headPitch - 0.04 * bathe) * scale
  const eyeY =
    p.y + base * (1 - drink - dunk) + (waterDepth + 0.044 * scale) * drink + (waterDepth + 0.01) * dunk
  const pitch =
    Math.atan2(end.y - eyeY, flat) + (b.aim + b.pitch * 0.35) * (1 - drink) + sipPitch * drink
  if (Math.abs(bearing) > 2.83 || Math.abs(pitch) > 1.43 || flat > (b.night ? 6 : 27)) return false
  // Start at the nearer eye when looking sideways. Straight ahead, either
  // eye can pick up a target at the edge of a leaf.
  const side = bearing > 0 ? 1 : -1
  const eye = {
    x: p.x + reach * Math.sin(b.yaw),
    y: eyeY,
    z: p.z + reach * Math.cos(b.yaw),
  }
  for (const s of [side, -side]) {
    const start = {
      x: eye.x + s * 0.012 * Math.cos(yaw),
      y: eye.y,
      z: eye.z - s * 0.012 * Math.sin(yaw),
    }
    if (clearLine(b.habitat, start, end, t)) return true
    if (Math.abs(bearing) > 0.45) break
  }
  return false
}

export function clearLine(h, start, end, t) {
  const n = Math.ceil(distance(start, end) / 0.16)
  for (let i = 1; i < n; i++) {
    const u = i / n
    const x = start.x + (end.x - start.x) * u,
      z = start.z + (end.z - start.z) * u
    const y = start.y + (end.y - start.y) * u
    if (h.surface(x, z) > y || h.blocked?.(x, y, z)) return false
  }
  return !h.canopy?.occluded(start, end, t)
}

const absent = { x: 1e4, y: 1.6, z: 1e4, vx: 0, vz: 0 }

// Each bird remembers only its own sightings. The short prediction can
// direct the gaze. An older sighting can still discourage a low landing
// without pointing the head at an animal hidden by the canopy.
const walkerKey = Symbol('walker')
export function observeWalker(b, player, t) {
  const visitors = b.visitors
  visitors.length = 0
  const scan = t >= b.sightAt
  if (scan) b.sightAt = t + (b.flight ? 0.08 : 0.12)
  let target = absent,
    best = -Infinity
  b.seesPlayer = false
  function consider(key, actor) {
    let record = b.sightings.get(key)
    const close = distance(b.position, actor) < 1.25 && b.position.y < (actor.y ?? 1.62) + 1.25
    if (scan || close) {
      const head = { x: actor.x, y: actor.y ?? 1.62, z: actor.z }
      const visible =
        close ||
        (distance(b.position, head) < 22 && (canSee(b, head, t, 0) || canSee(b, head, t, -0.56)))
      if (visible) {
        record = { visible, t, last: { ...head, vx: actor.vx || 0, vz: actor.vz || 0 } }
        b.sightings.set(key, record)
      } else if (record) record.visible = false
      else return
    }
    if (!record) return
    const age = t - record.t
    if (age > 32) {
      b.sightings.delete(key)
      return
    }
    let sighting = actor
    if (!record.visible) {
      const { x, y, z, vx, vz } = record.last
      const dt = Math.min(age, 1.15)
      sighting = { x: x + vx * dt, y, z: z + vz * dt, vx: 0, vz: 0 }
    }
    visitors.push(sighting)
    if (age > 1.15) return
    const score = pressure(b, sighting, t) - (record.visible ? 0 : 4)
    if (score > best) {
      best = score
      target = sighting
      b.seesPlayer = record.visible
    }
  }
  consider(walkerKey, player)
  const animals = b.habitat.largeAnimals
  if (animals) for (const actor of animals) consider(actor, actor)
  if (scan && animals && b.sightings.size)
    for (const key of b.sightings.keys())
      if (key !== walkerKey && !animals?.has(key)) b.sightings.delete(key)
  return target
}

// Survey the actual berry at the tip of the bill, not the branch under
// the feet. A brief view in passing can guide a later feeding decision.
export function inspectFruit(b, t) {
  b.inspectAt = t + 0.38
  for (const site of b.habitat.perches) {
    if (!site.fruit || distance(b.position, site) > 13) continue
    const berry = {
      x: site.x + 0.115 * Math.sin(site.yaw),
      z: site.z + 0.115 * Math.cos(site.yaw),
      y: site.y + 0.086,
    }
    if (canSee(b, berry, t, 0)) b.crop.set(site, { ripe: b.ripe(site, t), time: t })
  }
}
