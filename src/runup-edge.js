import { smooth } from './coast.js'
import { narrowToe, toeDepth } from './swash-front.js'
import { pageIndex } from './shore-pages.js'

// The two weights locate the crossing. Their sum carries the width in
// metres so a coarse survey does not leave a wider strip on the sand.
export const maxRimWidth = 0.06
export function rimWidth(depth, gap, step) {
  const grade = (depth + gap) / step
  return Math.min(maxRimWidth, Math.min(depth, toeDepth * narrowToe) / grade)
}

// Follow the last wet sample and the next dry one up the beach. The
// survey, obstacles and direction of steepest ascent are fixed at load.
export function indexRunup(s) {
  const open = new Map()
  const flow = s.flow.map?.image.data
  for (const cell of s.cells) {
    const { i, y, basin } = cell
    if (y < 0 || basin === s.spring || s.data[4 * i + 3] || (flow && flow[4 * i + 2] < 147)) continue
    open.set(i, cell)
  }
  for (const block of s.sectors.ranges) {
    block.tips = []
    for (let k = block.start; k < block.start + block.count; k++) {
      const { i, x, y, z } = s.cells[k]
      if (!open.has(i)) continue
      let up
      for (const j of [i - 1, i + 1, i - s.w, i + s.w]) {
        const next = open.get(j)
        if (next && next.y > (up?.y ?? y) && Math.abs(next.x - x) < 1) up = next
      }
      if (up) {
        const step = Math.abs(up.x - x) || Math.abs(up.z - z)
        // Both surveys render drainage through the overlap. Only the
        // owning page may lift a raft into the shared moving water.
        const owner = s.pages !== 2 || pageIndex(x, z) === +(i >= s.pageSize)
        block.tips.push({
          i, y, up, step, cell: s.cells[k], owner,
          wet: false, detached: false, peak: 0, width: 0, air: 0, advanced: 0, fed: 0, hold: 0, released: 0, pickup: 0,
        })
      }
    }
  }
}

// Convert surface film and longer-lived pore moisture to visible
// coverage after each shore solve. Scale the exposed fraction by the
// same 2–8 mm/s infiltration range as TidePool. These are optical
// estimates. Never reapply them to the water budget or wetting history.
function exposeSand(s, cell, depth) {
  const pool = cell?.basin
  if (!pool?.porous || !s.film) return
  const k = cell.poolIndex, i = cell.i
  if (pool.solid[k] || !pool.weight[k] || !s.wet[i]) return
  const pores = pool.permeability[k]
  const exposed = pool.weight[k] * smooth(0, 0.012, -depth) * smooth(0, 0.07, cell.y)
  const film = s.film[i]
  const drainage = (0.002 + 0.006 * pores) / 0.005
  const cover = film / (film + (1 - film) * drainage * drainage)
  // A draining surface loses its mirror first. Damp grains still
  // darken the bed between streaks, even after the free water is gone.
  s.front[4 * i] = Math.round(255 * (film + exposed * (cover - film)))
  s.data[4 * i] = Math.round(255 * s.wet[i] * (1 - 0.38 * exposed * pores * (1 - cover)))
}

function remaining(tip, time) {
  return 1 - smooth(0, 0.86, time - tip.fed - tip.hold)
}

// Run after both solver paths. The foam itself keeps flowing downhill.
// Only the furthest crossing can leave a stationary rim on the sand.
export function holdRunup(s, time, previous) {
  const { previousHeight: level, front, foam } = s
  for (const block of s.sectors.ranges) {
    const cold = block.tipTime !== previous || time - previous > 0.2
    block.tipTime = time
    for (const tip of block.tips) {
      const { i, y, up } = tip
      const depth = level[i] - y
      const wet = depth > 0
      if (!wet) exposeSand(s, tip.cell, depth)
      if (!wet && !tip.peak) {
        tip.wet = false
        continue
      }
      const gap = up.y - level[up.i]
      // A reset starts a new contact history even if the previous run
      // ended on a wet sample at this exact location.
      if (previous < 0) tip.wet = false
      // Once overtopped, never arm this row again during the return.
      if (cold || gap <= 0 || previous < 0) {
        tip.peak = 0
        tip.detached = false
      }
      // Rewetting the lower sample does not yet reach the stranded
      // groups uphill. Keep their position and original drainage clock.
      if (wet && !tip.wet && tip.peak) tip.detached = true
      if (wet && tip.peak && tip.detached && depth >= tip.peak * (depth + gap)) {
        tip.peak = 0
        tip.wet = false
      }
      if (wet && gap > 0 && (tip.peak || (!tip.wet && foam[i] > 0.01))) {
        const reach = depth / (depth + gap)
        // Let the moving water draw its own foam until the lip stalls.
        if (!tip.peak) tip.detached = false
        const advancing = !tip.peak || reach > tip.peak + 0.04
        // A climbing sheet can carry its original air higher. Once it
        // loses that supply, small ripples cannot move or refill the mark.
        if (advancing || (reach > tip.peak && tip.fed === previous)) {
          if (advancing) tip.advanced = time
          if (!tip.peak) tip.released = 0
          if (foam[i] > 0.01) tip.fed = time
          // Remember the air that reached the high mark. A foamy first
          // arrival can already be quite clear by the time it stalls.
          tip.air = Math.max(tip.peak ? tip.air : 0, foam[i])
          // A wet seal lasts longer on compact tracks. Sample the
          // original patch once so the return flow cannot repaint it.
          const cell = tip.cell
          const pores = cell?.basin?.permeability?.[cell.poolIndex]
          const drainage = pores === undefined ? 1 : 1.55 - 1.18 * pores
          tip.hold = (0.48 + 0.34 * smooth(0.01, 0.25, foam[i])) * drainage
          tip.peak = reach
          tip.width = rimWidth(depth, gap, tip.step)
        } else if (!cold && !tip.detached) {
          const retreat = (tip.peak - reach) * tip.step
          // Release once, while the wet sheet still touches the strip.
          // Evaporation or infiltration without return flow cannot lift it.
          const cell = tip.cell
          if (tip.owner && !tip.released && retreat > 0.35 * tip.width && cell.basin?.porous) {
            const pool = cell.basin
            const width = tip.width * remaining(tip, time)
            if (width) tip.released = pool.trails.pickup(pool, cell, up, tip.step, width, tip.peak, tip.air, reach)
            if (tip.released) tip.pickup = time
          }
          // Losing air ends replenishment, but the attached sheet can
          // still pick up surviving bubbles until it leaves the strip.
          if (retreat > tip.width) tip.detached = true
          else if (foam[i] > 0.01 && tip.fed === previous) tip.fed = time
        }
      }
      tip.wet = wet
      if (!tip.peak) continue
      const life = remaining(tip, time)
      if (!life) {
        tip.peak = 0
        continue
      }
      // Store the sub-cell crossing in the two weights. The existing
      // shore texture is cleared by the solver before each step.
      // Ramp out the same fraction as the moving patch takes up. Both
      // weights shrink together, keeping the high mark fixed on the sand.
      const left = 1 - tip.released * smooth(0, 0.1, time - tip.pickup)
      const strength = ((255 * tip.width) / maxRimWidth) * left * life * smooth(0, 0.16, time - tip.advanced)
      const a = 4 * i + 3
      const b = 4 * up.i + 3
      front[a] = Math.max(front[a], Math.round(strength * (1 - tip.peak)))
      front[b] = Math.max(front[b], Math.round(strength * tip.peak))
    }
  }
}
