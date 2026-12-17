import { land } from './coast.js'
import { poolWeight } from './tide-pool.js'
import { channelBounds } from './spring-layout.js'
import { poolBounds, shoreWindow } from './wave-layout.js'
import { pages } from './shore-pages.js'

const { width, span } = shoreWindow
const west = poolBounds.left
const east = channelBounds.left + channelBounds.width
const north = channelBounds.south + channelBounds.span
const south = channelBounds.south

// A second surf window for beaches outside the rock pool, sand and river.
// The fixed basins keep their own state. Slide by whole cells and preserve
// the overlap so walking along the water doesn't restart a breaking wave.
export function shoreWindowMotion(s) {
  const pool = s.roaming
  const origin = s.surfOrigin
  const ids = new Int32Array(s.w * s.h).fill(-1)
  for (let id = 0; id < s.cells.length; id++) ids[s.cells[id].i] = id
  const linked = []
  function unlink() {
    for (const id of linked) {
      const c = s.cells[id]
      c.poolIndex = -1
      c.basin = undefined
      c.blend = 0
    }
    linked.length = 0
  }
  function reset() {
    if (!s.windowActive) return
    unlink()
    s.windowActive = false
    origin.set(10000, 10000)
    pool.reset()
    pool.linkSites?.(linked)
  }
  function bind() {
    unlink()
    // Both surveys may cross the window at a headland. Project the same
    // metric surface onto each without changing the world cell IDs.
    for (let page = 0; page < s.pages; page++) {
      const tile = pages[page],
        ppm = s.w / tile.span
      const left = Math.max(0, Math.floor((origin.x - tile.left) * ppm))
      const right = Math.min(s.w, Math.ceil((origin.x + width - tile.left) * ppm))
      const start = Math.max(0, Math.floor((origin.y - tile.south) * ppm))
      const end = Math.min(s.h / s.pages, Math.ceil((origin.y + span - tile.south) * ppm))
      for (let b = start; b < end; b++)
        for (let a = left; a < right; a++) {
          const id = ids[page * s.pageSize + b * s.w + a]
          if (id < 0) continue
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
    const { x, z } = p
    let left = Math.round(x * 2) / 2 - width / 2
    let bottom = Math.round(z * 2) / 2 - span / 2
    if (z >= north) bottom = Math.max(north, bottom)
    else if (z <= south) bottom = Math.min(south - span, bottom)
    else if (x <= west) left = Math.min(west - width, left)
    else if (x >= east) left = Math.max(east, left)
    else {
      reset()
      return false
    }
    if (left !== origin.x || bottom !== origin.y) {
      // Skip deep open sea and inland hikes. Keep some hysteresis at
      // the edge of the surf to avoid churning during a shoreline walk.
      const y = land(x, z)
      if (Math.abs(y) > (s.windowActive ? 1.3 : 0.88)) {
        reset()
        return false
      }
      pool.move(left, bottom, t)
      s.windowActive = true
      origin.set(left, bottom)
      bind()
    }
    return pool.advance(t)
  }
  return { advance, reset }
}
