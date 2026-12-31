import * as T from 'three'
import { smooth } from './coast.js'
import { nearbySources } from './shore-pages.js'

// Fixed world-space sites, independent of the survey and selected LOD.
// A centimetre-scale patch describes existing aerated water, not new air.
const pitch = 0.04
const range = 7, slack = .5
const crossingWindow = .25
const limit = 384
const siteBudget = 384
export const rockTopCapacity = 2 * limit
const hash = (n) => {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d)
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

// Like the shore profile, rasterize the highest actual triangle. Keep
// metre-space heights rather than packed bytes so a millimetre cap sits
// on the scan, including a tilted pebble. This runs once at placement.
function scanTop(geometry, matrix, candidates = null) {
  const position = geometry.attributes.position, index = geometry.index?.array
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const box = geometry.boundingBox.clone().applyMatrix4(matrix)
  const sites = new Map()
  if (!candidates && (box.min.y > .65 || box.max.y < -.12)) return sites
  // Bound pre-placement work on giant exposed cliffs. Keep full 4 cm
  // spacing on the little stones. A coarse world-aligned subset on a
  // broad rock still samples the same exact triangles in both profiles.
  const area = (box.max.x - box.min.x) * (box.max.z - box.min.z)
  const stride = candidates?.values().next().value?.stride ?? Math.max(1, Math.ceil(Math.sqrt(area / (pitch * pitch * siteBudget * 4))))
  const xyz = new Float32Array(3 * position.count), point = new T.Vector3()
  let low = Infinity, high = -Infinity
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(matrix).toArray(xyz, 3 * i)
    low = Math.min(low, point.y)
    high = Math.max(high, point.y)
  }
  if (!candidates && (low > .65 || high < -.12)) return sites
  // The temporary scan visits only a bounded local grid. Integer keys
  // avoid allocating a coordinate string for every triangle/sample test.
  // Keep the public world-space string key and insertion order unchanged.
  let minCol = Infinity, maxCol = -Infinity, minRow = Infinity, maxRow = -Infinity
  for (let i = 0; i < xyz.length; i += 3) {
    const col = Math.floor(xyz[i] / pitch), row = Math.floor(xyz[i + 2] / pitch)
    minCol = Math.min(minCol, col); maxCol = Math.max(maxCol, col)
    minRow = Math.min(minRow, row); maxRow = Math.max(maxRow, row)
  }
  const width = maxCol - minCol + 1, height = maxRow - minRow + 1
  const numeric = [minCol, maxCol, minRow, maxRow, width * height].every(Number.isSafeInteger)
  const keyAt = numeric ? (col, row) => (row - minRow) * width + (col - minCol) : (col, row) => col + ':' + row
  const selected = candidates && new Map()
  if (selected) for (const q of candidates.values()) {
    // Out-of-bounds points cannot belong to the displayed triangle scan.
    if (q.col >= minCol && q.col <= maxCol && q.row >= minRow && q.row <= maxRow)
      selected.set(keyAt(q.col, q.row), q)
  }
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
  function bounds(points) {
    for (const q of points.values()) {
      x0 = Math.min(x0, q.col); x1 = Math.max(x1, q.col)
      z0 = Math.min(z0, q.row); z1 = Math.max(z1, q.row)
    }
  }
  if (candidates) bounds(candidates)
  function sweep(mode) {
    for (let i = 0, count = index?.length ?? position.count; i < count; i += 3) {
      const a = 3 * (index ? index[i] : i), b = 3 * (index ? index[i + 1] : i + 1), c = 3 * (index ? index[i + 2] : i + 2)
      const x = xyz[a], y = xyz[a + 1], z = xyz[a + 2]
      const hi = Math.max(y, xyz[b + 1], xyz[c + 1]), lo = Math.min(y, xyz[b + 1], xyz[c + 1])
      if (mode === 0 && (lo > .65 || hi < -.12)) continue
      const ux = xyz[b] - x, uz = xyz[b + 2] - z, vx = xyz[c] - x, vz = xyz[c + 2] - z
      let left = Math.floor((x + Math.min(0, ux, vx)) / pitch), right = Math.floor((x + Math.max(0, ux, vx)) / pitch)
      let south = Math.floor((z + Math.min(0, uz, vz)) / pitch), north = Math.floor((z + Math.max(0, uz, vz)) / pitch)
      if (mode) {
        left = Math.max(left, x0); right = Math.min(right, x1)
        south = Math.max(south, z0); north = Math.min(north, z1)
      }
      const startRow = Math.ceil(south / stride) * stride
      const startCol = Math.ceil(left / stride) * stride
      if (startRow > north || startCol > right) continue
      const det = ux * vz - uz * vx
      if (Math.abs(det) < 1e-9) continue
      const uy = xyz[b + 1] - y, vy = xyz[c + 1] - y
      const slopeX = (uy * vz - vy * uz) / det, slopeZ = (ux * vy - vx * uy) / det
      // Squared slope rejects the common cases without a robust hypot.
      // Close to the cutoff, and for every accepted point, use the exact
      // original Math.hypot result (including its rounding).
      let slope
      const squared = slopeX * slopeX + slopeZ * slopeZ
      const near = !(squared < 2.89 - 1e-12 || squared > 2.89 + 1e-12)
      if (near) slope = Math.hypot(slopeX, slopeZ)
      if (mode === 0 && (near ? slope >= 1.7 : squared > 2.89)) continue
      // The first pass already includes every low, upward-facing point.
      // The second checks only the candidate sites against any higher
      // or steeper triangle, so cliffs never allocate vast unused maps.
      if (mode === 1 && hi <= .65 && (near ? slope < 1.7 : squared < 2.89)) continue
      for (let row = startRow; row <= north; row += stride)
        for (let col = startCol; col <= right; col += stride) {
        const key = keyAt(col, row)
        const prior = mode === 2 ? selected.get(key) : sites.get(key)
        if (mode && !prior) continue
        // Jitter within each cell rather than stamping a square grid.
        const id = Math.imul(col, 73856093) ^ Math.imul(row, 19349663)
        const px = prior?.x ?? pitch * (col + .5 + .6 * (hash(id) - .5))
        const pz = prior?.z ?? pitch * (row + .5 + .6 * (hash(id ^ 0x39ac27) - .5))
        const s = ((px - x) * vz - (pz - z) * vx) / det
        const t = ((pz - z) * ux - (px - x) * uz) / det
        if (s < 0 || t < 0 || s + t > 1) continue
        const height = y + s * uy + t * vy
        if (mode === 0 && (height < -.12 || height > .65)) continue
        if (height <= (sites.get(key)?.y ?? -Infinity)) continue
        slope ??= Math.hypot(slopeX, slopeZ)
        sites.set(key, { col, row, stride, x: px, y: height, z: pz, slopeX, slopeZ, slope, seed: hash(id ^ 0x793be1) })
      }
    }
  }
  if (candidates) sweep(2)
  else {
    sweep(0)
    if (sites.size) {
      bounds(sites)
      sweep(1)
      for (const [key, q] of sites) if (q.y > .65 || q.slope >= 1.7) sites.delete(key)
    }
  }
  return new Map(Array.from(sites.values(), q => [q.col + ':' + q.row, q]))
}

