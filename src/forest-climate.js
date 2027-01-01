// Static habitat factors. The daily humidity cycle and moving shade are
// applied later, so time, camera position and graphics settings cannot reseed plants.
import { land, smooth } from './coast.js'
import { cliffX, exposure } from './headland.js'
import { creekAt } from './jungle-creek.js'
import { head, hollow as channelOffset, section } from './spring-layout.js'

const reach = bank => 1 - smooth(0, 3.85, bank)

// Follow the same two surveys and overlap as the carved bed. The lower
// channel's signed coordinate is in half-widths, not metres. Toward the
// mouth, salt exposure limits freshwater vegetation even on damp sand.
function streamMoisture(x, z, y) {
  const site = creekAt(x, z)
  const above = site ? reach(site.bank) : 0
  if (z <= 1.7 || z >= 16.25 || x <= -1 || x >= 22) return above
  const u = channelOffset(x, z)
  const bank = (Math.abs(u) - 1) * section(z, u < 0 ? 2 : 3)
  const low = reach(bank) * smooth(1.7, 6, z) * (1 - smooth(.12, .9, y - head(z)))
  return low + (above - low) * smooth(14, 16.25, z)
}

export function moistureAt(x, z, y = land(x, z), basin) {
  const stream = streamMoisture(x, z, y)
  if (y <= 0.55) return stream
  const inland = smooth(0.55, 3.6, y) * smooth(2, 13 + 9 * exposure(z), cliffX(z) - x)
  if (!inland) return stream
  // Positive curvature identifies sheltered hollows. Compare against
  // neighbours on both axes so a constant hillside gradient cancels.
  const hollow = basin ?? (land(x - 2, z) + land(x + 2, z) + land(x, z - 2) + land(x, z + 2)) / 4 - y
  const drainage = 0.37 + 0.57 * smooth(-0.19, 0.19, hollow)
  const crest = 1 - 0.78 * smooth(82, 114, y)
  return Math.max(stream, inland * drainage * crest)
}
