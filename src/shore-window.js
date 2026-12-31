import { land } from './coast.js'
import { shoreCrossings } from './island-waves.js'
import { poolWeight } from './tide-pool.js'
import { channelBounds } from './spring-layout.js'
import { poolBounds, shoreWindow } from './wave-layout.js'
import { pages } from './shore-pages.js'

const { width, span } = shoreWindow
const west = poolBounds.left
const east = channelBounds.left + channelBounds.width
const north = channelBounds.south + channelBounds.span
const south = channelBounds.south
// Start the solve inside the visible foam falloff. Put it to sleep
// only once the nearest crossing leaves the 16 m live-water range.
const wakeDistance = 14,
  sleepDistance = 16

// A world-aligned 33×33 toroidal height cache. The entire largest search
// fits without aliasing. Each slot carries both exact world coordinates,
// so a jump or a negative coordinate cannot reuse a different sample.
// Static terrain heights do not change when the surf window sleeps.
export function shoreHeightCache(height = land) {
  const size = 2 * sleepDistance + 1, count = size * size
  const xs = new Float64Array(count).fill(NaN)
  const zs = new Float64Array(count)
  const values = new Float64Array(count)
  const slot = (v) => ((v % size) + size) % size
  return (x, z) => {
    const i = slot(x) + size * slot(z)
    if (xs[i] !== x || zs[i] !== z) {
      values[i] = height(x, z)
      xs[i] = x
      zs[i] = z
    }
    return values[i]
  }
}

// Stay near the wet edge even when the observer steps back onto a berm.
// Only move on a half-metre crossing, independent of camera direction.
// Nearby crossings follow the actual beach, including concave stretches.
function shoreFocus(x, z, radius, row, sampleHeight) {
  let nearest = radius ** 2
  let dx, dz
  function consider(u, v) {
    const d = u * u + v * v
    if (d < nearest) {
      nearest = d
      dx = u
      dz = v
    }
  }
  if (Math.abs(x) < 64 + radius && z > -44 - radius && z < 84 + radius) {
    const points = shoreCrossings()
    for (let i = 0; i < points.length; i += 2) {
      const u = points[i], v = points[i + 1]
      // The spring and inlet have their own solvers. A crossing in
      // either must not pull the moving grid away from an exposed beach.
      if (u > west && u < east && v > south && v < north) continue
      consider(u - x, v - z)
    }
  }
  // The mountain coast extends beyond the wave chart. Search a small
  // world-aligned strip there, using the same zero crossing as the chart.
  // A one-metre stride oversamples the two-metre mountain survey.
  if (Math.abs(x) + radius >= 63 || z - radius <= -43 || z + radius >= 83) {
    for (let j = -radius; j <= radius; j++) {
      let prev
      for (let i = -radius; i <= radius; i++) {
        const u = Math.round(x) + i,
          v = Math.round(z) + j
        const h = sampleHeight(u, v)
        const below = row[i + radius]
        if (Math.abs(u) >= 63 || v <= -43 || v >= 83) {
          if (i > -radius && h > 0 !== prev > 0) consider(u - x - h / (h - prev), v - z)
          if (j > -radius && h > 0 !== below > 0) consider(u - x, v - z - h / (h - below))
        }
        row[i + radius] = prev = h
      }
    }
  }
  if (dx === undefined) return null
  // Keep the player centred while wading at the break. From farther
  // away leave room for both the incoming bore and its run-up.
  const pull = nearest <= 1 ? 0 : 1 - 1 / Math.sqrt(nearest)
  let left = x + Math.round(2 * dx * pull) / 2 - width / 2
  let bottom = z + Math.round(2 * dz * pull) / 2 - span / 2
  // Only displace a patch that actually intersects the fixed basins.
  // At a headland choose the closest separating edge.
  if (left < east && left + width > west && bottom < north && bottom + span > south) {
    const shift = Math.min(left + width - west, east - left, bottom + span - south, north - bottom)
    if (shift === left + width - west) left = west - width
    else if (shift === east - left) left = east
    else if (shift === bottom + span - south) bottom = south - span
    else bottom = north
  }
  return { left, bottom }
}