// Use the canonical scan for physics; substitute only the draw height
// and slopes when the actual mesh is a simplified version. A missing
// LOD triangle hides the cap without changing its wetting history.
export function registerRockTop(sites, canonical, displayed, matrix, ground) {
  let top = scanTop(canonical, matrix)
  for (const [key, q] of top) {
    if (q.y < ground(q.x, q.z) + .006 || q.y <= (sites.get(key)?.y ?? -Infinity)) top.delete(key)
  }
  if (!top.size) return
  // A broad shelf can contribute no more than a fixed number of sites.
  // Seed order thins the same surface on every device, without stripes.
  if (top.size > siteBudget) top = new Map([...top].sort((a, b) => a[1].seed - b[1].seed).slice(0, siteBudget))
  const visible = canonical === displayed ? top : scanTop(displayed, matrix, top)
  for (const [key, q] of top) {
    const seat = visible.get(key)
    q.seat = seat?.y
    q.slopeX = seat?.slopeX ?? 0
    q.slopeZ = seat?.slopeZ ?? 0
    sites.set(key, q)
  }
}

// Optical reservoir. The local water supplies the film only during a
// real aerated overtopping. On exposure, retain it at the rock rather
// than transporting it with a virtual dry wall's waterline. Roughness
// and seawater chemistry are unresolved; the rates are visual tuning.
export class RockTopFoam {
  constructor(shore) {
    this.shore = shore
    const sites = [...(shore.rocks.topFoamSites?.values() ?? [])]
    // Keep a separate ordering for each tile meeting at a corner. Distant moves
    // replace slots. Only the candidate order is cached, not water or foam.
    const tiles = Array.from({ length: 4 }, () => ({ select: nearbySources(sites, range) }))
    const ring = []
    let active, centerX, centerZ
    this.near = (player) => {
      const x = Math.floor(player.x / 4), z = Math.floor(player.z / 4)
      const tile = tiles[(x & 1) + 2 * (z & 1)]
      if (x !== tile.x || z !== tile.z) {
        tile.x = x; tile.z = z
        tile.near = tile.select(player)
        // Rank is scratch only during this sort. The retained arrays
        // depend on the order of the references, not their later ranks.
        for (const p of tile.near)
          p.tileRank = (p.x - 4 * x - 2) ** 2 + (p.z - 4 * z - 2) ** 2
        tile.near.sort((a, b) => a.tileRank - b.tileRank || a.seed - b.seed || a.x - b.x || a.z - b.z)
      } else if (active === tile && (player.x - centerX) ** 2 + (player.z - centerZ) ** 2 < slack * slack) return ring
      active = tile
      // Keep half a metre of slack as the player moves within this tile.
      // Preserve the sorted order and the exact seven-metre test below.
      centerX = player.x; centerZ = player.z
      ring.length = 0
      for (const p of tile.near)
        if ((p.x - centerX) ** 2 + (p.z - centerZ) ** 2 <= (range + slack) ** 2) ring.push(p)
      return ring
    }
    this.live = []
    this.last = undefined
    this.tick = 0
  }
  clear(p) {
    p.live = p.covered = false
    p.air = p.liquid = 0
  }
  reset() {
    for (const p of this.live) this.clear(p)
    this.live.length = 0
    this.last = undefined
    this.tick = 0
  }
  // Work once for each committed shore snapshot, not the render frame.
  step(player, frameDt) {
    const { shore, live } = this
    const clock = shore.last
    if (clock === this.last) return
    const dt = this.last === undefined ? 0 : clock - this.last
    // One missed survey can span two ordinary frames. Keep aging already
    // exposed bubbles, but never reconstruct an unobserved wet crossing.
    const missed = dt > crossingWindow
    const reset = dt < 0 || dt > 2 * crossingWindow || (missed && frameDt > crossingWindow)
    if (reset) this.reset()
    this.last = clock
    if (dt <= 0 || reset) return
    const tick = ++this.tick
    for (const p of missed ? live : this.near(player)) {
      if (missed && p.covered) continue
      if ((p.x - player.x) ** 2 + (p.z - player.z) ** 2 > range * range) continue
      // Retirements compact the live list after this pass. Until then
      // a new site cannot displace a loaded one or use its slot.
      if (!p.live && live.length >= limit) continue
      const pool = shore.local(p.x, p.z)
      const i = pool?.index(p.x, p.z) ?? -1
      const depth = i >= 0 && pool.weight[i] > 0 ? pool.model.depth[i] : 0
      if (!p.live && depth < .0025) continue
      // The spring uses c for fresh water, and its separate foam field.
      const source = depth >= .0025 ? (pool.surfaceAir?.(i) ?? pool.foam?.[i] ?? 0) : 0
      if (!p.live && source <= .025) continue
      p.seen = tick
      // The feathered pool boundary also evaluates the analytic tide.
      // Use the committed shore clock for that part, not render time.
      const level = shore.level(p.x, p.z, clock)
      p.level = level
      const gap = level - p.y
      // A solved wet rock cell is allowed; a virtual dry height or merely
      // damp rock cannot create foam. Hysteresis avoids edge flicker.
      const immersed = depth >= .0025 && gap > (p.covered ? .0005 : .0025)
      if (!immersed) {
        if (p.live) p.covered = false
        continue
      }
      if (missed) {
        this.clear(p) // Rinse the old deposit, don't charge a new one.
        continue
      }
      const load = smooth(.025, .29, source) * smooth(.002, .014, gap)
      if (!p.live) {
        if (load < .015) continue
        p.live = true
        p.covered = false
        live.push(p)
      }
      // A newly submerged remnant is rinsed. The replacement must be
      // supplied by THIS crossing, never the last detached bubble cap.
      if (!p.covered) p.air = p.liquid = 0
      p.covered = true
      if (source <= .018) {
        this.clear(p)
        continue
      }
      const fill = 1 - Math.exp(-dt * (load >= p.air ? 12 : 2.4))
      p.air += (load - p.air) * fill
      p.liquid += (Math.min(1, .15 + .85 * load) - p.liquid) * fill
    }
    let kept = 0
    for (const p of live) {
      if (!p.live) continue
      if (p.seen !== tick && p.covered) {
        this.clear(p) // Unobserved submerged foam is not a new deposit.
        continue
      }
      if (!p.covered) {
        const slope = smooth(.15, 1.7, p.slope)
        // Thin films drain more slowly as liquid disappears. Exposed
        // convex slopes lose support sooner. The seed varies rupture
        // thresholds; it does not move the site or reload it in dry air.
        p.liquid /= 1 + dt * (1.1 + 1.7 * slope + .35 * p.seed) * p.liquid
        p.air *= Math.exp(-dt * (.54 + .65 * slope + .92 * (1 - p.liquid)))
      }
      if (!p.covered && (p.air < .009 || p.liquid < .025)) {
        this.clear(p)
        continue
      }
      live[kept++] = p
    }
    live.length = kept
  }
  // Reuse the existing mound and translucent dome shell in one draw.
  // The water and the opaque rock depth remain the optical occluders.
  // Each site can contribute at most one mound and one resolved cap.
  draw(clusters, at) {
    for (const p of this.live) {
      if (p.covered || !Number.isFinite(p.seat) || p.level > p.seat + .0005) continue
      const cover = p.air * smooth(.075, .32, p.liquid)
      if (cover < .02) continue
      const radius = (.021 + .007 * p.seed) * (.55 + .45 * Math.sqrt(cover))
      clusters.parcel.setXYZW(at, p.x, p.seat + .0007, p.z, radius)
      clusters.roll.setXYZW(at, 0, 0, 0, p.seed)
      clusters.left.setXYZW(at, 0, p.liquid, p.slopeX, p.slopeZ)
      clusters.right.setXYZW(at, 0, 0, 0, 0)
      clusters.foam.setXYZW(at++, .76 * cover, .0018 + .0082 * cover, 0, -3)
      // Broad domes lose their support before the last fine bubbles.
      // Individual size-dependent thresholds make the cells pop at
      // different instants rather than fading the entire rock uniformly.
      const threshold = .19 + .21 * p.seed
      const intact = smooth(threshold, threshold + .085, p.liquid)
      if (intact < .018) continue
      clusters.parcel.setXYZW(at, p.x, p.seat + .001, p.z, .0038 + .007 * p.seed ** 2)
      clusters.roll.setXYZW(at, 0, 0, 0, p.seed)
      clusters.left.setXYZW(at, 0, 0, 0, 0)
      clusters.right.setXYZW(at, 0, 0, 0, 0)
      clusters.foam.setXYZW(at++, .86 * cover * intact, 0, 0, .78)
    }
    return at
  }
}
