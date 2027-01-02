import { stationAt, upperDischarge } from './upper-course.js'
import { meanDepth, stageDrop, stageFraction, stageSpeed } from './upper-grade.js'
import { obstacles } from './upper-obstacles.js'
import { touchesWood } from './upper-rapids.js'
import { flowFraction } from './rain-cycle.js'
import { smooth } from './coast.js'
import { creekGravel } from './jungle-creek.js'
import { wood } from './upper-wood.js'

const { abs, floor, min, max, sqrt, sin, round, imul } = Math
const rate = 30, life = 48, gravity = 9.81

// A section of the skewed parabolic cut contracts as it drains. The
// approach and tailwater must both carry the same discharge. This is a
// surface roller estimate, not another contribution to the water column.
function section(p, supply) {
  const fraction = 1 - stageDrop(p.level, supply) / p.depth
  const h = meanDepth(p) * fraction
  const u = upperDischarge * supply / (2 * p.width * sqrt(fraction) * h)
  return { h, u, fr: u / sqrt(gravity * h) }
}

export function jumpStrength(up, down, supply) {
  const a = section(up, supply), b = section(down, supply)
  if (a.fr <= 1 || b.fr >= 1 || b.h <= a.h || b.u >= a.u) return 0
  // Bélanger conjugate depth gives a scale for the rise. A drowned
  // jump has a weaker exposed roller even while the jet continues below.
  const target = .5 * a.h * (sqrt(1 + 8 * a.fr ** 2) - 1)
  const rise = (b.h - a.h) / (target - a.h)
  const loss = (a.u ** 2 - b.u ** 2) / (2 * gravity)
  return smooth(1.03, 1.7, a.fr) * smooth(.012, .064, loss) *
    smooth(.12, .86, rise) * (1 - smooth(1.6, 4, rise))
}

// In downstream and cross-channel coordinates, take the perpendicular
// gradient of two compact elliptical stream functions. The inner edges
// carry foam upstream, the outer edges feed it back to the fast shoulders.
export function wakePair(d, c, out) {
  let along = 0, across = 0, bias = 0, swing = 0
  for (let sign = -1; sign <= 1; sign += 2) {
    const x = (d - 2.15) / 1.32, y = (c - sign * .54) / .73
    const q = 3.25 * max(0, 1 - x * x - y * y) ** 2
    along += sign * y * q
    across -= sign * x * q * (.73 / 1.32)
    bias += y * q
    swing -= x * q * (.73 / 1.32)
  }
  out.along = along
  out.across = across
  out.bias = bias
  out.swing = swing
}

