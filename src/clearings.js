// Centre and radius in metres. Shared by the tree population and ground cover.
import { smooth } from './coast.js'
export const clearings = [
  [122, 62, 16],
  [231, 106, 13],
  [341, 68, 9],
  [491, 52, 18],
]
// These last gaps only affect the order of the old forest's seed draws.
const surveyClearings = [
  ...clearings,
  [615, 90, 12],
  [680, 138, 8],
]
export const originalSunlight = (x, z) => sunlight(x, z, surveyClearings)
export function sunlight(x, z, gaps = clearings) {
  for (const [e, s, i] of gaps) {
    if (Math.abs(x - e) > 2 * i) continue
    const o = (x - e + 0.34 * (z - s)) / i,
      A = (z - s) / (0.71 * i),
      r = o * o + A * A + 0.15 * Math.sin(0.86 * x + 0.3 * z) + 0.14 * Math.cos(0.57 * z)
    if (r < 1.45) return 1 - smooth(0.59, 1.45, r)
  }
  return 0
}
