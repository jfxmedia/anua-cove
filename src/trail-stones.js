// Index each tread in all the cells it touches. Foot support is the highest containing rim.
import { rng, land } from './coast.js'
import { route } from './mountain.js'
const steps = [127, 245, 273, 379, 413, 543, 629, 678, 772, 869, 929, 946, 1041]
const index = new Map()
const stoneKey = (n, t) => Math.floor(n / 4) + 512 * Math.floor(t / 4)
export const stones = []
for (const n of steps) {
  const t = rng(n * 319)
  for (let e = 0; e < 3 + (n % 3); e += 0.38 + t() * 0.15) {
    const station = n + Math.floor(e),
      [trailX, trailZ, elevation] = route[station],
      [nextX, nextZ, nextHeight] = route[station + 1]
    if (nextHeight - elevation < 0.165 || t() < 0.16) continue
    const fraction = e % 1,
      yaw = Math.atan2(nextZ - trailZ, nextX - trailX) + (t() - 0.5) * 0.34,
      cosA = Math.cos(yaw),
      sinA = Math.sin(yaw),
      U = 0.4 + t() * 0.28,
      h = (t() - 0.5) * 0.37,
      g = (t() - 0.5) * 0.36
    for (const [f, u] of t() < 0.55
      ? [
          [-U, g - 0.023],
          [g + 0.023, U],
        ]
      : [[-U, U]]) {
      if (t() < 0.13) continue
      const w = 0.23 + t() * 0.095,
        d = (u - f) / 2,
        p = h + (f + u) / 2,
        B = trailX + fraction * (nextX - trailX) - sinA * p,
        x = trailZ + fraction * (nextZ - trailZ) + cosA * p,
        C = land(B, x) + 0.036 + t() * 0.042,
        v = [
          [-1, -0.61],
          [-0.66, -1],
          [0.75, -1],
          [1, -0.52],
          [1, 0.71],
          [0.58, 1],
          [-0.76, 1],
          [-1, 0.56],
        ].map(([E, y]) => {
          const b = w * E * (0.88 + t() * 0.12),
            M = d * y * (0.88 + t() * 0.12)
          return [B + b * cosA - M * sinA, x + b * sinA + M * cosA]
        }),
        m = {
          x: B,
          z: x,
          top: C,
          rim: v,
        }
      stones.push(m)
      for (const E of new Set([-1, 1].flatMap((y) => [-1, 1].map((b) => stoneKey(B + y, x + b))))) {
        if (!index.has(E)) {
          index.set(E, [])
        }
        index.get(E).push(m)
      }
    }
  }
}
export function walkingSurface(x, z) {
  let height = land(x, z)
  const nearby = index.get(stoneKey(x, z))
  if (nearby)
    for (const { top: i, rim: o } of nearby) {
      if (i <= height) continue
      let A = false,
        [r, a] = o.at(-1)
      for (const [Q, D] of o) {
        if (D > z != a > z && x < Q + ((r - Q) * (z - D)) / (a - D)) {
          A = !A
        }
        r = Q
        a = D
      }
      if (A) {
        height = i
      }
    }
  return height
}
