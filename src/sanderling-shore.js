import { clamp, land, smooth } from './coast.js'
import { sandBounds } from './wave-layout.js'

// A player-launched bore can reach the top of the fixed basin. Leave
// half a metre of dry ground beyond it for the last few steps uphill.
export const highBeach = sandBounds.south + sandBounds.span + 0.5

// The open sand fan between the west reef and the tor. Here +Z is uphill.
// Use the same four millimetre wet threshold as the resolved sand surface.
// Whitewater can linger well after the leading water has changed direction.
const left = -4.8, right = 0.2, skim = 0.004
const lead = 0.4

// Dry upper sand behind the reef and beyond the tor. The main sand
// grid only describes the feeding beach. At a roost check actual depth
// via swash.level, never the lip extrapolated from the grid boundary.
const roosts = [
  { left: -11.8, right: -8.65, front: 0.45, back: 1.6 },
  { left: 9.1, right: 11.9, front: 0.1, back: 1.15 },
]

export function sanderlingShore(swash) {
  const sand = swash.sand
  const w = sand?.w ?? 0
  const tips = new Int16Array(w)
  const edge = new Float64Array(w)
  const speed = new Float32Array(w)
  const incoming = new Float32Array(w)
  const retreat = new Float32Array(w)
  const hazard = new Float64Array(w)
  const washed = new Float64Array(w * (sand?.h ?? 0))
  let last = null

  function reset() {
    last = null
    washed.fill(-Infinity)
    speed.fill(0)
  }
  reset()

  // Read only completed basin steps. A duplicate display frame, paused
  // camera or a sleeping cove cannot invent a reversal or a feeding patch.
  function update(t) {
    if (sand?.time == null || swash.sectors?.cove === false || Math.abs(t - sand.time) > 0.25) {
      if (last !== null) reset()
      return false
    }
    const now = sand.time
    if (last === now) return true
    if (last !== null && (now < last || now - last > 0.25)) reset()
    const dt = last === null ? 0 : now - last
    const blend = 1 - Math.exp(-dt / 0.09)
    const { bounds, dx, h, solid, model } = sand
    const { depth, v } = model
    const first = Math.floor((left - bounds.left) / dx - 0.5)
    const end = Math.ceil((right - bounds.left) / dx - 0.5)
    // Track the connected sheet uphill, letting each wet strip receive
    // water from anywhere along its seaward face. The bore wraps around
    // stones, but a stranded puddle must not pull birds inland.
    tips.fill(-1)
    for (let row = 0, i = 0; row < h; row++, i += w) {
      let connected = false
      for (let col = 0; col < w;) {
        if (solid[i + col] || depth[i + col] < skim) {
          col++
          continue
        }
        const start = col
        let fed = false
        do {
          if (tips[col] === row - 1) fed = true
          col++
        } while (col < w && !solid[i + col] && depth[i + col] >= skim)
        if (fed) {
          connected = true
          tips.fill(row, start, col)
          washed.fill(now, i + start, i + col)
        }
      }
      // No sea at the boundary means there is no edge to approach.
      if (!connected && row === 0) {
        if (last !== null) reset()
        return false
      }
      if (!connected) break
    }
    for (let col = first; col <= end; col++) {
      const tip = tips[col]
      const i = col + w * tip
      const f = tip < 0 || tip + 1 === h || solid[i + w]
        ? 0.5
        : (depth[i] - skim) / (depth[i] - depth[i + w])
      const z = bounds.south + (tip + 0.5 + f) * dx
      // Dampen single-cell jitter. A channel reconnecting to a puddle
      // should not imply a many-metres-per-second wave.
      if (last !== null) {
        speed[col] += blend * (clamp((z - edge[col]) / dt, -2, 2) - speed[col])
      }
      edge[col] = z

      // A bore may already be moving up under a retreating tip. Estimate
      // how far it could reach from the local shallow-water characteristic
      // v + sqrt(g*h). Only an actual shoreward current earns a warning.
      let advance = Math.max(0, speed[col] * lead)
      let back = -speed[col]
      for (let k = 0; k <= tip && k * dx < 1; k++) {
        const j = i - k * w
        if (solid[j] || depth[j] < skim) continue
        if (k < 3) back = Math.max(back, -v[j])
        if (v[j] <= 0.04) continue
        const reach = lead * (v[j] + Math.sqrt(9.81 * depth[j])) - (k + f) * dx
        advance = Math.max(advance, reach * smooth(0.04, 0.24, v[j]))
      }
      hazard[col] = z + Math.min(1, advance)
      incoming[col] = smooth(0.02, 0.27, advance)
      retreat[col] = smooth(0.04, 0.36, back) * (1 - incoming[col])
    }
    last = now
    return true
  }

  function sample(x, z, out = {}) {
    out.active = last !== null
    if (!out.active) {
      out.edge = out.hazard = out.speed = out.incoming = out.retreat = out.depth = out.fresh = 0
      return out
    }
    const a = (clamp(x, left, right) - sand.bounds.left) / sand.dx - 0.5
    const i = Math.floor(a), f = a - i
    out.edge = edge[i] + f * (edge[i + 1] - edge[i])
    out.speed = speed[i] + f * (speed[i + 1] - speed[i])
    out.hazard = hazard[i] + f * (hazard[i + 1] - hazard[i])
    out.incoming = incoming[i] + f * (incoming[i + 1] - incoming[i])
    out.retreat = retreat[i] + f * (retreat[i + 1] - retreat[i])
    out.depth = Math.max(0, swash.level(x, z, last) - land(x, z))
    const at = sand.index(x, z)
    out.fresh = x < left || x > right || at < 0 || out.depth >= skim || last === washed[at]
      ? 0
      : 1 - smooth(0.4, 4, last - washed[at])
    return out
  }

  return { left, right, roosts, reset, update, sample }
}
