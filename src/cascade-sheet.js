import { insideBody } from './cascade-contact.js'
import { falls } from './jungle-creek.js'
import { rate } from './cascade.js'
import { cascadeFlight } from './cascade-flight.js'
import { sampleCascade } from './cascade-packet.js'
import { flowFraction } from './rain-cycle.js'

// In this chute both the horizontal run and the vertical drop advance the
// water. Their sum gives a well-conditioned chart even around a turning lip.
// Sample it in metres, independent of the camera, render scale and frame rate.
const width = 99, height = 164, middle = (width - 1) / 2
export const sheetVertices = width * height
// At most two alignment slots at the start of each row. Within a
// row every group of three dry corners can disappear without padding.
export const curtainCapacity = sheetVertices + 2 * height
export const spillVertices = 8190
const plane = sheetVertices + width + 1
const filmThreshold = .0016
const ds = .029, dz = falls.width / 50, top = falls.y + falls.drop
const { min, max, abs, ceil, floor } = Math
const threshold = .013 // metres of water per unit projected area

export function cascadeSheet(position, axis, path, flux, quad, seat, jet) {
  // One empty border around the cell centres. Reuse all fields across frames.
  const field = () => new Float32Array(2 * plane)
  const depth = field(), run = field(), slope = field(), stretch = field()
  const load = field(), rough = field(), air = field()
  const strongest = new Float32Array(plane)
  const wet = new Uint16Array(sheetVertices)
  // Map chart corners to the packed draw. Dry sites point at the next
  // free slot so the same map also bounds a contact's half-open span.
  const curtain = new Uint16Array(sheetVertices + 1)
  const support = new Uint8Array(position?.count)
  const lateral = Float64Array.from({ length: width }, (_, k) => (k - middle - .5) * dz)
  const spillCells = new Uint16Array(sheetVertices), ids = new Uint16Array(sheetVertices)
  const flight = cascadeFlight()
  let count, touched

  // Clear every channel at a masked site. Neighbouring corners can
  // then accumulate all four samples without a branch per component.
  function clear(i) {
    depth[i] = run[i] = slope[i] = stretch[i] = 0
    load[i] = rough[i] = air[i] = 0
    if (i < plane) strongest[i] = 0
  }

  function deposit(point, age, amount, noise, volume, froth) {
    const { x, y, z, vx, vy, vz, progress } = point
    const distance = falls.x - x, s = distance + (top - y), across = z - falls.z
    const secondary = point.span !== undefined
    if (!secondary || point.feed > 0) jet?.(point, age, amount, noise, volume, froth)
    // A tumbling parcel has its own rounded cross section even
    // while sliding down a steep face. Measure its share of the
    // sheet continuously as it accelerates past the lip.
    const roll = secondary ? 0 : min(1, max(0, (-vy - .14) * 2.3)) * min(1, 4 * froth)
    const forward = max(.45, vx - vy)
    const grade = min(1, max(0, vx / forward))
    const drift = min(.5, max(-.5, vz / forward))
    // Stretch the support along the local velocity. A slow wet shelf spreads
    // across grooves. An accelerating curtain draws in at its thinner margins.
    const length = secondary ? min(.082, .029 + .91 * forward / rate) : min(.144, .042 + 1.14 * forward / rate)
    // A turbulent tongue spreads slightly as it leaves a rock. Normalize
    // the wider support by area, keeping the same parcel volume and dry gaps.
    // A full tongue still spans adjacent launch sites as it stretches.
    // Let thin edges contract as before so they can shed separate drops.
    const filled = min(1, max(0, (amount - .4) * 2.5))
    const spread = .009 * min(1, amount) * min(1, 4 * froth) + .012 * filled
    // Let each new lip issue a broad sheet. Contraction builds as
    // gravity stretches it, then concentrates flow into the heavier jets.
    const u = point.run ? 0 : min(1, progress * 1.14)
    const strain = u * u * (3 - 2 * u) * (1 - .32 * grade)
    const span = secondary ? point.span : .087 + .019 * amount - strain * (.056 + .017 * noise - spread)
    const mass = 3 * volume / (Math.PI * length * span)
    const start = max(1, ceil((s - length) / ds + .5))
    const end = min(height - 1, floor((s + length) / ds + .5))
    for (let j = start; j <= end; j++) {
      const along = (j - .5) * ds - s
      const center = across + drift * along
      const predicted = distance + grade * along
      const kernel = 1 - (along / length) ** 2
      if (kernel <= 0) continue
      // The jet's footprint is elliptical. Walk only the chord at this
      // row, padded for rounding; the original weight still owns its edge.
      const reach = span * Math.sqrt(kernel) + 1e-10
      const left = max(1, ceil((center - reach) / dz + middle + .5))
      const right = min(width - 1, floor((center + reach) / dz + middle + .5))
      for (let k = left; k <= right; k++) {
        const r = kernel - ((lateral[k] - center) / span) ** 2
        if (r <= 0) continue
        const w = r * r * mass
        // Add coplanar runoff before fitting the curtain's normal. Keep
        // falling water at another depth on its own surface in the recess.
        let i = j * width + k
        if (secondary && (depth[i] < threshold || abs(predicted * depth[i] - run[i]) > .038 * depth[i])) {
          i += plane
          if (!depth[i]) spillCells[touched++] = i
        }
        // A stream clearing an overhang can pass in front of another. Do
        // not average the two onto an imaginary surface between the rocks.
        if (depth[i] && abs(predicted * depth[i] - run[i]) > (secondary ? .044 : .09) * depth[i]) {
          if (w <= depth[i]) continue
          clear(i)
        }
        depth[i] += w
        if (roll) strongest[i] = max(strongest[i], roll * w)
        run[i] += w * predicted
        slope[i] += w * grade
        stretch[i] += w * progress
        load[i] += w * amount
        rough[i] += w * noise
        air[i] += w * froth
      }
    }
  }

  function inlet(fraction) {
    const backing = threshold * 1.01 * fraction
    for (let i = width; i < 3 * width; i++) {
      if (!depth[i] && i >= 2 * width) continue
      const s = (floor(i / width) - .5) * ds
      const z = (i % width - middle - .5) * dz
      // Only a full creek supports the whole lip between emissions.
      // As it falls, complete the half-cell at flowing notches only.
      if (s < .06 && abs(z) > falls.width / 2) clear(i)
      else if (s < ds && depth[i] < threshold) {
        const w = min(backing, threshold * 1.01 - depth[i])
        depth[i] += w
        run[i] += w * s
        slope[i] += w
        load[i] += w * .35
      }
    }
  }

  // Bound both passes in the same surface chart. One cell of padding
  // covers the shifted perimeter vertices and the upstream join. A hand
  // crossing the curtain only visits the rows and columns it can touch.
  function contact(b, vertices) {
    const s = falls.x - b.x + top - b.y, z = b.z - falls.z
    const reach = b.rx + b.ry
    const first = max(vertices ? 0 : 1, floor((s - reach) / ds) - 1)
    const last = min(height - 1, ceil((s + reach) / ds) + 1)
    const left = max(0, middle + floor((z - b.rz) / dz) - 1)
    const right = min(width - 1, middle + ceil((z + b.rz) / dz) + 1)
    for (let j = first; j <= last; j++) {
      if (vertices) {
        seat(b, curtain[j * width + left], curtain[j * width + right + 1])
        continue
      }
      for (let k = left; k <= right; k++) {
        const i = j * width + k
        for (let cell = i; cell <= i + plane; cell += plane) {
          if (!depth[cell]) continue
          const x = run[cell] / depth[cell]
          if (insideBody(b, falls.x - x, top - (j - .5) * ds + x, falls.z + (k - middle - .5) * dz))
            clear(cell)
        }
      }
    }
  }

  // An occupied cell owns one quad. Its four corner vertices are shared
  // with wet neighbours. Slide the contour towards the density crossing so
  // a narrowing tongue can move by less than a grid interval per frame.
  function offset(a, b, cutoff) {
    if (a >= cutoff && b >= cutoff) return 0
    return max(-.42, min(.42, (cutoff - .5 * (a + b)) / (b - a)))
  }

  function corners(field, i) {
    return field[i] + field[i + 1] + field[i + width] + field[i + width + 1]
  }

  function corner(i, id, secondary) {
    const a = depth[i], b = depth[i + 1], c = depth[i + width], d = depth[i + width + 1]
    const cutoff = secondary ? filmThreshold : threshold
    const site = secondary ? i - plane : i
    const col = site % width, row = floor(site / width)
    const left = max(a, c), right = max(b, d)
    const edge = left < cutoff ? -1 : right < cutoff ? 1 : 0
    let side = row > 2 ? offset(left, right, cutoff) : 0
    let shift = offset(max(a, b), max(c, d), cutoff)
    // The intersection of two independent maxima makes a square tip.
    // For a single wet corner, follow the chord between its two density
    // crossings. Keep a little of the original tip on a very narrow neck.
    // Never move the creek seam or connect diagonally separated streams.
    if (row > 2 && edge && (max(a, b) < cutoff || max(c, d) < cutoff)) {
      side = .6 * side - .2 * edge
      shift = .6 * shift + (max(a, b) < cutoff ? .2 : -.2)
    }
    const z = (col - middle + side) * dz
    const s = (row + shift) * ds
    const sum = a + b + c + d
    const grade = corners(slope, i) / sum
    // Extrapolate the tangent to the moving contour. A single normal
    // spans a confluence even when several grooves supplied the water.
    const rise = secondary ? .009 * sum / (.034 + sum) : .033 * sum / (.19 + sum)
    const x = corners(run, i) / sum + grade * ds * (shift + .5 * (a + b - c - d) / sum) + rise * min(1, s / .23)
    if (row) position.setXYZ(id, falls.x - x, top - s + x, falls.z + z)
    else position.setXYZ(id, falls.x + .026, top, falls.z + z)
    const scale = 1 / Math.sqrt(grade ** 2 + (1 - grade) ** 2)
    axis.setXYZ(id, (grade - 1) * scale, grade * scale, 0)
    const tag = secondary ? -1 - .5 * ((col % 3 + 3 - row % 3) % 3) : row ? min(1, corners(stretch, i) / sum) : 0
    // Keep metres along the chute through a merge. Averaging launch
    // times here folds the texture back on itself at a slow shelf.
    path.setXYZW(id, edge, tag, z, row ? s : -.026)
    // The mean discharge of the contributing parcels can still be high
    // where only a sliver of their footprints remains. Use the projected
    // water depth as optical support, including at downstream tears.
    // The inlet is backed by the upstream creek even between emissions.
    const u = min(1, max(0, (sum - 2 * threshold) / (6 * threshold)))
    const fill = secondary ? min(1, sum / .023) : row <= 2 ? 1 : .12 + .88 * u * u * (3 - 2 * u)
    // A single flying packet can fill several cells at the edge.
    // Let the rounded jet carry its core. Keep the full sheet when
    // comparable streams overlap, on flat rock and at the source.
    const single = secondary || row <= 2 ? 0 : max(0, 2 * corners(strongest, i) / sum - 1)
    const sheet = fill * (1 - .82 * single)
    flux.setXYZ(id, sheet * corners(load, i) / sum, corners(rough, i) / sum, corners(air, i) / sum)
  }

  function surface(v) {
    count = 0
    for (let row = 0, i = 0; row < height; row++) {
      // Preserve (column - row) mod 3 in the index itself. Welded
      // runoff then keeps all three wireframe labels at every seam.
      let skip = (3 - (v + row) % 3) % 3
      for (let col = 0; col < width; col++, i++) {
        if (max(depth[i], depth[i + 1], depth[i + width], depth[i + width + 1]) < threshold) {
          curtain[i] = v
          skip++
          continue
        }
        if (depth[i] >= threshold) wet[count++] = i
        v += skip % 3
        skip = 0
        curtain[i] = v
        corner(i, v++, false)
      }
    }
    curtain[sheetVertices] = v
    return v
  }

  function patch(a, b, c, d, limit) {
    if (!quad(a, c, b, d)) return false
    support[a]++
    support[b]++
    support[c]++
    support[d]++
    // Average the transverse tilt of connected facets only. The velocity
    // fit supplies a smooth longitudinal tangent even at the contour.
    const dx = position.getX(b) + position.getX(d) - position.getX(a) - position.getX(c)
    // One vertex can collect four quarters of the slope. Roll off
    // steep folds gradually so a depth jump cannot turn the reflection
    // sideways in a single cell. Leave the actual contour untouched.
    const tilt = max(-limit, min(limit, dx / (8 * dz + 8 * abs(dx))))
    axis.array[3 * a + 2] += tilt
    axis.array[3 * b + 2] += tilt
    axis.array[3 * c + 2] += tilt
    axis.array[3 * d + 2] += tilt
    return true
  }

  let sheetStart, sheetEnd
  function connect(first, obstacles) {
    const end = surface(first)
    sheetStart = first
    sheetEnd = end
    support.fill(0, first, end)
    for (const b of obstacles) contact(b, true)
    for (let j = 0; j < count; j++) {
      const i = wet[j]
      // An open hole cannot attenuate the runoff behind it.
      if (!patch(curtain[i - width - 1], curtain[i - width], curtain[i - 1], curtain[i], .1)) depth[i] = 0
    }
    return end
  }

  function spill(first, obstacles) {
    let v = first
    ids.fill(65535)
    function visit(i) {
      if (ids[i] !== 65535) return
      corner(i + plane, v, true)
      // Weld a confluence to the actual curtain index, including its
      // moving contour and normal. A jet behind an overhang stays free.
      if (i && max(depth[i], depth[i + 1], depth[i + width], depth[i + width + 1]) >= threshold) {
        const id = curtain[i]
        const dx = position.getX(id) - position.getX(v)
        const dy = position.getY(id) - position.getY(v)
        const dz = position.getZ(id) - position.getZ(v)
        const alignment = axis.getX(id) * axis.getX(v) + axis.getY(id) * axis.getY(v)
        if (dx * dx + dy * dy + dz * dz < .031 ** 2 && alignment > .75 && abs(axis.getZ(id)) < .75) {
          ids[i] = id
          return
        }
      }
      ids[i] = v++
    }
    let cells = 0
    for (let j = 0; j < touched && cells < spillVertices && v + 4 <= first + spillVertices; j++) {
      const cell = spillCells[j]
      if (depth[cell] < filmThreshold) continue
      const i = cell - plane
      visit(i - width - 1)
      visit(i - width)
      visit(i - 1)
      visit(i)
      spillCells[cells++] = i
    }
    for (const body of obstacles) seat(body, first, v)
    support.fill(0, first, v)
    for (let j = 0; j < cells; j++) {
      const i = spillCells[j]
      const a = ids[i - width - 1], b = ids[i - width], c = ids[i - 1], d = ids[i]
      // Reject the sliver between jets at different depths before it
      // pulls a reflection almost perpendicular to either sheet.
      if (abs(position.getX(a) - position.getX(b)) > .032 ||
          abs(position.getX(c) - position.getX(d)) > .032 || !patch(a, b, c, d, .14)) continue
      if (a < first) path.setX(a, 0)
      if (b < first) path.setX(b, 0)
      if (c < first) path.setX(c, 0)
      if (d < first) path.setX(d, 0)
    }
    // Count *accepted* neighbours across both surfaces. A cut at a
    // depth jump exposes an edge even if all four cells contain water.
    // Pack it above roughness [0,1] and decode before interpolation.
    fringe(sheetStart, sheetEnd)
    fringe(first, v)
    return v
  }

  function fringe(start, end) {
    for (let i = start; i < end; i++) {
      if (support[i] && support[i] < 4 && path.getW(i) > .08) flux.array[3 * i + 1] += 2
    }
  }

  // Attenuate a second air interface only where the curtain occupies
  // the same space. A thread in front of a recess can still glint.
  function overlap(i, distance) {
    const d = depth[i]
    if (d <= threshold) return 0
    const gap = abs(run[i] / d - distance)
    return min(1, (d - threshold) / .024) * max(0, 1 - gap / min(.085, .024 + 1.35 * d))
  }

  function exposure(x, y, z) {
    const distance = falls.x - x
    const u = (z - falls.z) / dz + middle + .5, v = (distance + top - y) / ds + .5
    const col = floor(u), row = floor(v)
    if (col < 0 || col >= width - 1 || row < 0 || row >= height - 1) return 1
    const i = row * width + col, a = u - col, b = v - row
    const upper = (1 - a) * overlap(i, distance) + a * overlap(i + 1, distance)
    const lower = (1 - a) * overlap(i + width, distance) + a * overlap(i + width + 1, distance)
    return 1 - ((1 - b) * upper + b * lower)
  }

  function reconstruct(t, flow, detached, lag = 0, shed) {
    touched = 0
    depth.fill(0)
    run.fill(0)
    slope.fill(0)
    stretch.fill(0)
    load.fill(0)
    rough.fill(0)
    air.fill(0)
    strongest.fill(0)
    sampleCascade(t, flow, deposit, detached)
    inlet(flow.inlet ?? flowFraction(flow.tick / rate))
    flight(flow, lag, deposit, shed)
    for (const b of flow.obstacles) contact(b, false)
  }
  return { reconstruct, exposure, connect, spill }
}
