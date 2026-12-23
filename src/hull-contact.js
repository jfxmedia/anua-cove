import { Vector3 } from 'three'
import { rng, smooth } from './coast.js'
import { surveyIndex } from './shore-pages.js'

// Waterplane at Marisol's nominal draft. Match the flared plank cutout in
// water.js, including the changing normal at the shoulders and the transom.
function beam(x) {
  const s = (x + 1.5) / 3
  return 0.833 * (0.546 - 0.523 * (1 - s) ** 3.65 - 0.146 * s ** 5)
}

export function hullContact(shore, draft) {
  const stations = []
  function station(x, z, nx, nz) {
    stations.push({ wakeSite: stations.length % 3 === 0, x, z, normal: new Vector3(nx, 0, nz).normalize() })
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 15; i++) {
      const x = -1.19 + i * 0.18
      station(x, side * beam(x), (beam(x - 0.01) - beam(x + 0.01)) / 0.02, side)
    }
  }
  station(-1.25, 0, -1, 0)
  for (const z of [-0.25, -0.08, 0.08, 0.25]) station(1.41, z, 1, 0)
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
      point.set(a.x, draft, a.z).applyMatrix4(matrix)
      n.copy(a.normal).transformDirection(matrix)
      const nx = n.x, nz = n.z
      const x = point.x + nx * 0.058, z = point.z + nz * 0.058
      const y = shore.level(x, z, t)
      const depth = y - point.y
      if (init) {
        a.air = 0
        a.armed = true
      } else {
        const i = surveyIndex(x, z, shore.w, shore.pages)
        const vx = shore.velocityX[i] - (x - a.px) / dt
        const vz = shore.velocityZ[i] - (z - a.pz) / dt
        const closing = -(vx * nx + vz * nz)
        // The filtered survey current lags a steep front. Sample the
        // approach just outside the hull while the water is rising.
        const lift = (y - a.y) / dt
        const head = shore.level(x + nx * 0.18, z + nz * 0.18, t) - y
        const incoming = Math.max(closing, smooth(0, 0.045, head) * Math.max(0, lift))
        const rise = (depth - a.depth) / dt
        const wet = smooth(-draft, -0.056, depth)
        // A long swell lifts the whole boat. Only closing flow and
        // water climbing the planks supply air and launch a fan.
        const climb = rise + 0.28 * Math.max(0, lift)
        const load = wet * smooth(0.12, 0.56, incoming) * smooth(-0.17, 0.07, climb)
        a.air = Math.max(load, a.air * Math.exp(-dt * 1.55))
        if (a.air > 0.05 && wet) {
          // Shed part of the trapped film along the tangent. The survey
          // carries released foam away even outside the player's wake.
          const along = Math.max(-0.2, Math.min(0.2, (vz * nx - vx * nz) * 0.26))
          const power = 1 - Math.exp(-dt * 32 * a.air * wet)
          shore.bubbles(x, z, power)
          shore.bubbles(x + nx * 0.095 - nz * along, z + nz * 0.095 + nx * along, power)
          if (load > 0.08 && a.wakeSite)
            wake.moving(a, x, z, nx * incoming, nz * incoming, 0.17, draft + depth, t)
        }
        if (incoming < 0.16 || climb < -0.06) a.armed = true
        const power = load * smooth(0.22, 0.63, incoming + 1.6 * climb)
        if (a.armed && power > 0.46 && climb > 0.024 && lift > -0.08) {
          a.armed = false
          wake.aerate(x, z, t, power, nx, nz)
          if (emit) {
            for (let j = 0; j < 32 * power; j++) {
              const side = random() - 0.5
              const out = 0.29 + random() * 0.68
              emit({
                x: x - nz * side * 0.16, y, z: z + nx * side * 0.16, t,
                vx: nx * out - nz * side, vz: nz * out + nx * side,
                vy: 1.05 + power * (0.72 + 1.5 * random()),
                r: 0.003 + 0.008 * random(),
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
