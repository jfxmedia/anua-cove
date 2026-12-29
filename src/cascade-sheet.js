import { insideBody } from './cascade-contact.js'
import { falls } from './jungle-creek.js'
import { rate, rows, trajectory } from './cascade.js'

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
  const point = {}

  function deposit(p, age) {
    const { x, y, z, vx, vy, vz, progress, stage } = point
    const distance = falls.x - x, s = distance + (top - y), lateral = z - falls.z
    const strain = point.run ? 0 : min(1, progress * 1.25)
    const forward = max(.45, vx - vy)
    const grade = min(1, max(0, vx / forward))
    const drift = min(.5, max(-.5, vz / forward))
    // Stretch the support along the local velocity. A slow wet shelf spreads
    // across grooves. An accelerating curtain draws in at its thinner margins.
    const length = min(.144, .042 + 1.14 * forward / rate)
    const span = .079 + .018 * p.load - strain * (.042 + .014 * p.rough)
    const mass = 3 * p.volume / (Math.PI * length * span)
    const entrained = p.live?.air ?? p.arcs[stage].air
    const start = max(1, ceil((s - length) / ds + .5))
    const end = min(height - 1, floor((s + length) / ds + .5))
    for (let j = start; j <= end; j++) {
      const along = (j - .5) * ds - s
      const center = lateral + drift * along
      const predicted = distance + grade * along
      const kernel = 1 - (along / length) ** 2
      const left = max(1, ceil((center - span) / dz + middle + .5))
      const right = min(width - 1, floor((center + span) / dz + middle + .5))
      for (let k = left; k <= right; k++) {
        const r = kernel - (((k - middle - .5) * dz - center) / span) ** 2
        if (r <= 0) continue
        const i = j * width + k, w = r * r * mass
        // A stream clearing an overhang can pass in front of another. Do
        // not average the two onto an imaginary surface between the rocks.
        if (depth[i] && abs(predicted * depth[i] - run[i]) > .09 * depth[i]) {
          if (w <= depth[i]) continue
          depth[i] = run[i] = slope[i] = stretch[i] = 0
          birth[i] = load[i] = rough[i] = air[i] = 0
        }
        depth[i] += w
        run[i] += w * predicted
        slope[i] += w * grade
        stretch[i] += w * progress
        birth[i] += w * age
        load[i] += w * p.load
        rough[i] += w * p.rough
        air[i] += w * entrained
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
      if (s < .06 && abs(z) > falls.width / 2) depth[i] = 0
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
          depth[i] = 0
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

  function surface(t) {
    for (let i = 0; i < sheetVertices; i++) {
      const a = depth[i], b = depth[i + 1], c = depth[i + width], d = depth[i + width + 1]
      if (max(a, b, c, d) < threshold) {
        path.array[4 * i + 1] = 0
        continue
      }
      const col = i % width, row = floor(i / width)
      const left = max(a, c), right = max(b, d)
      const edge = left < threshold ? -1 : right < threshold ? 1 : 0
      const z = (col - middle + (row > 2 ? offset(left, right) : 0)) * dz
      const shift = offset(max(a, b), max(c, d))
      const s = (row + shift) * ds
      const sum = a + b + c + d
      let x = 0, grade = 0, progress = 0, age = 0, pressure = 0, noise = 0, bubbles = 0
      for (let k = i; k <= i + width; k += width) {
        for (let m = k; m <= k + 1; m++) {
          if (!depth[m]) continue
          x += run[m]
          grade += slope[m]
          progress += stretch[m]
          age += birth[m]
          pressure += load[m]
          noise += rough[m]
          bubbles += air[m]
        }
      }
      grade /= sum
      // Extrapolate the fitted tangent to this corner and give the front
      // a rounded relief from the local volume. Seat the source in the creek.
      const rise = .033 * sum / (.19 + sum)
      x = x / sum + grade * ds * (shift + .5 * (a + b - c - d) / sum) + rise * min(1, s / .23)
      if (row) position.setXYZ(i, falls.x - x, top - s + x, falls.z + z)
      else position.setXYZ(i, falls.x + .026, top, falls.z + z)
      axis.setXYZ(i, grade - 1, grade, 0)
      path.setXYZW(i, edge, row ? min(1, progress / sum) : 0, z, row ? t - age / sum : t)
      flux.setXYZ(i, pressure / sum, noise / sum, bubbles / sum)
    }
  }

  function connect() {
    for (let i = width; i < sheetVertices; i++) {
      if (depth[i] < threshold) continue
      const a = i - width - 1, b = a + 1, c = i - 1
      const xa = position.getX(a), xb = position.getX(b)
      const xc = position.getX(c), xd = position.getX(i)
      if (!quad(a, c, b, i)) continue
      // Average the transverse tilt of connected facets only. The velocity
      // fit supplies a smooth longitudinal tangent even at the contour.
      const tilt = max(-.8, min(.8, (xb + xd - xa - xc) / (8 * dz)))
      axis.array[3 * a + 2] += tilt
      axis.array[3 * b + 2] += tilt
      axis.array[3 * c + 2] += tilt
      axis.array[3 * i + 2] += tilt
    }
  }

  return function reconstruct(t, flow, detached) {
    depth.fill(0)
    run.fill(0)
    slope.fill(0)
    stretch.fill(0)
    birth.fill(0)
    load.fill(0)
    rough.fill(0)
    air.fill(0)
    for (let j = 0; j < rows; j++) {
      const tick = flow.tick - j, age = max(0, t - tick / rate)
      for (const p of flow.row(tick)) {
        if (age > p.end + .01) continue
        trajectory(point, p, age)
        const strain = point.run ? 0 : min(1, point.progress * 1.35)
        if (strain && p.load < .047 + .24 * strain * strain) detached?.(p, point, t - age)
        else deposit(p, age)
      }
    }
    inlet()
    for (const b of flow.obstacles) contact(b, false)
    surface(t)
    for (const b of flow.obstacles) contact(b, true)
    connect()
  }
}
