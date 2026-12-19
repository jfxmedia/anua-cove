import { Vector3 } from 'three'
import { crossing, land, rng } from './coast.js'
const { sin, cos, abs, PI, min } = Math

// Centre of the main -Z fork of the scanned tree, measured in local
// coordinates. Both tree meshes share the same fork. The fourth column
// tracks its taper. Follow the wood instead of orbiting a vertical pole.
const limb = [
  [0.05, 0.002, -0.011, 0.021],
  [0.08, 0.002, -0.019, 0.021],
  [0.12, 0.003, -0.031, 0.022],
  [0.16, 0.017, -0.053, 0.018],
  [0.2, 0.021, -0.075, 0.016],
  [0.26, 0.016, -0.094, 0.014],
  [0.31, 0.004, -0.108, 0.014],
  [0.37, -0.005, -0.121, 0.012],
  [0.45, -0.016, -0.141, 0.011],
  [0.51, -0.009, -0.17, 0.009],
  [0.57, 0.006, -0.198, 0.008],
  [0.65, 0.017, -0.226, 0.007],
  [0.72, 0.0, -0.244, 0.005],
]
export function onTree(host, t, phase = 0, wrap = 0) {
  const { x, y, z, h, a } = host
  let index = 1
  while (t > limb[index][0] && index < limb.length - 1) index++
  const lo = limb[index - 1],
    hi = limb[index]
  const d = (t - lo[0]) / (hi[0] - lo[0])
  const sample = (i) => lo[i] + (hi[i] - lo[i]) * d
  const r = wrap * sample(3)
  const u = (sample(1) + r * cos(phase)) * ((host.sx ?? h) / h),
    v = (sample(2) + r * sin(phase)) * ((host.sz ?? h) / h)
  return new Vector3(x + h * (cos(a) * u + sin(a) * v), y + h * t, z + h * (cos(a) * v - sin(a) * u))
}
const bronze = [0.71, 0.68, 0.46],
  moss = [0.46, 0.62, 0.29],
  ochre = [0.95, 0.81, 0.49]

