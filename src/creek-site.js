// The old forest survey still decides which plants grow. Where a new bend
// cuts through an existing root, move that plant and its contacts together
// to a dry shoulder without drawing any new numbers from the stand seed.
import { creekAt, falls } from './jungle-creek.js'
import { nearestTrail } from './mountain.js'
import { stationAt } from './upper-course.js'

const { sin, cos, max, PI } = Math

function clearance(x, z, crown, rocks) {
  const point = creekAt(x, z)
  if (!point) return Infinity
  // Keep trunks and their roots clear of the overhanging rock at the falls.
  const source = Math.hypot(x - falls.x - 1.72, z - falls.z) - 1.68
  let bank = Math.min(point.bank, source)
  if (crown && point.width) {
    // A broad flood bench keeps the larger trees further back. Leave
    // branches over the narrow cuts and uneven margins on either bank.
    const reach = Math.min(2.6, crown * 0.5)
    const width = max(point.width, stationAt(point.s - reach).width - 0.09,
      stationAt(point.s + reach).width - 0.09)
    const open = Math.min(1, max(0, (width - 0.71) / 0.36))
    bank -= open * Math.min(3.85, crown * (0.59 + 0.12 * sin(1.6 * x - 0.7 * z)))
    for (const o of rocks) {
      if (Math.abs(o.x - x) > 3 || Math.abs(o.z - z) > 3) continue
      bank = Math.min(bank, Math.hypot(o.x - x, o.z - z) - max(o.rx, o.rz))
    }
  }
  return bank
}

export function bankSite(x, z, margin, crown = 0, rocks = []) {
  const bank = clearance(x, z, crown, rocks)
  if (bank >= margin) return [x, z]
  const bearing = 3.17 * x + 0.72 * z
  // A radial search also handles roots at the pool centre or trapped
  // between two close bends where the distance gradient is undefined.
  for (let d = max(0.25, margin - bank); d < 12; d += 0.36) {
    for (let k = 0; k < 16; k++) {
      const a = bearing + k * PI / 8
      const X = x + d * cos(a), Z = z + d * sin(a)
      if (clearance(X, Z, crown, rocks) < margin) continue
      if ((nearestTrail(X, Z)?.distance ?? 6) > 1.25 + 0.13 * crown) return [X, Z]
    }
  }
  return [x, z]
}
