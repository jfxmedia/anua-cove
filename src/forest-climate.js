// Static habitat factors. The daily humidity cycle and moving shade are
// applied later, so time, camera position and graphics settings cannot reseed plants.
import { land, smooth } from './coast.js'
import { cliffX, exposure } from './headland.js'
import { creekAt } from './jungle-creek.js'

export function moistureAt(x, z, y = land(x, z), basin) {
  const bank = creekAt(x, z)?.bank
  const stream = bank == null ? 0 : 1 - smooth(0, 3.85, Math.max(0, bank))
  if (y < 0 && !stream) return 0
  const inland = smooth(0.55, 3.6, y) * smooth(2, 13 + 9 * exposure(z), cliffX(z) - x)
  if (!inland && !stream) return 0
  // Positive curvature identifies sheltered hollows. Compare against
  // neighbours on both axes so a constant hillside gradient cancels.
  const hollow = basin ?? (land(x - 2, z) + land(x + 2, z) + land(x, z - 2) + land(x, z + 2)) / 4 - y
  const drainage = 0.37 + 0.57 * smooth(-0.19, 0.19, hollow)
  const crest = 1 - 0.78 * smooth(82, 114, y)
  return Math.max(stream, inland * drainage * crest)
}