// Pick opposite shoulders of bends, including the first view from the
// inland start. The layout still works if a candidate tree is culled.
const bridges = [
  [1.7, 13.7, -3.4, 17.1, 0.64],
  [-2.8, 20, 3.8, 23, 0.81],
  [-4.4, 28.5, 1.2, 29.2, 1.05],
  [6.2, 33.3, -2.7, 33, 1.29],
  [-5.6, 32, 1.1, 37.3, 0.93],
  [1.1, 37.3, 2.5, 41.4, 0.72],
  [-8.1, 45.3, 3.7, 45.2, 1.92],
  [3.7, 45.2, -2.4, 51.9, 1.48],
  [-2.4, 51.9, 7.1, 54.1, 1.86],
]
export function lianas(hosts, { blade, pivot, wood, shoot }) {
  const rand = rng(61402)
  const stats = { climbers: 0, spans: 0, roots: 0, trailers: 0 }
  const leaf = (p, a, size, fall) => {
    blade(
      p,
      pivot(p, 0.72),
      a,
      size,
      size * (0.29 + rand() * 0.19),
      fall,
      0.24 * size,
      1,
      0.81 + 0.65 * rand(),
    )
  }
  // Woody tendrils keep their last attachment in the fork or the sagging
  // stem. Allow hanging roots to end at different heights above the trail.
  function hanging(p, reach) {
    const length = min(reach, p.y - land(p.x, p.z) - 2.48)
    if (length < 0.27) return
    const line = [p],
      phase = rand() * 6.28,
      count = Math.ceil(length / 0.17)
    for (let j = 1; j <= count; j++) {
      const f = j / count
      const q = new Vector3(
        p.x + f * (0.106 * cos(phase) + 0.05 * sin(j * 1.17)),
        p.y - f * length,
        p.z + 0.09 * f * sin(phase + 0.66 * j),
      )
      line.push(q)
      if (j > 1 && rand() < 0.48) leaf(q, phase + 2.9 * j, 0.09 + 0.13 * rand(), -0.075)
    }
    wood(line, 0.006 + 0.008 * rand(), moss, 0.86)
    stats.roots++
  }
  function climb(host) {
    const count = 18 + Math.round(host.h)
    const line = [],
      phase = rand() * 6.28,
      angle = rand() < 0.5 ? -1 : 1
    const upper = 0.4 + rand() * 0.24
    for (let i = 0; i <= count; i++) {
      const f = i / count,
        t = 0.042 + (upper - 0.042) * f
      const b = phase + angle * (8 * f + 0.42 * sin(f * 12))
      const p = onTree(host, t, b, 1.03 + 0.11 * sin(34 * f))
      line.push(p)
      if (i === 0 || rand() < 0.16) continue
      const a = b - host.a + (i % 2 ? 1 : -1) * (0.83 + 0.32 * rand())
      const size = (0.11 + rand() * 0.23) * (0.7 + 0.77 * f)
      leaf(p, a, size, size * (rand() * 0.59 - 0.69))
    }
    wood(line, 0.014 + rand() * 0.018, rand() < 0.51 ? bronze : moss, 0.62)
    // A second, thinner runner occasionally separates from the host.
    if (rand() < 0.48) {
      const strand = line.map((p, i) =>
        p.clone().add(new Vector3(0.026 * sin(i), 0.006, 0.027 * cos(i))),
      )
      wood(strand, 0.008 + rand() * 0.006, ochre, 0.54)
    }
    if (rand() < 0.46) hanging(onTree(host, 0.62), host.h * 0.43)
    stats.climbers++
  }
  // Long growing tips hang beside the tread. A light stem with all of
  // its leaves swings from the same attachment when a shoulder touches it.
  const fresh = rng(4826)
  function trailing(p, height) {
    const length = p.y - land(p.x, p.z) - height
    if (length < 0.58) return
    const axis = pivot(p, 1.28)
    const line = [p],
      phase = fresh() * 6.28
    const count = Math.ceil(length / 0.155)
    for (let j = 1; j <= count; j++) {
      const t = j / count,
        a = phase + 0.54 * j
      const q = new Vector3(
        p.x + t * (0.14 * sin(a) + 0.12 * cos(phase)),
        p.y - t * length,
        p.z + t * (0.11 * cos(a) - 0.1 * sin(phase)),
      )
      line.push(q)
      if (j === count || fresh() > 0.23) {
        const size = (0.18 + 0.23 * fresh()) * (1.17 - 0.68 * t)
        blade(
          q,
          axis,
          a + j * 2.52,
          size,
          size * (0.33 + 0.15 * fresh()),
          -size * (0.26 + 0.57 * fresh()),
          0.22 * size,
          1,
          1.26 + 0.79 * fresh(),
        )
      }
    }
    shoot(line, axis)
    stats.trailers++
  }
  const used = new Set()
  function span(left, right, depth, trail = false) {
    if (!left || !right || left === right || (used.has(left) && used.has(right))) return
    const start = onTree(left, 0.61 + rand() * 0.085),
      end = onTree(right, 0.62 + rand() * 0.08)
    const distance = start.distanceTo(end)
    if (distance < 1.7 || distance > 15) return
    const line = [],
      count = Math.ceil(distance / 0.21)
    let room = Infinity
    for (let i = 0; i <= count; i++) {
      const t = i / count,
        p = start.clone().lerp(end, t)
      p.z += 0.28 * sin(PI * t) * sin(4 * t + left.a)
      line.push(p)
      room = min(room, p.y - land(p.x, p.z))
    }
    if (room < 2.94) return
    const sag = min(trail ? depth * 1.43 : depth, room - 2.63)
    const phase = rand() * 2 * PI
    for (let i = 1; i < count; i++) {
      const t = i / count,
        q = line[i]
      q.y -= 4 * t * (1 - t) * (sag + 0.055 * sin(15 * t + phase))
      if (rand() < 0.49) leaf(q, phase + i * 2.84, 0.12 + 0.21 * rand(), -0.07 - rand() * 0.12)
      if (rand() < 0.085) hanging(q, 0.24 + 1.82 * rand())
    }
    if (trail) {
      // The path bends, so choose attachment points by distance from the
      // actual centre line, not by their position between tree trunks.
      for (const side of [-1, 1]) {
        const candidates = line.filter((p) => {
          const margin = (p.x - crossing(p.z)) * side
          return margin > 1.04 && margin < 2.5
        })
        if (!candidates.length) continue
        const k = Math.floor(fresh() * candidates.length)
        trailing(candidates[k], 0.88 + 0.71 * fresh())
        if (candidates.length > 3)
          trailing(candidates[(k + 2) % candidates.length], 1.68 + 0.51 * fresh())
      }
    }
    wood(line, (trail ? 0.027 : 0.016) + rand() * 0.019, trail ? ochre : bronze, 0.24)
    const mate = line.map((p, i) => {
      const t = i / count,
        slack = sin(PI * t)
      return new Vector3(
        p.x + 0.084 * slack * cos(i * 0.91),
        p.y + slack * (0.29 + 0.23 * sin(t * 8)),
        p.z + 0.092 * slack * sin(i * 0.91),
      )
    })
    wood(mate, 0.011, moss, 0.44)
    used.add(left)
    used.add(right)
    stats.spans++
  }
  function closest(x, z, remote = false) {
    let best = null,
      d2 = remote ? 67 : 4.84
    for (const h of hosts) {
      const d = (x - h.x) ** 2 + (z - h.z) ** 2
      if (d < d2 && (!remote || (d > 8 && !used.has(h)))) {
        d2 = d
        best = h
      }
    }
    return best
  }
  for (const [x, z, u, v, sag] of bridges) span(closest(x, z), closest(u, v), sag, true)
  for (const host of hosts) {
    const near = abs(host.x - crossing(host.z)) < 5.1
    if (near || used.has(host) || rand() < 0.58) climb(host)
    if (!near && !used.has(host) && rand() < 0.54)
      span(host, closest(host.x, host.z, true), 0.68 + rand() * 1.18)
  }
  return stats
}
