import { sandStart } from './wave-layout.js'
import { meetingDrift, opposedSpeed, pocketLimit, selectPocket, shallowBreak } from './beach-flow.js'
import { markAtlas } from './shore-atlas.js'
import { smooth } from './coast.js'
import { surveyIndex } from './shore-pages.js'
import { channelWeight } from './spring-layout.js'

// Follow the two wet faces across ~half a metre. The component shared by
// both flows carries a glancing seam along the shore. Only the inward
// components make a fold. A rotating eddy has no net compression.
const D = Math.SQRT1_2
const directions = [
  [1, 0],
  [0, 1],
  [D, D],
  [D, -D],
]

function thickness(s, i) {
  if (s.model) return s.model.depth[i]
  return s.previousHeight[i] - ((s.contact.signal[4 * i + 2] * 1.12) / 255 - 0.66)
}

function wetFace(s, i) {
  if (s.model ? s.solid[i] : !s.advected[i] || s.flow.distance[i] === 0) return false
  return thickness(s, i) >= 0.006
}

export function crossing(s, i, step, depth, rise, hit) {
  hit.lift = 0
  if (depth <= 0.008 || depth >= 0.56 || rise <= 0.006) return 0
  const { w, flow, model } = s
  const u = model ? model.u : s.velocityX
  const v = model ? model.v : s.velocityZ
  const row = step * w
  const compression = u[i - step] - u[i + step] + v[i - row] - v[i + row]
  if (compression < 0.074 || (!model && flow.distance[i] <= step)) return 0
  let best = 0.038
  for (let axis = 0; axis < 4; axis++) {
    const [ax, az] = directions[axis]
    const stride = Math.sign(ax) + Math.sign(az) * w
    const off = step * stride
    const l = i - off,
      r = i + off
    const closing = opposedSpeed(u[l] * ax + v[l] * az, -u[r] * ax - v[r] * az)
    if (closing <= best) continue
    const dx = u[l] - u[r],
      dz = v[l] - v[r]
    if (Math.abs(dx * az - dz * ax) > 2.6 * closing) continue
    // Do not bridge a dry tongue or a thin rock between the two probes.
    let wet = true
    for (let k = 1; k <= step; k++) {
      const a = i - k * stride,
        b = i + k * stride
      if (!wetFace(s, a) || !wetFace(s, b)) {
        wet = false
        break
      }
      // Like the basin roller, require open wet faces across each
      // diagonal corner. The diagonal directions both step one column.
      if (axis > 1 && (!wetFace(s, a + 1) || !wetFace(s, a + stride - 1) ||
          !wetFace(s, b - 1) || !wetFace(s, b - stride + 1))) {
        wet = false
        break
      }
    }
    if (!wet) continue
    best = closing
    const norm = 1 / Math.sqrt(dx * dx + dz * dz)
    hit.nx = dx * norm
    hit.nz = dz * norm
    // The middle cell can be nearly at rest. Carry the seam with the
    // tangential current shared by the two incoming sheets.
    hit.along = hit.nx * v[l] - hit.nz * u[l]
    hit.incoming = u[l] * hit.nx + v[l] * hit.nz
    hit.returning = -(u[r] * hit.nx + v[r] * hit.nz)
    hit.drift = meetingDrift(hit.incoming, -hit.returning, thickness(s, l), thickness(s, r))
  }
  // A weak meeting can lift a clear lip well before it entrains air.
  // Use part of the long-wave head u*sqrt(h/g) for the unresolved crest.
  // The bulk rise already belongs to the shared shallow-water solution.
  hit.lift =
    Math.min(0.012, 0.26 * depth, 0.52 * best * Math.sqrt(depth / 9.81)) *
    smooth(0.038, 0.11, best) *
    smooth(0.006, 0.065, rise) *
    smooth(0.008, 0.02, depth) *
    (1 - smooth(0.1, 0.24, depth))
  return (
    smooth(0.066, 0.34, best) *
    smooth(0.012, 0.17, rise) *
    smooth(0.008, 0.033, depth) *
    (1 - smooth(0.19, 0.56, depth))
  )
}

// The mobile load comes from a turbulent bore on a shallow bed. A swift
// return current can rework sand, but slow drainage cannot keep it aloft.
export function pickup(depth, rise, speed2, breaker, fold) {
  const energy = Math.max(fold, breaker, smooth(0.018, 0.19, rise))
  const stir = Math.max(
    energy * smooth(0.009, 0.26, speed2),
    0.63 * fold,
    0.47 * smooth(0.36, 1.24, speed2),
  )
  return stir * smooth(0.001, 0.009, depth) * (1 - smooth(0.04, 0.185, depth))
}