// The water strip doubles as a surface transport grid. One row address
// across all meshes lets parcels and wakes cross chunk seams unchanged.
export function streamRollers(grids, start, spacing, columns, chunk) {
  const mid = (columns - 1) / 2
  const rows = [], wakes = [], jumps = [], sources = []
  const n = grids.reduce((count, g) => count + g.attributes.position.count - columns, columns)
  const field = new Float32Array(n * 4)
  const dry = new Float32Array(n), blocked = new Uint8Array(n)
  const along = new Float32Array(n), across = new Float32Array(n)
  const width = columns * 4
  const step = 1 / rate
  let last, layer
  // Duplicate seam vertices share the same live row, including when a
  // previously culled strip returns. No per-tick slice or mesh rebuild.
  for (let i = 0; i < grids.length; i++) {
    const attr = grids[i].attributes.turn, base = i * chunk * width
    attr.array = field.subarray(base, base + attr.array.length)
  }
  for (let r = 0; r < n / columns; r++) {
    const p = stationAt(start + r * spacing)
    const part = min(grids.length - 1, floor(r / chunk))
    const grid = grids[part].attributes
    const from = (r - part * chunk) * columns
    p.ds = (p.width + .13) / mid
    p.hydraulic = grid.section.getW(from + mid) % 1
    rows.push(p)
    for (let i = 0; i < columns; i++) {
      const j = r * columns + i, at = from + i
      const u = grid.stream.getX(at), v = grid.stream.getY(at)
      along[j] = -p.tx * u - p.tz * v
      across[j] = p.tx * v - p.tz * u
      const x = grid.position.getX(at), z = grid.position.getZ(at)
      dry[j] = grid.stream.getW(at) - creekGravel(x, z, { s: p.s, bank: -grid.channel.getW(at) })
      if (dry[j] <= .006) continue
      // Share the wake chart's eight clearances under rising timber.
      for (const log of wood) {
        if (abs(x - log.ax) > abs(log.bx - log.ax) + log.r) continue
        for (let b = 0; b < 8; b++) {
          const y = p.level - stageDrop(p.level, .16) * b / 7 + grid.stream.getZ(at) * (1 - .6 * b / 7) ** 2
          if (touchesWood(x, y, z)) blocked[j] |= 1 << b
        }
        break
      }
    }
    // Look for the fastest incident section within the last few
    // channel depths. Restrict the solve to actual deepening transitions.
    if (r < 12) continue
    let up = p
    for (let k = 2; k <= 8; k++) {
      const q = stationAt(p.s + k * spacing)
      if (q.width * meanDepth(q) < up.width * meanDepth(up)) up = q
    }
    if (up !== p && meanDepth(up) < meanDepth(p)) {
      p.up = up
      // A low-stage contraction can make a previously slow tongue critical.
      if (section(up, 1).fr > 1 || section(up, .16).fr > 1) jumps.push(r)
    }
  }
  const pair = {}
  for (const rock of obstacles) {
    const axis = stationAt(rock.s)
    const speed = upperDischarge / (2 * axis.width * meanDepth(axis))
    const wake = { cells: [], speed, axis, omega: .19 * Math.PI * speed / rock.r }
    const first = max(0, floor((rock.s - start - 3.5 * rock.r) / spacing))
    for (let r = first; r < rows.length; r++) {
      const p = rows[r], d = (rock.s - p.s) / rock.r
      if (d < -1.1) break
      for (let i = 1; i < columns - 1; i++) {
        const j = r * columns + i
        const c = ((i - mid) * p.ds - rock.side) / rock.r
        if (abs(c) > 1.3) continue
        if (d * d + c * c < 1) blocked[j] = 255
        if (d < .8 || dry[j] < .008) continue
        wakePair(d, c, pair)
        if (pair.along || pair.across) wake.cells.push({ j, p, ...pair })
      }
    }
    if (!wake.cells.length) continue
    wakes.push(wake)
    const r = round((rock.s - start - 1.42 * rock.r) / spacing)
    if (!rows[r]) continue
    for (const side of [-1, 1]) {
      const x = mid + (rock.side + side * .61 * rock.r) / rows[r].ds
      if (x > 1 && x < columns - 2) sources.push({ x, r, wake })
    }
  }
  for (const r of jumps) sources.push({ r })

  function wet(j, drop) {
    return !(blocked[j] & layer) && dry[j] > drop + .008
  }

  function drive(t, supply) {
    field.fill(0)
    layer = 1 << round(7 * stageFraction(supply))
    for (const p of rows) {
      p.drop = stageDrop(p.level, supply)
      p.speed = stageSpeed(p.hydraulic, p.drop, supply)
    }
    for (const b of wakes) {
      const p = b.axis
      const u = b.speed * stageSpeed(p.depth, stageDrop(p.level, supply), supply)
      // Alternating separation weakens one cell while its neighbour
      // draws water off the shoulder. A slow glide sheds no whitewater.
      const phase = b.omega * t + p.s
      const swing = .62 * sin(phase + .51 * sin(.63 * phase + p.bend * 9))
      b.drive = smooth(.25, 1.14, u) * smooth(.17, .82, supply)
      for (const q of b.cells) {
        const { j, p } = q
        if (!wet(j, p.drop)) continue
        const gain = .98 * u * smooth(0, .055, dry[j] - p.drop)
        const a = gain * (q.along + swing * q.bias)
        const c = gain * (q.across + swing * q.swing)
        field[4*j] -= p.tx * a + p.tz * c
        field[4*j+1] += p.tx * c - p.tz * a
      }
    }
    for (const r of jumps) {
      const p = rows[r]
      p.strength = jumpStrength(p.up, p, supply)
    }
    for (const r of jumps) {
      const p = rows[r]
      // The turbulent toe wanders by a fraction of a cell. Shift the
      // measured roller along its own gradient, keeping quiet glides dry.
      const phase = t * 8.7 + p.s * 2.4
      const shift = .56 * sin(phase + .87 * sin(.67 * phase))
      const neighbour = rows[r + Math.sign(shift)]?.strength ?? 0
      const force = p.jump = p.strength + abs(shift) * (neighbour - p.strength)
      if (!force) continue
      for (let i = 1; i < columns - 1; i++) {
        const j = r * columns + i
        if (!wet(j, p.drop)) continue
        const q = force * smooth(.12, .82, dry[j] / p.depth)
        // The underlying tongue continues downstream while its aerated
        // surface folds back towards the toe of the jump.
        const back = q * (max(0, along[j] * p.speed) + .39)
        field[4*j] += p.tx * back
        field[4*j+1] += p.tz * back
        field[4*j+2] = q
      }
    }
  }

  const live = [], free = []
  function emit(tick) {
    for (let s = 0; s < sources.length; s++) {
      const { r, x, wake } = sources[s]
      const drive = wake ? wake.drive : rows[r].jump
      let bits = imul(tick, 0x9e3779b1) ^ imul(s + 1, 0x85ebca6b)
      bits = imul(bits ^ (bits >>> 16), 0x7feb352d)
      if (!drive || (bits >>> 16) / 65536 >= drive * (wake ? .43 : .91)) continue
      const a = (bits & 65535) / 65536 - .5
      const col = wake ? x + a * 1.6 : mid + a * 1.35 * mid
      if (!wet(r * columns + round(col), rows[r].drop)) continue
      const p = free.pop() ?? {}
      p.x = col
      p.row = r
      p.born = tick
      p.mass = drive * (wake ? .54 : .78)
      p.depth = p.down = 0
      p.slip = .12 + .09 * ((bits & 255) / 255)
      live.push(p)
    }
  }

  function move(p, tick, paint) {
    const age = tick - p.born
    if (age >= life) return false
    // Subdivide fast shoulder jets and reject shortcuts across a corner.
    // Integrate in metres, converting back to the width of the next row.
    let left = age ? step : 0
    while (left > 0) {
      const r = round(p.row), row = rows[r], i = round(p.x), j = r * columns + i
      if (!wet(j, row.drop)) return false
      // When the returning surface meets the tongue, entrain some
      // of the film. Below the crest the fast water still runs downhill.
      // Air resurfaces when its buoyant slip outlasts the diving motion.
      const roller = field[4*j+2]
      if (roller > .24 && !p.down && roller > field[4*(j+columns)+2]) {
        const compression = (roller - field[4*(j+columns)+2]) * max(0, along[j] * row.speed)
        if (compression > p.slip) p.down = min(.8, .25 + .9 * compression)
      }
      const skin = 1 - smooth(.001, .012, p.depth)
      let a = 0, b = 0, sum = 0
      const di = Math.sign(p.x - i), dr = Math.sign(p.row - r)
      const fx = abs(p.x - i), fy = abs(p.row - r)
      for (let k = 0; k < 4; k++) {
        const x = k & 1 ? di : 0, y = k & 2 ? dr : 0
        const l = j + x + y * columns, other = rows[r + y]
        if (!wet(l, other.drop) || (x && y && (!wet(j+x, row.drop) || !wet(l-x, other.drop)))) continue
        const weight = (k & 1 ? fx : 1 - fx) * (k & 2 ? fy : 1 - fy)
        const u = field[4*l] * skin, v = field[4*l+1] * skin
        a += weight * (along[l] * other.speed - other.tx * u - other.tz * v)
        b += weight * (across[l] * other.speed + other.tx * v - other.tz * u)
        sum += weight
      }
      const dt = min(left, .43 * sum / max(.01, abs(a) / spacing, abs(b) / row.ds))
      const next = p.row - dt * a / (sum * spacing)
      if (next < 1 || next >= rows.length - 1) return false
      const nr = round(next)
      const col = mid + ((p.x - mid) * pitch(p.row) + dt * b / sum) / pitch(next)
      const ni = round(col)
      if (ni <= 0 || ni >= columns - 1 || !wet(nr * columns + ni, rows[nr].drop)) return false
      if (nr !== r && ni !== i && (!wet(r*columns+ni, row.drop) || !wet(nr*columns+i, rows[nr].drop))) return false
      p.x = col
      p.row = next
      if (p.down) {
        p.depth = max(0, min(.65 * (dry[j] - row.drop), p.depth + dt * (p.down - p.slip)))
        p.down *= Math.exp(-dt / .115)
        if (!p.depth) p.down = 0
      }
      left -= dt
    }
    if (paint) {
      const r = floor(p.row), i = floor(p.x), fx = p.x - i, fy = p.row - r
      const load = p.mass * (1 - age / life) ** 2 * (1 - smooth(0, .019, p.depth))
      const center = round(p.row) * columns + round(p.x)
      for (let k = 0; k < 4; k++) {
        const y = r + (k >> 1), j = y * columns + i + (k & 1)
        if (!wet(j, rows[y].drop)) continue
        if (abs(j - center) > 1 && (!wet(y * columns + round(p.x), rows[y].drop) ||
            !wet(round(p.row) * columns + i + (k & 1), rows[round(p.row)].drop))) continue
        const at = 4 * j + 3
        const added = load * (k & 1 ? fx : 1 - fx) * (k & 2 ? fy : 1 - fy)
        field[at] += (1 - field[at]) * added
      }
    }
    return true
  }

  function pitch(y) {
    const r = floor(y)
    return rows[r].ds + (rows[r+1].ds - rows[r].ds) * (y - r)
  }

  function reset() {
    while (live.length) free.push(live.pop())
    last = undefined
  }

  function advance(t) {
    const tick = floor(t * rate + 1e-6)
    if (last === tick) return
    if (last === undefined || last > tick || tick - last >= life) {
      reset()
      last = tick - life
    }
    while (last < tick) {
      last++
      drive(last / rate, flowFraction(last / rate))
      emit(last)
      let count = 0
      for (const p of live) {
        if (move(p, last, last === tick)) live[count++] = p
        else free.push(p)
      }
      live.length = count
    }
    for (const grid of grids) grid.attributes.turn.needsUpdate = true
  }
  return { advance, reset, live, field, rows }
}
