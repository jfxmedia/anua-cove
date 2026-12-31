// Keep the original steps through the turn and seed each new climb independently.
import { rng, land } from './coast.js'
import { route } from './mountain.js'
const steps = [127, 245, 273, 379, 413, 543, 629, 678, 844, 863, 905, 929, 946, 985]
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
    }
  }
}

// Each corner weathers by a different amount. The worn centre stays at the
// surveyed height. A chipped shoulder rolls into a skirt buried in the slope.
const xyz = [],
  indices = [],
  shade = []
function tread({ x, z, top, rim }, random) {
  const tint = 0.82 + random() * 0.36
  const cuts = []
  for (let i = 0; i < rim.length; i++) {
    const [a, b] = rim[i]
    const wear = random()
    for (const side of [-1, 1]) {
      const [c, d] = rim[(i + side + rim.length) % rim.length]
      const f = 0.09 + 0.24 * wear + 0.08 * random()
      const chip = random() ** 5
      const r = 1 - 0.12 * chip
      cuts.push({
        dx: (a + (c - a) * f - x) * r,
        dz: (b + (d - b) * f - z) * r,
        chip,
      })
    }
  }
  const n = cuts.length
  for (let layer = 0; layer < 3; layer++) {
    const start = xyz.length / 3
    for (let i = 0; i < n; i++) {
      const { dx, dz, chip } = cuts[i]
      let r, drop, light
      if (layer === 0) {
        r = 1
        drop = Math.max(0.08, top - land(x + dx, z + dz) + 0.1)
        light = 0.32
      } else if (layer === 1) {
        r = 0.9 + 0.06 * random()
        drop = 0.013 + 0.016 * random() + 0.026 * chip
        light = 0.81 - 0.25 * chip
      } else {
        r = 0.59 + 0.22 * random()
        drop = 0.002 + 0.006 * chip
        light = 1 - 0.12 * chip
      }
      xyz.push(x + dx * r, top - drop, z + dz * r)
      shade.push(tint * light)
      if (layer) {
        const j = start + i
        const k = start + ((i + 1) % n)
        indices.push(j - n, j, k, k, k - n, j - n)
      }
    }
  }
  const centre = xyz.length / 3
  xyz.push(x, top, z)
  shade.push(tint)
  for (let i = 0; i < n; i++) indices.push(centre, centre - n + ((i + 1) % n), centre - n + i)
}
const wear = rng(4901)
for (const stone of stones) tread(stone, wear)

// The fig boulders join the same draw. Give them a writable copy of the
// treads, keeping the support triangles independent of scene rebuilds.
export function limestoneSteps() {
  const uv = []
  const tone = []
  for (let i = 0; i < shade.length; i++) {
    const x = xyz[3 * i]
    const z = xyz[3 * i + 2]
    uv.push(0.81 * x + 0.28 * z, 0.81 * z - 0.28 * x)
    const light = shade[i]
    tone.push(light, light, 0.98 * light)
  }
  return { p: xyz.slice(), indices: indices.slice(), uv, tone }
}

// Only test triangles touching this quarter-metre cell. Barycentric
// sampling follows the rendered bevels even where two stones overlap.
const index = new Map()
const cell = (n) => Math.floor(n * 4)
const key = (x, z) => x + 8192 * z
for (let t = 0; t < indices.length; t += 3) {
  const a = 3 * indices[t],
    b = 3 * indices[t + 1],
    c = 3 * indices[t + 2]
  const left = cell(Math.min(xyz[a], xyz[b], xyz[c]))
  const right = cell(Math.max(xyz[a], xyz[b], xyz[c]))
  const near = cell(Math.min(xyz[a + 2], xyz[b + 2], xyz[c + 2]))
  const far = cell(Math.max(xyz[a + 2], xyz[b + 2], xyz[c + 2]))
  for (let z = near; z <= far; z++)
    for (let x = left; x <= right; x++) {
      const k = key(x, z)
      if (!index.has(k)) index.set(k, [])
      index.get(k).push(t)
    }
}
export function walkingSurface(x, z) {
  let height = land(x, z)
  const nearby = index.get(key(cell(x), cell(z)))
  if (!nearby) return height
  for (const t of nearby) {
    const a = 3 * indices[t],
      b = 3 * indices[t + 1],
      c = 3 * indices[t + 2]
    const bx = xyz[b] - xyz[a],
      bz = xyz[b + 2] - xyz[a + 2],
      cx = xyz[c] - xyz[a],
      cz = xyz[c + 2] - xyz[a + 2],
      dx = x - xyz[a],
      dz = z - xyz[a + 2]
    const det = bx * cz - bz * cx
    if (!det) continue
    const u = (dx * cz - dz * cx) / det
    const v = (bx * dz - bz * dx) / det
    if (u < -1e-9 || v < -1e-9 || u + v > 1 + 1e-9) continue
    const y = xyz[a + 1]
    height = Math.max(height, y + (xyz[b + 1] - y) * u + (xyz[c + 1] - y) * v)
  }
  return height
}
