import { stageDrop, stageSpeed } from './upper-grade.js'
import { flowFraction } from './rain-cycle.js'
import { creekAt } from './jungle-creek.js'
import { clamp, smooth } from './coast.js'

const { max, min, hypot, exp } = Math

// Read the last completed water step before starting the next shore update.
// Sample outside the feet so the walker doesn't ride his own bow wave.
export function readCurrent(p, dt, t) {
  const { x, z } = p
  const immersed = p.depth - p.lift
  if (immersed < 0.008) {
    p.currentX = p.currentZ = 0
    return
  }
  const basin = p.basinAt?.(x, z)
  const i = basin?.index(x, z) ?? -1
  const weight = i < 0 || basin.time === null ? 0 : basin.weight[i]
  let vx = 0,
    vz = 0
  if (weight) {
    const { u, v } = basin.model
    const r = 0.32
    for (let side = -1; side <= 1; side += 2) {
      vx += basin.sample(u, x + side * r, z) + basin.sample(u, x, z + side * r)
      vz += basin.sample(v, x + side * r, z) + basin.sample(v, x, z + side * r)
    }
    vx *= 0.25 * weight
    vz *= 0.25 * weight
  }
  // Beyond the solved beach, a surface slope drives orbital motion. The
  // relaxation time limits drift in a standing swell. Fade it under a dive.
  const response = 1 - exp(-dt * 6)
  const creek = z >= 16.4 && creekAt(x, z)
  if (creek && creek.bank <= .12) {
    const supply = flowFraction(t)
    const scale = x > 17.1 && creek.s != null
      ? stageSpeed(creek.hydraulicDepth, stageDrop(creek.level, supply), supply) : supply
    const blend = smooth(16.4, 17.5, z)
    vx += (creek.vx * scale - vx) * blend
    vz += (creek.vz * scale - vz) * blend
  } else if (weight < 1 && p.swimming) {
    const s = p.surface
    const gain = (1 - weight) * 9.81 * exp(-max(0, p.waterY - p.y)) / (6 * 0.6)
    vx -= gain * (s(x + 0.3, z, t) - s(x - 0.3, z, t))
    vz -= gain * (s(x, z + 0.3, t) - s(x, z - 0.3, t))
  }
  const scale = smooth(0.008, 0.09, immersed) / max(1, hypot(vx, vz) / 0.86)
  p.currentX += (vx * scale - p.currentX) * response
  p.currentZ += (vz * scale - p.currentZ) * response
  if (weight) return basin
}

// Quadratic drag on the immersed cross section. Spread the momentum over
// wet cells with a compact kernel integrating to one. The next finite-volume
// solve moves the displaced water and its tracer, including around rocks.
export function pushWater(p, basin, vx, vz, dt) {
  const { dx, bounds, w, h, solid, model, weight } = basin
  const { depth, u, v } = model
  const cx = (p.x - bounds.left) / dx - 0.5
  const cz = (p.z - bounds.south) / dx - 0.5
  const radius = p.swimming ? 0.35 : 0.25
  const r = radius / dx
  const norm = 3 / (Math.PI * radius * radius)
  const immersed = p.swimming ? 0.25 : min(1.1, p.depth - p.lift)
  const width = p.swimming ? 0.19 : 0.22
  let qx = 0,
    qz = 0
  for (let b = max(0, Math.ceil(cz - r)); b <= min(h - 1, cz + r); b++) {
    for (let a = max(0, Math.ceil(cx - r)); a <= min(w - 1, cx + r); a++) {
      const i = b * w + a
      const d = ((a - cx) ** 2 + (b - cz) ** 2) / (r * r)
      if (d >= 1 || solid[i] || depth[i] < 0.005) continue
      const x = vx - u[i],
        z = vz - v[i]
      const load = norm * (1 - d) ** 2 * weight[i] * clamp(immersed / depth[i])
      const drag = min(0.2, 0.5 * width * load * hypot(x, z) * dt)
      u[i] += x * drag
      v[i] += z * drag
      qx += depth[i] * x * drag
      qz += depth[i] * z * drag
    }
  }
  // An idle wader braces on the bed. Otherwise the same impulse acts back
  // on the body, with density 1000 kg/m³ and body mass 76 kg.
  if (p.swimming || p.steering || p.airborne) {
    const reaction = (1000 * dx * dx) / 76
    p.vx -= reaction * qx
    p.vz -= reaction * qz
  }
}
