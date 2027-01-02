import { clamp, rng } from './coast.js'
import { channelWeight, head } from './spring-layout.js'

// Keep the high-detail strand survey. The wider flight envelope includes
// the lee shore and both forest edges; elevation, not a scripted itinerary,
// decides which new supports are usable on the way to the mountain.
export const rangeRadius = 74
const west = -23.5,
  east = 19,
  south = -13.8,
  north = 18

export function inStrand(x, z, margin = 0) {
  return (
    x >= west + margin &&
    x <= east - margin &&
    z >= south + margin &&
    z <= north - margin &&
    Math.hypot(x + 4.25, z - 2.25) <= 24 - margin
  )
}

export function inRange(x, z, margin = 0) {
  return Math.abs(x) <= 45.5 - margin && z >= -26 + margin && z <= 66 - margin &&
    (x + 4.25) ** 2 + (z - 2.25) ** 2 <= (rangeRadius - margin) ** 2
}

// Both boundaries are convex. Clamping a flight control to the box and
// pulling it toward home keeps the complete curve on this side of the island.
export function constrainRange(x, z) {
  const dx = clamp(x, -45.4, 45.4) + 4.25
  const dz = clamp(z, -25.9, 65.9) - 2.25
  const radius = rangeRadius - 0.1
  const scale = radius / Math.max(radius, Math.hypot(dx, dz))
  return { x: -4.25 + scale * dx, z: 2.25 + scale * dz }
}

function zone(x, z) {
  if (Math.abs(x) >= 12.5 && z < 4) return 'point'
  return z >= 8.5 ? 'edge' : 'cove'
}

// Estimate overhead cover from the planted crowns. Each registered support
// reaches part way out a frond or shoot. Project that span down onto the bed.
function canopy(branches) {
  const radii = new Map()
  for (const p of branches) {
    const c = p.crown
    if (!c) continue
    const span = Math.hypot(p.x - c.x, p.z - c.z)
    radii.set(c, Math.max(radii.get(c) ?? 0, span * (p.type === 'palm' ? 1.55 : 1.2)))
  }
  return (x, y, z) => {
    let sky = 1
    for (const [c, radius] of radii) {
      const height = clamp(0.5 + 0.5 * (c.y - y))
      const d2 = (x - c.x) ** 2 + (z - c.z) ** 2
      if (d2 < radius ** 2) sky *= 1 - height * (1 - d2 / radius ** 2)
    }
    return 1 - sky
  }
}

// Grow a landing patch only while the bird can take a step in any direction.
// Actual swash is checked again by the controller at landing and during walking.
function opening(p, clearGround, bed, blocked, maximum = 1.05) {
  let radius = 0
  for (const r of [0.45, 0.75, 1.05]) {
    if (r > maximum || !inRange(p.x, p.z, r)) break
    for (let i = 0; i < 16; i++) {
      const a = (Math.PI / 8) * i
      const x = p.x + Math.cos(a) * r,
        z = p.z + Math.sin(a) * r
      const y = bed(x, z)
      if (
        Math.abs(y - p.y) >= 0.3 * r ||
        y <= head(z) * channelWeight(x, z) + 0.09 ||
        !clearGround(x, z, y) ||
        blocked?.(x, y + 0.18, z)
      )
        return radius
    }
    radius = r
  }
  return radius
}

