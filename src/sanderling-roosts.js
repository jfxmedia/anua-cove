import { land, shore, smooth } from './coast.js'
import { seaGrid } from './wave-layout.js'

// Follow the surveyed beach above the wrack line, not the edge of the
// smaller feeding grid. Search once per island. Never use a branch, a
// pool sill or a hillside as a substitute for open upper sand.
export function sandRoosts(left, right, habitat) {
  const bed = habitat.bed ?? land
  const sites = []
  const width = 2.8, depth = 0.96
  for (let x = seaGrid.x + width / 2; x < seaGrid.x + seaGrid.width * seaGrid.dx - width / 2; x += 0.7) {
    // Leave a gap at both ends for escape runs off the feeding fan.
    if (x > left - width && x < right + 2 * width) continue
    const line = shore(x)
    let site
    for (let z = line + 1; z < line + 4.6; z += 0.54) {
      const y = bed(x, z)
      if (y < 0.25 || y > 0.72 || z > 3.5) continue
      let open = 0
      for (let i = -3; i <= 3; i++) {
        const px = x + i * width / 6
        for (let j = -1; j <= 1; j++) {
          const pz = z + j * depth / 2
          const h = bed(px, pz)
          if (h < 0.16 || h > 0.82 || Math.abs(h - y) > 0.21 ||
              habitat.surface?.(px, pz) > h + 0.012 ||
              habitat.blocked?.(px, h + 0.08, pz)) continue
          open++
        }
      }
      if (open < 17 || (site && open <= site.open)) continue
      // Sea-facing rocks break the onshore wind. An exposed site still
      // offers good visibility when the breeze drops.
      const shelter = smooth(0, 0.7, (habitat.surface ?? bed)(x, z - 1.7) - y)
      site = { left: x - width / 2, right: x + width / 2, front: z - depth / 2, back: z + depth / 2,
        shelter, open, y }
      if (open === 21) break
    }
    if (!site) continue
    sites.push(site)
    x += width * 0.75
  }
  return sites
}
