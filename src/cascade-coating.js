import { rate } from './cascade.js'
import { insideBody } from './cascade-contact.js'
import { drain } from './cascade-froth.js'
import { blocks, ledgeHeight, ledgeWall } from './falls-rock.js'
import { falls } from './jungle-creek.js'

// A wall has one depth per (y,z), a crown one height per (x,z). Keep
// both charts for each tier so water can pass under an overhang. The
// charts share scratch space and publish only occupied vertices.
const ds = .015, dz = .011, width = 289, rows = 161, size = width * rows
const middle = (width - 1) / 2
const { abs, ceil, floor, round, max, min, sqrt, PI } = Math
export const coatingVertices = 7992 // whole nine-vertex rows in the shared buffer
function stoneChart(stage, wall) {
  const bed = new Float32Array(size), face = new Int8Array(size)
  const origin = wall ? falls.y + falls.drop + .06 : falls.x + .06
  const sample = wall ? ledgeWall : ledgeHeight
  const support = {}
  // Resolve each static sample once, including empty space at a crack.
  // A nearest-lip fallback is useful for flow queries but cannot support film.
  function survey(i, s, z) {
    bed[i] = sample(stage, s, z, support)
    face[i] = support.block ? 1 + blocks.indexOf(support.block) : -1
  }
  return { stage, wall, bed, face, origin, survey }
}