export function rangePatches(clearGround, bed, blocked, branches = [], lowlands = false) {
  const shadeAt = canopy(branches)
  // Jitter one candidate per square metre using a stream independent of
  // planting and behaviour. Draw before filtering so changing a single
  // obstacle doesn't reroll the other side of the bay.
  const random = rng(4817)
  const candidates = []
  for (let row = south; row < north; row++) {
    for (let col = west; col < east; col++) {
      const x = col + random(),
        z = row + random(),
        priority = random()
      if (!inStrand(x, z, 0.45)) continue
      const y = bed(x, z)
      if (!clearGround(x, z, y) || y < head(z) * channelWeight(x, z) + 0.18 || blocked?.(x, y + 0.6, z)) continue
      const shade = shadeAt(x, y, z)
      // Favor the low, open strand and the shady trail over high ridges.
      const score = priority + 0.24 * shade - 0.18 * Math.abs(y - 0.6)
      candidates.push({ x, y, z, shade, score })
    }
  }
  const patches = []
  for (const p of candidates.sort((a, b) => b.score - a.score)) {
    if (patches.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 3.6)) continue
    const radius = opening(p, clearGround, bed, blocked)
    if (radius) patches.push({ x: p.x, y: p.y, z: p.z, shade: p.shade, zone: zone(p.x, p.z), radius })
    if (patches.length === 32) break
  }
  if (lowlands) {
    // One viable opening per cell keeps remote beaches from being crowded
    // out by the cove. Try four stratified points before giving up. Never
    // turn a steep hillside or a high, flat summit into a feeding patch.
    const sample = rng(0x4107)
    for (let row = -26; row < 66; row += 8) {
      for (let col = -45; col < 45; col += 8) {
        let found = false
        for (let i = 0; i < 4; i++) {
          const x = col + 4 * ((i & 1) + sample())
          const z = row + 4 * ((i >> 1) + sample())
          if (found || !inRange(x, z, 0.45) || inStrand(x, z)) continue
          const y = bed(x, z)
          if (y < 0.18 || y > 4 || !clearGround(x, z, y) || blocked?.(x, y + 0.6, z)) continue
          if (patches.some((q) => (q.x - x) ** 2 + (q.z - z) ** 2 < 4.5 ** 2)) continue
          const radius = opening({ x, y, z }, clearGround, bed, blocked, 0.75)
          if (!radius) continue
          patches.push({ x, y, z, radius, shade: shadeAt(x, y, z), zone: zone(x, z) })
          found = true
        }
      }
    }
  }
  return patches
}

// Test an outward approach to the actual support against the live trunk
// sections. Prefer level, exposed ribs with room clear of adjacent crowns.
function approach(p, blocked, crowns) {
  const c = p.crown
  const dx = p.x - c.x,
    dz = p.z - c.z
  const span = Math.hypot(dx, dz)
  if (span < 0.01) return -Infinity
  for (let i = 0; i <= 5; i++) {
    const r = 0.25 * i
    if (blocked?.(p.x + (dx * r) / span, p.y + 0.1 + r * 0.25, p.z + (dz * r) / span)) return -Infinity
  }
  // The inner fronds of an adjacent crown can overhang a clear trunk.
  let room = 4
  if (p.type === 'palm') {
    for (const other of crowns) {
      if (other !== c) room = Math.min(room, Math.hypot(p.x - other.x, p.y - other.y, p.z - other.z))
    }
    if (room < 2.2) return -Infinity
  }
  return (p.fruit ? 5 : 0) + room + span + 0.25 * (p.y - c.y) - Math.abs(p.slope) - p.shade
}

export function rangePerches(perches, blocked, bed, discoverable) {
  const shadeAt = canopy(perches)
  const crowns = new Set(perches.filter((p) => p.crown).map((p) => p.crown))
  const trees = new Map()
  const rocks = []
  for (const p of perches) {
    const margin = p.type === 'palm' ? 0.16 : 0
    if (!inRange(p.x, p.z, margin)) continue
    if (!inStrand(p.x, p.z, margin) && (!bed || bed(p.x, p.z) > 4)) continue
    const site = { ...p, zone: zone(p.x, p.z), shade: shadeAt(p.x, p.y, p.z) }
    if (p.type === 'rock') {
      if (p.y > 0.25 && !blocked?.(p.x, p.y + 0.1, p.z)) rocks.push(site)
    } else if (p.crown) {
      const score = approach(site, blocked, crowns)
      if (!Number.isFinite(score)) continue
      if (!trees.has(p.crown)) trees.set(p.crown, [])
      trees.get(p.crown).push({ site, score })
    }
  }
  const chosen = []
  for (const options of trees.values()) {
    const [best, ...others] = options.sort((a, b) => b.score - a.score)
    chosen.push(best.site)
    const second = others.find(
      ({ site: p, score }) =>
        (p.fruit || score >= best.score - 0.45) &&
        Math.hypot(p.x - best.site.x, p.z - best.site.z) > (p.type === 'palm' ? 2.5 : 0.55),
    )
    if (second) chosen.push(second.site)
    // Preserve the small set of familiar anchors used for starting and
    // roosting. The remaining sound ribs can be found by individual birds.
    if (discoverable)
      for (const { site } of others)
        if (site !== second?.site && site.type === 'palm' && site.sample) discoverable.push(site)
  }
  // One high lookout per talus pile, so dense clumps do not dominate.
  for (const p of rocks.sort((a, b) => b.y - a.y)) {
    if (!chosen.some((q) => q.type === 'rock' && Math.hypot(q.x - p.x, q.z - p.z) < 3.5)) chosen.push(p)
  }
  return chosen
}