// Reuse BA above the sand tile. Night flashes own RG. The grid follows the
// player in whole cells so surface filaments and sand keep world positions
// across steps, camera turns and transitions between the two shore surveys.
export function surfContact(s) {
  const atlas = s.atlas.image
  const left = sandStart,
    top = 4 * s.sand.h + 4
  const scale = s.w / 96,
    size = 15 * scale
  if (size > 3 * s.sand.w || top + size > atlas.height) throw Error('No space for swash contact')
  const uv = [
    scale / atlas.width,
    scale / atlas.height,
    (left + size / 2) / atlas.width,
    (top + size / 2) / atlas.height,
  ]
  const shift = { x: 0, z: 0 }
  // Keep the strongest separate patches, as in the basin solver. Reuse
  // these four records across ticks, including when the tile scrolls.
  const events = []
  const spares = Array.from({ length: pocketLimit }, () => ({}))
  const hit = { nx: 0, nz: 0, lift: 0 }
  const indices = new Int32Array(size * size)
  // Queue one tangent per fresh collision. Apply after all cells have
  // solved so foam cannot cascade down a row or trigger another splash.
  const canSpread = new Uint8Array(indices.length)
  const fans = new Float32Array(3 * indices.length)
  let pressure = new Float32Array(indices.length),
    previous = new Float32Array(indices.length)
  let old = new Float32Array(2 * size * size),
    next = new Float32Array(old.length)
  // Contact usually occupies a small part of the tile. The old patch
  // can still fade over a now-empty cell, so retain both footprints.
  let box = { left: size, top: size, right: 0, bottom: 0 },
    prior = { ...box }
  let last,
    prevX,
    prevZ,
    active = false,
    interpolate = false,
    scrollX = 0,
    scrollZ = 0,
    shown = 1
  function reset() {
    last = undefined
  }
  // After the swap, old holds the latest solve and next still holds its
  // predecessor. Align the overlapping world cells before blending only
  // the visible load. Advection and spray always use the unfiltered solve.
  function present(blend) {
    if (!interpolate || last === undefined || blend === shown) return
    shown = blend
    const { data, width } = atlas
    const offset = 2 * (scrollX + size * scrollZ)
    const x0 = Math.max(0, -scrollX, Math.min(box.left, prior.left - scrollX)),
      x1 = Math.min(size, size - scrollX, Math.max(box.right, prior.right - scrollX))
    const z0 = Math.max(0, -scrollZ, Math.min(box.top, prior.top - scrollZ)),
      z1 = Math.min(size, size - scrollZ, Math.max(box.bottom, prior.bottom - scrollZ))
    let changed = false
    for (let b = z0; b < z1; b++) {
      let out = 4 * (left + x0 + (top + b) * width) + 2
      for (let a = x0; a < x1; a++, out += 4) {
        const k = 2 * (a + b * size)
        const j = k + offset
        const sand = Math.round(255 * (next[j] + blend * (old[k] - next[j])))
        const seam = Math.round(255 * (next[j + 1] + blend * (old[k + 1] - next[j + 1])))
        if (data[out] === sand && data[out + 1] === seam) continue
        data[out] = sand
        data[out + 1] = seam
        changed = true
      }
    }
    // Trim only the trailing edges so a skipped draw still merges
    // under the shared flash/contact origin without another write.
    if (changed) markAtlas(s.atlas, left, top, x1, z1)
  }
  function spread(cell, amount) {
    const k = 2 * cell + 1
    if (amount <= next[k] || !canSpread[cell]) return
    next[k] = amount
    const at = left + (cell % size) + (top + Math.floor(cell / size)) * atlas.width
    atlas.data[4 * at + 3] = Math.round(255 * amount)
  }
  // The fixed survey and obstacle mask never change after geology. Shift
  // the overlapping rectangle in one copy and replace the wrapped cells
  // in the entering rows and columns. Live window checks stay in advance.
  function mapSurvey(x0, z0, dx, dz, fresh) {
    const w = s.w
    const overlap = !fresh && Math.abs(dx) < size && Math.abs(dz) < size
    if (overlap) {
      const offset = dx + dz * size
      indices.copyWithin(Math.max(0, -offset), Math.max(0, offset))
    }
    for (let b = 0; b < size; b++) {
      const full = !overlap || b + dz < 0 || b + dz >= size
      if (!full && !dx) continue
      const start = full || dx < 0 ? 0 : size - dx
      const end = full || dx > 0 ? size : -dx
      const z = (z0 + b + 0.5) / scale - 7.5
      for (let a = start; a < end; a++) {
        const x = (x0 + a + 0.5) / scale - 7.5
        const i = surveyIndex(x, z, w, s.pages)
        // Reserve -1 for cells beyond the survey.
        const blocked = i >= 0 && (
          !s.advected[i] || s.flow.distance[i] <= 1 ||
          s.data[4 * i + 3] > 128 || channelWeight(x, z) > 0.1
        )
        indices[a + b * size] = blocked ? -2 : i
      }
    }
  }
  function advance(p, crest) {
    const time = s.last
    if (last === time) return
    const dt = time - last
    const fresh = last === undefined || dt <= 0 || dt >= 0.36
    const x0 = Math.round(p.x * scale),
      z0 = Math.round(p.z * scale)
    const dx = x0 - prevX,
      dz = z0 - prevZ
    prevX = x0
    prevZ = z0
    last = time
    shift.x = x0 / scale
    shift.z = z0 / scale
    const decay = fresh ? 0 : Math.exp(-dt / 0.52)
    const settle = fresh ? 0 : Math.exp(-dt / 0.19)
    const w = s.w,
      signal = s.contact.signal
    while (events.length) spares.push(events.pop())
    let fanCount = 0
    if (fresh || dx || dz) mapSurvey(x0, z0, dx, dz, fresh)
    pressure.fill(0)
    canSpread.fill(0)
    const window = s.windowActive && s.roaming
    let minX = size, minZ = size, endX = 0, endZ = 0
    for (let b = 0; b < size; b++) {
      const z = (z0 + b + 0.5) / scale - 7.5
      let out = 4 * (left + (top + b) * atlas.width) + 2
      for (let a = 0; a < size; a++, out += 4) {
        const k = 2 * (a + b * size)
        next[k] = next[k + 1] = atlas.data[out] = atlas.data[out + 1] = 0
        let i = indices[k / 2]
        if (i === -2) continue
        const x = (x0 + a + 0.5) / scale - 7.5
        let local = i === -1
        if (local) {
          if (!window) continue
          i = window.index(x, z)
          if (i < 0 || !window.weight[i] || window.solid[i]) continue
        } else if (i >= s.pageSize ? !s.sectors.outer : !s.sectors.cove) continue
        else if (window && i >= s.pageSize) {
          // The last survey cell lacks a neighbour for the opposing flow.
          // Take both sides from one fully covered patch, even while
          // standing still as the moving bed loads or shifts underneath.
          const col = i % w, offset = i - s.pageSize
          if (col === 0 || col === w - 1 || offset < w || offset >= s.pageSize - w) {
            const j = window.index(x, z)
            if (j >= 0 && window.weight[j] === 1) {
              if (window.solid[j]) continue
              i = j
              local = true
            }
          }
        }
        const source = local ? window : s
        const d = thickness(source, i)
        if (d < 0.001 || d > 0.58) continue
        canSpread[k / 2] = +(d >= 0.006)
        const u = local ? window.model.u[i] : s.velocityX[i]
        const v = local ? window.model.v[i] : s.velocityZ[i]
        const rise = local ? window.rise[i] : (signal[4 * i + 3] - 128) / 252
        const step = local ? Math.round(0.25 / window.dx) : i >= s.pageSize ? 1 : Math.round(w / 192)
        const stride = source.w
        const col = i % stride, row = local ? i : i % s.pageSize
        const cells = local ? window.model.n : s.pageSize
        let fold = 0
        if (col >= step && col < stride - step && row >= step * stride && row < cells - step * stride) {
          fold = crossing(source, i, step, d, rise, hit)
          // Keep the clear pressure ridge even when the sand is too
          // deep for this meeting to entrain bubbles or eject spray.
          if (fold) {
            const pool = s.local?.(x, z)
            if (pool?.porous) {
              const j = pool.index(x, z)
              if (j >= 0 && !pool.solid[j]) fold *= 1 - pool.weight[j] * (1 - shallowBreak(d, rise))
            }
          }
          if (hit.lift > 0) {
            pressure[k / 2] = hit.lift
            // Only inject a new rise, never the sustained head. Compare
            // at the same world point even as the player's tile scrolls.
            const col0 = a + dx,
              row0 = b + dz
            if (!fresh && col0 >= 0 && col0 < size && row0 >= 0 && row0 < size) {
              const lift = hit.lift - previous[col0 + size * row0]
              if (lift > 0.00032) crest?.(x, z, hit.nx, hit.nz, lift)
            }
          }
        }
        const breaker = local ? window.breaking[i] : s.current[4 * i + 2] / 255
        let sand = pickup(d, rise, u * u + v * v, breaker, fold)
        let remnant = 0
        if (!fresh) {
          const ax = a + dx - u * dt * scale,
            az = b + dz - v * dt * scale
          if (ax >= 0 && az >= 0 && ax < size - 1 && az < size - 1) {
            const j = 2 * ((ax | 0) + size * (az | 0))
            const fx = ax - (ax | 0),
              fz = az - (az | 0)
            for (let c = 0; c < 2; c++) {
              const m = j + c,
                n = m + 2 * size
              const carried =
                (old[m] * (1 - fx) + old[m + 2] * fx) * (1 - fz) +
                (old[n] * (1 - fx) + old[n + 2] * fx) * fz
              if (c) remnant = carried * decay
              else sand = Math.max(sand, carried * settle)
            }
          }
        }
        const seam = Math.max(remnant, fold)
        if (sand < 0.002 && seam < 0.002) continue
        if (a < minX) minX = a
        if (a >= endX) endX = a + 1
        if (b < minZ) minZ = b
        endZ = b + 1
        next[k] = sand
        next[k + 1] = seam
        atlas.data[out] = Math.round(255 * sand)
        atlas.data[out + 1] = Math.round(255 * seam)
        // Only newly entrained air can eject spray. A second fold can
        // form in older foam before the first patch has drained away.
        if (fresh || fold < 0.32 || fold - remnant < 0.24) continue
        // Split the projected width of an 11 cm fringe between grid axes.
        // A weak or lingering fold leaves the surrounding water clear.
        const fringe = 0.11 * scale * smooth(0.24, 0.95, fold - remnant)
        if (fringe > 0.002) {
          fans[fanCount++] = k / 2
          fans[fanCount++] = fringe * hit.nz * hit.nz
          fans[fanCount++] = fringe * hit.nx * hit.nx
        }
        const distance2 = (x - p.x) ** 2 + (z - p.z) ** 2
        const power = 0.52 * fold * (1 - smooth(4, 36, distance2))
        if (power <= 0.14) continue
        const slot = selectPocket(events, x, z, power, spares)
        if (slot < 0) continue
        if (slot === events.length) events.push(spares.pop())
        const event = events[slot]
        event.power = power
        event.x = x
        event.y = local ? window.waterline[i] : s.previousHeight[i]
        event.rise = rise
        event.z = z
        event.nx = hit.nx
        event.nz = hit.nz
        event.along = 0.5 * hit.along
        event.drift = hit.drift
        event.incoming = hit.incoming
        event.returning = hit.returning
      }
    }
    for (let j = 0; j < fanCount; j += 3) {
      const cell = fans[j]
      const col = cell % size
      if (col > 0) spread(cell - 1, fans[j + 1])
      if (col < size - 1) spread(cell + 1, fans[j + 1])
      if (cell >= size) spread(cell - size, fans[j + 2])
      if (cell < indices.length - size) spread(cell + size, fans[j + 2])
    }
    // A new fold can spread one cell beyond the primary patch.
    const fringe = fanCount ? 1 : 0
    const swap = prior
    prior = box
    box = swap
    box.left = minX - fringe
    box.right = endX + fringe
    box.top = minZ - fringe
    box.bottom = endZ + fringe
    const visible = endX > 0
    const saved = previous
    previous = pressure
    pressure = saved
    const tmp = old
    old = next
    next = tmp
    if (visible || active || shown < 1) markAtlas(s.atlas, left, top, size, size)
    interpolate = !fresh && (visible || active)
    scrollX = dx
    scrollZ = dz
    shown = 1
    active = visible
    for (let j = 0; j < events.length; j++) events[j].next = events[j + 1] ?? null
    return events[0]
  }
  return { advance, present, reset, uv, shift }
}
