// The old forest survey still decides which plants grow. Where a new bend
// cuts through an existing root, move that plant and its contacts together
// to a dry shoulder without drawing any new numbers from the stand seed.
import { creekAt, falls } from './jungle-creek.js'
import { nearestTrail } from './mountain.js'

const { sin, cos, max, PI } = Math

function clearance(x, z) {
  const point = creekAt(x, z)
  if (!point) return Infinity
  // Keep trunks and their roots clear of the overhanging source rock.
  const source = Math.hypot(x - falls.x - 1.72, z - falls.z) - 1.68
  return Math.min(point.bank, source)
}

export function bankSite(x, z, margin) {
  const bank = clearance(x, z)
  if (bank >= margin) return [x, z]
  const bearing = 3.17 * x + 0.72 * z
  // A radial search also handles roots at the pool centre or trapped
  // between two close bends where the distance gradient is undefined.
  for (let d = max(0.25, margin - bank); d < 12; d += 0.36) {
    for (let k = 0; k < 16; k++) {
      const a = bearing + k * PI / 8
      const X = x + d * cos(a), Z = z + d * sin(a)
      if (clearance(X, Z) < margin) continue
      if ((nearestTrail(X, Z)?.distance ?? 6) > 1.25) return [X, Z]
    }
  }
  return [x, z]
}
