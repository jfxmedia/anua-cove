import { insideBody } from './cascade-contact.js'
import { falls } from './jungle-creek.js'
import { rate } from './cascade.js'
import { sampleCascade } from './cascade-packet.js'

// In this chute both the horizontal run and the vertical drop advance the
// water. Their sum gives a well-conditioned chart even around a turning lip.
// Sample it in metres, independent of the camera, render scale and frame rate.
export const sheetColumns = 99
const width = sheetColumns, height = 164, middle = (width - 1) / 2
export const sheetVertices = width * height
const ds = .029, dz = falls.width / 50, top = falls.y + falls.drop
const { min, max, abs, ceil, floor } = Math
const threshold = .013 // metres of water per unit projected area

export function cascadeSheet(position, axis, path, flux, quad, seat) {
  // One empty border around the cell centres. Reuse all fields across frames.
  const field = () => new Float32Array(sheetVertices + width + 1)
  const depth = field(), run = field(), slope = field(), stretch = field()
  const birth = field(), load = field(), rough = field(), air = field()
  const wet = new Uint16Array(sheetVertices)
  const lateral = Float64Array.from({ length: width }, (_, k) => (k - middle - .5) * dz)
  let count

  // Clear every channel at a masked site. Neighbouring corners can
  // then accumulate all four samples without a branch per component.
  function clear(i) {
    depth[i] = run[i] = slope[i] = stretch[i] = 0
    birth[i] = load[i] = rough[i] = air[i] = 0
  }

  function deposit(point, age, amount, noise, volume, froth) {
    const { x, y, z, vx, vy, vz, progress } = point
    const distance = falls.x - x, s = distance + (top - y), across = z - falls.z
    const strain = point.run ? 0 : min(1, progress * 1.25)
    const forward = max(.45, vx - vy)
    const grade = min(1, max(0, vx / forward))
    const drift = min(.5, max(-.5, vz / forward))
    // Stretch the support along the local velocity. A slow wet shelf spreads
    // across grooves. An accelerating curtain draws in at its thinner margins.
    const length = min(.144, .042 + 1.14 * forward / rate)
    // A turbulent tongue spreads slightly as it leaves a rock. Normalize
    // the wider support by area, keeping the same parcel volume and dry gaps.
    const spread = .009 * min(1, amount) * min(1, 4 * froth)
    const span = .079 + .018 * amount - strain * (.042 + .014 * noise - spread)
    const mass = 3 * volume / (Math.PI * length * span)
    const start = max(1, ceil((s - length) / ds + .5))
    const end = min(height - 1, floor((s + length) / ds + .5))
    for (let j = start; j <= end; j++) {
      const along = (j - .5) * ds - s
      const center = across + drift * along
      const predicted = distance + grade * along
      const kernel = 1 - (along / length) ** 2
      const left = max(1, ceil((center - span) / dz + middle + .5))
      const right = min(width - 1, floor((center + span) / dz + middle + .5))
      for (let k = left, i = j * width + left; k <= right; k++, i++) {
        const r = kernel - ((lateral[k] - center) / span) ** 2
        if (r <= 0) continue
        const w = r * r * mass
        // A stream clearing an overhang can pass in front of another. Do
        // not average the two onto an imaginary surface between the rocks.
        if (depth[i] && abs(predicted * depth[i] - run[i]) > .09 * depth[i]) {
          if (w <= depth[i]) continue
          clear(i)
        }
        depth[i] += w
        run[i] += w * predicted
        slope[i] += w * grade
        stretch[i] += w * progress
        birth[i] += w * age
        load[i] += w * amount
        rough[i] += w * noise
        air[i] += w * froth
      }
    }
  }

  function inlet() {
    for (let i = width; i < 3 * width; i++) {
      if (!depth[i] && i >= 2 * width) continue
      const s = (floor(i / width) - .5) * ds
      const z = (i % width - middle - .5) * dz
      // The creek still supports the whole lip between emission ticks.
      // Complete the first half-cell with horizontal water from the inlet.
      if (s < .06 && abs(z) > falls.width / 2) clear(i)
      else if (s < ds && depth[i] < threshold) {
        const w = threshold * 1.01 - depth[i]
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
        seat(b, j * width + left, j * width + right + 1)
        continue
      }
      for (let k = left; k <= right; k++) {
        const i = j * width + k
        if (depth[i] < threshold) continue
        const x = run[i] / depth[i]
        if (insideBody(b, falls.x - x, top - (j - .5) * ds + x, falls.z + (k - middle - .5) * dz))
          clear(i)
      }
    }
  }

  // An occupied cell owns one quad. Its four corner vertices are shared
  // with wet neighbours. Slide the contour towards the density crossing so
  // a narrowing tongue can move by less than a grid interval per frame.
  function offset(a, b) {
    if (a >= threshold && b >= threshold) return 0
    return max(-.42, min(.42, (threshold - .5 * (a + b)) / (b - a)))
  }

  function corners(field, i) {
    return field[i] + field[i + 1] + field[i + width] + field[i + width + 1]
  }

  function surface(t) {
    count = 0
    for (let i = 0; i < sheetVertices; i++) {
      const a = depth[i], b = depth[i + 1], c = depth[i + width], d = depth[i + width + 1]
      if (max(a, b, c, d) < threshold) {
        path.array[4 * i + 1] = 0
        continue
      }
      if (a >= threshold) wet[count++] = i
      const col = i % width, row = floor(i / width)
      const left = max(a, c), right = max(b, d)
      const edge = left < threshold ? -1 : right < threshold ? 1 : 0
      const z = (col - middle + (row > 2 ? offset(left, right) : 0)) * dz
      const shift = offset(max(a, b), max(c, d))
      const s = (row + shift) * ds
      const sum = a + b + c + d
      const grade = corners(slope, i) / sum
      // Extrapolate the fitted tangent to this corner and give the front
      // a rounded relief from the local volume. Seat the source in the creek.
      const rise = .033 * sum / (.19 + sum)
      const x = corners(run, i) / sum + grade * ds * (shift + .5 * (a + b - c - d) / sum) + rise * min(1, s / .23)
      if (row) position.setXYZ(i, falls.x - x, top - s + x, falls.z + z)
      else position.setXYZ(i, falls.x + .026, top, falls.z + z)
      axis.setXYZ(i, grade - 1, grade, 0)
      path.setXYZW(i, edge, row ? min(1, corners(stretch, i) / sum) : 0, z, row ? t - corners(birth, i) / sum : t)
      flux.setXYZ(i, corners(load, i) / sum, corners(rough, i) / sum, corners(air, i) / sum)
    }
  }

  function connect() {
    for (let j = 0; j < count; j++) {
      const i = wet[j]
      const a = i - width - 1, b = a + 1, c = i - 1
      const xa = position.getX(a), xb = position.getX(b)
      const xc = position.getX(c), xd = position.getX(i)
      if (!quad(a, c, b, i)) {
        // An open hole cannot attenuate the runoff behind it.
        depth[i] = 0
        continue
      }
      // Average the transverse tilt of connected facets only. The velocity
      // fit supplies a smooth longitudinal tangent even at the contour.
      const tilt = max(-.8, min(.8, (xb + xd - xa - xc) / (8 * dz)))
      axis.array[3 * a + 2] += tilt
      axis.array[3 * b + 2] += tilt
      axis.array[3 * c + 2] += tilt
      axis.array[3 * i + 2] += tilt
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

  function reconstruct(t, flow, detached) {
    depth.fill(0)
    run.fill(0)
    slope.fill(0)
    stretch.fill(0)
    birth.fill(0)
    load.fill(0)
    rough.fill(0)
    air.fill(0)
    sampleCascade(t, flow, deposit, detached)
    inlet()
    for (const b of flow.obstacles) contact(b, false)
    surface(t)
    for (const b of flow.obstacles) contact(b, true)
  }
  return { reconstruct, exposure, connect }
}