export function cascadeCoating(position, axis, path, flux, quad, seat) {
  const charts = [stoneChart(0, true), stoneChart(1, true), stoneChart(0, false), stoneChart(1, false)]
  const field = () => new Float32Array(size)
  const depth = field(), rough = field(), froth = field(), age = field(), skin = field(), thickness = field()
  const active = new Uint16Array(size), vertex = new Uint16Array(size)
  const links = new Uint8Array(size)
  const left = 1, right = 2, up = 4, down = 8
  const neighbours = [-1, 1, -width, width]
  let count, v, limit

  function deposit(p, chart, lag, tick) {
    const { wall, bed, face, origin, survey } = chart
    const forward = wall ? -p.vy : -p.vx
    const s = origin - (wall ? p.y : p.x) + forward * lag
    const z = p.z - falls.z + p.vz * lag
    const contact = wall ? p.x + .004 : p.y - .009
    // Clip the footprint to the block carrying the packet, even where
    // a neighbouring block happens to be almost flush with it.
    const row = round((origin - (wall ? p.y : p.x)) / ds)
    const col = round((p.z - falls.z) / dz) + middle
    if (row < 0 || row >= rows || col < 0 || col >= width) return
    const anchor = row * width + col
    if (!face[anchor]) survey(anchor, origin - row * ds, falls.z + (col - middle) * dz)
    const block = face[anchor]
    if (block < 0 || abs(bed[anchor] - contact) > .043) return
    const speed = max(.28, sqrt(p.vx ** 2 + p.vy ** 2 + p.vz ** 2))
    const radius = sqrt(p.volume * rate / (PI * speed))
    // Integrate a compact, flow-aligned thickness footprint. Adjacent
    // grooves add volume here, before there is a surface to light.
    const across = min(.039, .011 + radius * 1.45)
    const length = min(.044, .014 + max(0, forward) / rate)
    const amount = 3 * p.volume / (PI * across * length)
    const start = max(1, ceil((s - length) / ds)), end = min(rows - 2, floor((s + length) / ds))
    const drift = p.vz / max(.45, forward)
    for (let j = start; j <= end; j++) {
      const along = j * ds - s
      const center = z + drift * along
      const left = max(1, ceil((center - across) / dz) + middle)
      const right = min(width - 2, floor((center + across) / dz) + middle)
      const weight = 1 - (along / length) ** 2
      for (let k = left, i = j * width + k; k <= right; k++, i++) {
        const lateral = (k - middle) * dz
        const hat = weight - ((lateral - center) / across) ** 2
        if (hat <= 0) continue
        if (!face[i]) survey(i, origin - j * ds, falls.z + lateral)
        if (face[i] !== block || abs(bed[i] - contact) > .043) continue
        const d = amount * hat * hat
        if (!depth[i]) active[count++] = i
        depth[i] += d
        rough[i] += d * p.rough
        froth[i] += d * p.froth
        age[i] += d * (tick - p.born)
      }
    }
  }

  // A short depth-aware filter. A step in the bed reduces the weight,
  // and neither a dry sample nor a different block can contribute.
  function filter(chart, obstacles) {
    const { bed, face, wall, origin } = chart
    for (let n = 0; n < count; n++) {
      const i = active[n]
      if (depth[i] < .00012) continue
      if (obstacles.length) {
        const s = origin - floor(i / width) * ds, z = falls.z + (i % width - middle) * dz
        const x = wall ? bed[i] : s, y = wall ? s : bed[i]
        let blocked = false
        for (const b of obstacles) if (insideBody(b, x, y, z)) { blocked = true; break }
        if (blocked) continue
      }
      if (v >= limit) break
      vertex[i] = v++
    }
    for (let n = 0; n < count; n++) {
      const i = active[n]
      if (!vertex[i]) continue
      let sum = depth[i], weight = 1, mask = 0
      for (let k = 0; k < 4; k++) {
        const a = i + neighbours[k]
        if (!vertex[a] || face[a] !== face[i]) continue
        const delta = abs(bed[i] - bed[a])
        if (delta >= .031) continue
        mask |= 1 << k
        const w = .58 * (1 - delta / .031) ** 2
        sum += w * depth[a]
        weight += w
      }
      links[i] = mask
      // A thin flowing film has a low, broad crest. Saturate the lift
      // where several streams converge, keeping their optical thickness.
      const d = sum / weight
      thickness[i] = d / (.012 + d)
      skin[i] = bed[i] + (wall ? -1 : 1) * (.001 + .013 * d / (.014 + d))
    }
  }

  function surface(chart, lag, tick, obstacles, exposure) {
    const { wall, origin } = chart
    const start = v
    filter(chart, obstacles)
    const survival = drain(1, lag, true)
    for (let n = 0; n < count; n++) {
      const i = active[n], id = vertex[i]
      if (!id) continue
      const row = floor(i / width), col = i % width
      const mask = links[i]
      const l = mask & left, r = mask & right, u = mask & up, b = mask & down
      const dzSlope = (skin[r ? i + 1 : i] - skin[l ? i - 1 : i]) / (l && r ? 2 * dz : dz)
      const dsSlope = (skin[b ? i + width : i] - skin[u ? i - width : i]) / (u && b ? 2 * ds : ds)
      const s = origin - row * ds, z = falls.z + (col - middle) * dz
      const x = wall ? skin[i] : s, y = wall ? s : skin[i]
      position.setXYZ(id, x, y, z)
      // A single normal per wet vertex, shared by every adjacent triangle.
      if (wall) axis.setXYZ(id, -1, -dsSlope, dzSlope)
      else axis.setXYZ(id, dsSlope, 1, -dzSlope)
      // Fade downstream ends too. The film uses an unsigned edge
      // distance so even a one-cell corner cannot interpolate a glint.
      const edge = !l || !r ? 1 : !u || !b ? .86 : 0
      const color = (col % 3 + 3 - row % 3) % 3
      const d = depth[i]
      path.setXYZW(id, edge, -3 - color, z - falls.z, (tick - age[i] / d) / rate)
      flux.setXYZ(id, thickness[i] * exposure(x, y, z), rough[i] / d, survival * froth[i] / d)
    }
    for (const body of obstacles) seat(body, start, v)
    for (let n = 0; n < count; n++) {
      const i = active[n], b = i + width
      // Require all four links, including the two opposite edges.
      if ((links[i] & right) && (links[i] & down) && (links[i + 1] & down) && (links[b] & right))
        quad(vertex[i], vertex[b], vertex[i + 1], vertex[b + 1])
    }
    for (let n = 0; n < count; n++) {
      const i = active[n]
      links[i] = vertex[i] = depth[i] = rough[i] = froth[i] = age[i] = 0
    }
  }

  return function coat(flow, lag, first, exposure) {
    v = first
    limit = first + coatingVertices
    for (const chart of charts) {
      count = 0
      for (const { points } of flow.film.channels) for (const p of points) {
        if (p.stage === chart.stage && (chart.wall ? p.wall : p.run)) deposit(p, chart, lag, flow.tick)
      }
      if (count) surface(chart, lag, flow.tick, flow.obstacles, exposure)
    }
    return v
  }
}
