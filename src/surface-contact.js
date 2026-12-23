import { Matrix4, Vector3 } from 'three'
import { land, rng, smooth } from './coast.js'
import { nearbySources, surveyIndex } from './shore-pages.js'
import { channelWeight, head } from './spring-layout.js'

// Local metre coordinates relative to the base. Sample the actual perimeter,
// including gaps between separate pieces of a wreck. Normals point into water.
// Use a rigid transform so the difference between steps includes rotation.
export function surfaceContact(shore, outline, { line = 0, height, strength = 1 }) {
  const stations = outline.map(([x, z, nx, nz], i) => ({
    wakeSite: i % 3 === 0,
    x, z,
    normal: new Vector3(nx, 0, nz).normalize(),
  }))
  const point = new Vector3()
  const n = new Vector3()
  let last = -Infinity
  let random
  function reset() {
    last = -Infinity
  }
  function step(matrix, t, wake, emit) {
    const dt = t - last
    if (!dt) return
    last = t
    const init = dt < 0 || dt > 0.35
    if (init) random = rng(753)
    for (const a of stations) {
      point.set(a.x, line, a.z).applyMatrix4(matrix)
      n.copy(a.normal).transformDirection(matrix)
      const nx = n.x, nz = n.z
      const x = point.x + nx * 0.058, z = point.z + nz * 0.058
      const y = shore.level(x, z, t)
      const depth = y - point.y
      const i = surveyIndex(x, z, shore.w, shore.pages)
      if (init || i < 0) {
        a.air = 0
        a.armed = true
      } else {
        const vx = shore.velocityX[i] - (x - a.px) / dt
        const vz = shore.velocityZ[i] - (z - a.pz) / dt
        const closing = -(vx * nx + vz * nz)
        // The filtered survey current lags a steep front. Sample the
        // approach just outside the hull while the water is rising.
        const lift = (y - a.y) / dt
        const approach = shore.level(x + nx * 0.18, z + nz * 0.18, t) - y
        const incoming = Math.max(closing, smooth(0, 0.045, approach) * Math.max(0, lift))
        const rise = (depth - a.depth) / dt
        const immersion = depth + line
        const wet = smooth(0.005, Math.min(0.118, height * 0.4), immersion) *
          (1 - smooth(height - Math.min(0.05, height * 0.25), height, immersion))
        // A long swell lifts the whole boat. Only closing flow and
        // water climbing the planks supply air and launch a fan.
        const climb = rise + 0.28 * Math.max(0, lift)
        const load = wet * smooth(0.12, 0.56, incoming) * smooth(-0.17, 0.07, climb)
        // Retain a little air in the sheltered waterline. A flooded or
        // exposed face loses its store rather than repainting it on return.
        a.air = wet ? Math.max(load, a.air * Math.exp(-dt * 1.12)) : 0
        if (a.air > 0.05 && wet) {
          // Shed part of the trapped film along the tangent. The survey
          // carries released foam away even outside the player's wake.
          const along = Math.max(-0.2, Math.min(0.2, (vz * nx - vx * nz) * 0.26))
          const power = 1 - Math.exp(-dt * 32 * a.air * wet * strength)
          shore.bubbles(x, z, power)
          shore.bubbles(x + nx * 0.095 - nz * along, z + nz * 0.095 + nx * along, power)
          if (load > 0.08 && a.wakeSite)
            wake.moving(a, x, z, nx * incoming, nz * incoming, 0.17 * strength, immersion, t)
        }
        if (incoming < 0.16 || climb < -0.06) a.armed = true
        const power = load * smooth(0.22, 0.63, incoming + 1.6 * climb)
        if (a.armed && power > 0.46 && climb > 0.024 && lift > -0.08) {
          a.armed = false
          wake.aerate(x, z, t, power * strength, nx, nz)
          if (emit) {
            // Resolve steep impacts into a taller, broader fan. Preserve
            // the gentle response and the shared renderer particle cap.
            const hit = smooth(0.36, 0.9, incoming + climb)
            const count = (32 + 22 * hit) * power * strength
            for (let j = 0; j < count; j++) {
              const side = random() - 0.5
              const out = 0.29 + random() * (0.68 + 0.28 * hit)
              emit({
                x: x - nz * side * 0.16, y, z: z + nx * side * 0.16, t,
                vx: nx * out - nz * side, vz: nz * out + nx * side,
                vy: (1.05 + power * (0.72 + 1.5 * random()) + 0.85 * hit) * Math.sqrt(strength),
                r: 0.003 + (0.008 + 0.002 * hit) * random(),
              })
            }
          }
        }
      }
      a.px = x
      a.pz = z
      a.y = y
      a.depth = depth
    }
  }
  return { step, reset }
}

// Scanned rocks and timber already have their own waterline. Register
// upright props once, then visit only the nearby shoreline candidates.
export function fixedContacts(shore, colliders) {
  const sites = []
  for (const o of colliders) {
    const trunk = ['tree', 'palm', 'banana'].includes(o.kind)
    if (!trunk && o.kind !== 'post' && !o.waterOutline) continue
    // Undo the broad collision footprint of the lean up to chest height.
    const lean = trunk ? o.rx - o.rz : 0
    const x = o.x - lean * Math.cos(o.a || 0)
    const z = o.z + lean * Math.sin(o.a || 0)
    const floor = Math.max(o.bottom ?? -Infinity, land(x, z))
    const sea = head(z) * channelWeight(x, z)
    if (floor > sea + 0.65 || o.top < sea - 0.4 || o.top <= floor + 0.02) continue
    const radius = o.rz
    const outline = o.waterOutline ?? Array.from({ length: 8 }, (_, i) => {
      const u = Math.cos(i * Math.PI / 4), v = Math.sin(i * Math.PI / 4)
      return [radius * u, radius * v, u, v]
    })
    const matrix = new Matrix4().makeRotationY(o.a || 0).setPosition(x, floor, z)
    const contact = surfaceContact(shore, outline, {
      height: o.top - floor,
      strength: o.waterOutline ? 1 : Math.min(1, radius / 0.22),
    })
    sites.push({ x, z, matrix, contact })
  }
  const nearby = nearbySources(sites, 16, site => site.contact.reset())
  return {
    step(t, player, wake, emit) {
      for (const site of nearby(player)) site.contact.step(site.matrix, t, wake, emit)
    },
    reset() {
      for (const site of sites) site.contact.reset()
    },
  }
}

// Small, fast bodies skimming the interface only release an air pocket.
// Keep the distance between marks tied to travel, independent of frame rate.
export function skimSurface(body, wake, time, gap, speed, length) {
  if (!wake || gap > 0.005 || gap < -length || speed < 0.32) {
    body.lastSkim = undefined
    return
  }
  if (time >= body.lastSkim && (time - body.lastSkim) * speed < length * 0.5) return
  body.lastSkim = time
  wake.surface(body.x, body.z, 0.005 * smooth(0.32, 1, speed) * (1 - smooth(0, 0.005, gap)))
}
