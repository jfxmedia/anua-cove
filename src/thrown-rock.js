import { flowFraction } from './rain-cycle.js'
import { clamp, land, rng, smooth } from './coast.js'
import { nearby } from './collisions.js'
import { creekAt } from './jungle-creek.js'

const { atan2, cos, sin, hypot, PI } = Math

// Ellipsoid fitted to the normalized pebble asset after its world scale.
// Keep its volume constant as the narrow and broad faces turn into the water.
const rx = .5114 * .127 / 2, ry = .2258 * .21 / 2, rz = .115 / 2
const radius = Math.cbrt(rx * ry * rz)

export function tumble(b, seed) {
  const random = rng(seed)
  b.seed = seed
  // YXZ in the renderer. Local +Z follows the throw with a slight skew.
  // Positive spin (rad/s) about the transverse X axis carries the top forward.
  b.angleY = atan2(b.vx, b.vz) + (random() - .5) * .94
  b.angleX = 2 * PI * random()
  b.angleZ = 2 * PI * random()
  b.spin = (random() < .5 ? -1 : 1) * (5 + 14 * random()) * (b.radius ? .45 : 1)
}

function halfHeight(b, lag = 0) {
  if (b.radius) return b.radius
  const pitch = b.angleX - b.spin * lag
  const c = cos(pitch)
  return hypot(rx * c * sin(b.angleZ), ry * c * cos(b.angleZ), rz * sin(pitch))
}

// The shore solver stores horizontal velocity separately from surface
// height. Blend into the same surveyed creek flow used by the walker.
function current(basin, x, z, t) {
  const i = basin?.index?.(x, z) ?? -1
  const weight = i < 0 || basin.time === null ? 0 : basin.weight?.[i]
  let waterVx = 0, waterVz = 0
  if (weight && basin.sample && basin.model) {
    waterVx = weight * basin.sample(basin.model.u, x, z)
    waterVz = weight * basin.sample(basin.model.v, x, z)
  }
  const creek = z >= 16.4 && creekAt(x, z)
  if (creek && creek.bank <= .12) {
    const scale = flowFraction(t)
    const mix = smooth(16.4, 17.5, z)
    waterVx += (creek.vx * scale - waterVx) * mix
    waterVz += (creek.vz * scale - waterVz) * mix
  }
  return { waterVx, waterVz }
}

// Rewind only the crossing substep. Sampling both bed and moving surface
// here keeps shallow impacts on the right side of the waterline.
export function stoneContact(b, dt, time, surface, basinAt, bounce) {
  // Offshore waves answer historical queries, but the shore and creek
  // expose the last completed step. Measure changes at the old location,
  // filtering across the solver ticks so they don't spike on slow frames.
  const step = b.lastLevel === undefined ? 0 : surface(b.lastX, b.lastZ, time - dt) - b.lastLevel
  b.lastX = b.x
  b.lastZ = b.z
  b.lastLevel = surface(b.x, b.z, time)
  const decay = Math.exp(-dt / .05)
  b.rise = (b.rise ?? 0) * decay + step * (1 - decay) / dt
  if (b.y - halfHeight(b, 0) > Math.max(land(b.x, b.z), b.lastLevel)) return null
  const water = (x, z, lag) => surface(x, z, time - lag) - step * lag / dt
  const rewind = (p, v, lag, incoming) =>
    p - v * lag - (bounce && lag > bounce.lag ? (incoming - v) * (lag - bounce.lag) : 0)
  const level = (lag) => {
    const x = rewind(b.x, b.vx, lag, bounce?.vx), z = rewind(b.z, b.vz, lag, bounce?.vz)
    const bottom = b.y - (b.vy + 4.905 * lag) * lag - halfHeight(b, lag)
    return bottom - Math.max(land(x, z), water(x, z, lag))
  }
  let lag = 0, above = dt
  for (let i = 0; i < 14; i++) {
    const t = .5 * (lag + above)
    if (level(t) > 0) above = t
    else lag = t
  }
  const x = rewind(b.x, b.vx, lag, bounce?.vx), z = rewind(b.z, b.vz, lag, bounce?.vz)
  const t = time - lag
  const depth = water(x, z, lag) - land(x, z)
  if (depth <= 0) return { dry: true }

  // Sample over the footprint, so that a tiny surface feature cannot
  // determine the angle of the whole impact.
  const r = b.radius ?? radius
  const center = surface(x, z, t)
  // At a waterfall brink the neighbouring sample can be on a different
  // surface. Use the side contiguous with the contact, never the cliff.
  function slope(low, high) {
    const a = (center - low) / r, b = (high - center) / r
    if (Math.abs(a) > 1) return Math.abs(b) > 1 ? 0 : b
    return Math.abs(b) > 1 ? a : .5 * (a + b)
  }
  const slopeX = slope(surface(x - r, z, t), surface(x + r, z, t))
  const slopeZ = slope(surface(x, z - r, t), surface(x, z + r, t))
  const waterVy = clamp(b.rise + (surface(x, z, t + .01) - surface(x, z, t - .01)) / .02, -3, 3)
  // Start the submerged body exactly at first contact. Preserve a separate
  // entry velocity for the splash and audio as the stone itself slows.
  b.x = x
  b.z = z
  b.y -= (b.vy + 4.905 * lag) * lag
  b.angleX -= b.spin * lag
  b.vy += 9.81 * lag
  if (bounce && lag > bounce.lag) {
    b.vx = bounce.vx
    b.vz = bounce.vz
  }
  b.resting = false
  b.immersed = 0
  const vy = b.vy
  return {
    x, z, t,
    body: {
      kind: 'stone', vx: b.vx, vy, vz: b.vz, depth, seed: b.seed,
      radius: r, halfHeight: halfHeight(b), spin: b.spin, sunkStone: b,
      angle: PI / 2 - b.angleY, // Horizontal long-axis azimuth from +X towards +Z.
      slopeX, slopeZ, waterVy, ...current(basinAt?.(x, z), x, z, t),
      relativeVy: vy - waterVy - b.vx * slopeX - b.vz * slopeZ,
    },
  }
}

