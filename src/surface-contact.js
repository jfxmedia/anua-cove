import { smooth } from './coast.js'

// Each patch retains its own air and re-arms only after the strike passes.
export function releaseContact(
  shore,
  wake,
  emit,
  random,
  sample,
  a,
  { t, dt, x, z, y, nx, nz, vx, vz, lift, rise, immersion, wet, strength },
) {
  const closing = -(vx * nx + vz * nz)
  // The filtered survey current lags a steep front. Sample the
  // approach just outside the hull while the water is rising.
  const approach = sample(x + nx * 0.18, z + nz * 0.18) - y
  const incoming = Math.max(closing, smooth(0, 0.045, approach) * Math.max(0, lift))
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
          x: x - nz * side * 0.16,
          y,
          z: z + nx * side * 0.16,
          t,
          vx: nx * out - nz * side,
          vz: nz * out + nx * side,
          vy: (1.05 + power * (0.72 + 1.5 * random()) + 0.85 * hit) * Math.sqrt(strength),
          r: 0.003 + (0.008 + 0.002 * hit) * random(),
        })
      }
    }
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
