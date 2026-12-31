import { inRange } from './grackle-range.js'
import { ribRadius, petiole, pinnaEnd, pinnaVertices } from './palms.js'

// Match the Float32 position and breeze attributes sent to the renderer.
// Keep no reference to the whole geometry after planting.
export function frondVertex({ P, B }, i) {
  const { fround } = Math
  return { x: fround(P[3 * i]), y: fround(P[3 * i + 1]), z: fround(P[3 * i + 2]), bend: fround(B[i]) }
}

// Each support is a vertex of the actual moving mesh. Keep the rib exact
// and simplify each leaf half separately so the central fold stays visible.
export function captureFrond(canopy, crown, frond, g, first, stride, steps, pairs) {
  const rib = []
  for (let j = 0; j <= steps; j++) rib.push(frondVertex(g, first + j * stride))
  // Also keep overhanging pinnae just outside the range of the bird's feet.
  if (!rib.some((p) => inRange(p.x, p.z, -1.8))) return rib

  for (let j = 0; j < steps; j++) {
    const radius = (ribRadius(j / steps) + ribRadius((j + 1) / steps)) / 2
    canopy.push({ a: rib[j], b: rib[j + 1], radius, kind: 'rib', crown, frond })
  }
  function strip(a, b, c, d) {
    if (a !== b) canopy.push({ a, b, c: d, radius: 0, kind: 'leaf', crown, frond })
    if (c !== d) canopy.push({ a, b: d, c, radius: 0, kind: 'leaf', crown, frond })
  }

  if (pairs) {
    // Each hanging leaflet has a root, two pairs of edge vertices and a tip.
    // Follow a real outer bend and tip every second rib section.
    const start = first + (steps + 1) * stride
    for (let side = 0; side < 2; side++) {
      let bend, tip
      for (let j = 2; j <= steps; j += 2) {
        const q = (j / steps - petiole) / (pinnaEnd - petiole)
        const pinna = Math.min(pairs - 1, Math.max(0, Math.floor(q * pairs)))
        const k = start + pinnaVertices * (side * pairs + pinna)
        const nextBend = frondVertex(g, k + 3)
        const nextTip = frondVertex(g, k + 5)
        if (bend) {
          strip(rib[j - 2], bend, rib[j], nextBend)
          strip(bend, tip, nextBend, nextTip)
        }
        bend = nextBend
        tip = nextTip
      }
    }
  } else {
    // The atlas leaves the petiole bare for the first 17% of a frond.
    // Taper from the rib to the inner columns before using the full width.
    const base = Math.round(petiole * steps)
    let left = rib[base],
      right = rib[base]
    for (let j = base + 1; j <= steps; j++) {
      const center = first + j * stride
      const width = j / steps < 0.45 || j / steps > 0.9 ? 1 : (stride - 1) / 2
      const l = j === steps ? rib[j] : frondVertex(g, center - width)
      const r = j === steps ? rib[j] : frondVertex(g, center + width)
      strip(left, rib[j - 1], l, rib[j])
      strip(rib[j - 1], right, rib[j], r)
      left = l
      right = r
    }
  }
  return rib
}