// Speed divided by the local radius along the flow. Transform into the
// rock's principal axes to get projected area times speed per unit volume.
function projected(b, vx, vy, vz) {
  if (b.radius) return hypot(vx, vy, vz) / b.radius
  const x = cos(b.angleY) * vx - sin(b.angleY) * vz
  const z = sin(b.angleY) * vx + cos(b.angleY) * vz
  const y = cos(b.angleX) * vy + sin(b.angleX) * z
  return hypot(
    (cos(b.angleZ) * x + sin(b.angleZ) * y) / rx,
    (cos(b.angleZ) * y - sin(b.angleZ) * x) / ry,
    (cos(b.angleX) * z - sin(b.angleX) * vy) / rz,
  )
}

function floorAt(colliders, x, z, ceiling) {
  let bed = land(x, z)
  for (const o of nearby(colliders, x, z)) {
    if (o.bottom > ceiling) continue
    if (o.shape) bed = Math.max(bed, o.shape.height(x, z))
  }
  return bed
}

// Density relative to freshwater, with half the displaced water joining
// the moving mass on entry. Drag uses the instantaneous projected area.
const stoneDensity = 2.65, drag = .62
export function sinkStone(b, dt, time, world) {
  if (!(dt > 0)) return
  const { x, y, z, vx, vy, vz, angleX } = b
  const h = halfHeight(b)
  const level = world.surface(x, z, time)
  const fill = smooth(-h, h, level - y - .5 * vy * dt)
  const inertia = stoneDensity + .5 * fill
  const gain = Math.min(1, (stoneDensity + .5 * b.immersed) / inertia)
  b.immersed = fill
  const { waterVx, waterVz } = current(world.basinAt?.(x, z), x, z, time)
  const ux = vx - waterVx, uz = vz - waterVz
  const area = projected(b, ux, vy, uz)
  const resistance = .375 * drag * fill * area / inertia
  const gravity = 9.81 * (stoneDensity - fill) / inertia
  const damping = 1 / (1 + dt * resistance)
  b.vx = waterVx + ux * gain * damping
  b.vy = (vy * gain - gravity * dt) * damping
  b.vz = waterVz + uz * gain * damping
  b.x += .5 * (vx + b.vx) * dt
  b.y += .5 * (vy + b.vy) * dt
  b.z += .5 * (vz + b.vz) * dt
  const spin = b.spin
  b.spin *= Math.exp(-dt * (.55 * resistance + fill))
  b.angleX += .5 * (spin + b.spin) * dt

  const height = halfHeight(b)
  // A pebble can sink under an overhanging fin. Only consider rocks
  // that reach down as far as the swept top of the pebble.
  const ceiling = Math.max(y + h, b.y + height)
  let bed = floorAt(world.colliders, b.x, b.z, ceiling)
  if (bed + height <= b.y) return
  if (bed > y) {
    // A steep bank or exposed boulder blocks the path sideways.
    b.x = x
    b.z = z
    b.vx *= -.22
    b.vz *= -.22
    bed = land(x, z)
    if (bed + height <= b.y) return
  } else {
    // Interpolate the final fraction of a step to the bed.
    const clearance = Math.max(0, y - h - floorAt(world.colliders, x, z, ceiling))
    const f = clearance / (clearance + bed + height - b.y)
    b.x = x + (b.x - x) * f
    b.z = z + (b.z - z) * f
    b.angleX = angleX + (b.angleX - angleX) * f
    bed = floorAt(world.colliders, b.x, b.z, ceiling)
  }
  b.y = bed + halfHeight(b)
  b.vx = b.vy = b.vz = b.spin = 0
  b.resting = true
}