// A second surf window for beaches outside the rock pool, sand and river.
// The fixed basins keep their own state. Slide by whole cells and preserve
// the overlap so walking along the water doesn't restart a breaking wave.
export function shoreWindowMotion(s) {
  const pool = s.roaming
  const origin = s.surfOrigin
  // Desktop has more than 65535 sites, but each survey fits in 16 bits.
  // Store a one-based index within its page; zero is an unoccupied texel.
  const split = s.sectors?.firstOuter ?? 0
  const Index = Math.max(split, s.cells.length - split) <= 65535 ? Uint16Array : Uint32Array
  const ids = new Index(s.w * s.h)
  for (let id = 0; id < s.cells.length; id++) {
    const i = s.cells[id].i
    ids[i] = 1 + id - (i >= s.pageSize ? split : 0)
  }
  const linked = []
  const row = new Float64Array(2 * sleepDistance + 1)
  const sampleHeight = shoreHeightCache()
  let lastX, lastZ
  function unlink() {
    for (const id of linked) {
      const c = s.cells[id]
      c.poolIndex = -1
      c.basin = undefined
      c.blend = 0
    }
    linked.length = 0
  }
  function reset(sleep = false) {
    lastX = lastZ = undefined
    if (!s.windowActive) {
      if (!sleep && pool.sandHistory?.recent.size) pool.reset()
      return
    }
    unlink()
    s.windowActive = false
    origin.set(10000, 10000)
    if (sleep) pool.sandHistory?.sleep(pool)
    pool.reset(sleep)
    pool.linkSites?.(linked)
  }
  function bind() {
    unlink()
    // Both surveys may cross the window at a headland. Project the same
    // metric surface onto each without changing the world cell IDs.
    for (let page = 0; page < s.pages; page++) {
      const base = page ? split : 0
      const tile = pages[page],
        ppm = s.w / tile.span
      const left = Math.max(0, Math.floor((origin.x - tile.left) * ppm))
      const right = Math.min(s.w, Math.ceil((origin.x + width - tile.left) * ppm))
      const start = Math.max(0, Math.floor((origin.y - tile.south) * ppm))
      const end = Math.min(s.h / s.pages, Math.ceil((origin.y + span - tile.south) * ppm))
      for (let b = start; b < end; b++)
        for (let a = left; a < right; a++) {
          const site = ids[page * s.pageSize + b * s.w + a]
          if (!site) continue
          const id = base + site - 1
          const c = s.cells[id]
          const weight = poolWeight(c.x, c.z, pool.bounds)
          if (!weight || c.basin) continue
          c.basin = pool
          c.blend = weight
          c.poolIndex = pool.index(c.x, c.z)
          linked.push(id)
        }
    }
    pool.linkSites?.(linked)
  }
  function advance(p, t) {
    if (!p) {
      reset()
      return false
    }
    const x = Math.round(p.x * 2) / 2,
      z = Math.round(p.z * 2) / 2
    if (x !== lastX || z !== lastZ) {
      // Start the adjacent beach before the player walks out of the
      // fixed water. Never replace a cell of the original basin.
      const margin = Math.min(x - west, east - x, z - south, north - z)
      const radius = margin > 0 ? 6 : s.windowActive ? sleepDistance : wakeDistance
      const focus = margin >= 2 ? null : shoreFocus(x, z, radius, row, sampleHeight)
      if (!focus) reset(true)
      else if (focus.left !== origin.x || focus.bottom !== origin.y) {
        const waking = !s.windowActive
        pool.move(focus.left, focus.bottom, t, waking)
        if (waking) pool.sandHistory?.wake(pool, t)
        s.windowActive = true
        origin.set(focus.left, focus.bottom)
        bind()
        // A nearby crossing may actually be inside a fixed basin. Pushing
        // the extra grid past its edge can put every cell on high ground.
        // Keep any overlap, incoming sheet or low bank eligible for run-up.
        if (
          !linked.length &&
          pool.model &&
          pool.model.bed.every((h) => h > 0.7) &&
          !pool.model.depth.some(Boolean)
        ) {
          reset()
        }
      }
      lastX = x
      lastZ = z
    }
    return s.windowActive && pool.advance(t)
  }
  return { advance, reset }
}
