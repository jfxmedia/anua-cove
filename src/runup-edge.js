import { smooth } from './coast.js'
import { narrowToe, toeDepth } from './swash-front.js'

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
        block.tips.push({ i, y, up, step, wet: false, peak: 0, width: 0, advanced: 0, last: 0, hold: 0 })
      }
    }
  }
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
      const gap = up.y - level[up.i]
      const wet = depth > 0
      // Once overtopped, never arm this row again during the return.
      if (cold || gap <= 0 || (wet && !tip.wet)) tip.peak = 0
      if (wet && gap > 0 && (tip.peak || (!tip.wet && foam[i] > 0.01))) {
        const reach = depth / (depth + gap)
        // Let the moving water draw its own foam until the lip stalls.
        if (!tip.peak || reach > tip.peak + 0.04) tip.advanced = time
        if (reach > tip.peak) {
          // Remember the air that reached the high mark. A foamy first
          // arrival can already be quite clear by the time it stalls.
          tip.hold = 0.48 + 0.34 * smooth(0.01, 0.25, foam[i])
          tip.peak = reach
          tip.width = rimWidth(depth, gap, tip.step)
          tip.last = time
        } else if (tip.last === previous && (tip.peak - reach) * tip.step <= tip.width) {
          // Once the contact retreats past the strip, a wet downhill
          // sample cannot refuel it. Only a new high mark can do that.
          tip.last = time
        }
      }
      tip.wet = wet
      if (!tip.peak) continue
      const life = 1 - smooth(0, 0.86, time - tip.last - tip.hold)
      if (!life) {
        tip.peak = 0
        continue
      }
      // Store the sub-cell crossing in the two weights. The existing
      // shore texture is cleared by the solver before each step.
      const strength = ((255 * tip.width) / maxRimWidth) * life * smooth(0, 0.16, time - tip.advanced)
      const a = 4 * i + 3
      const b = 4 * up.i + 3
      front[a] = Math.max(front[a], Math.round(strength * (1 - tip.peak)))
      front[b] = Math.max(front[b], Math.round(strength * tip.peak))
    }
  }
}
