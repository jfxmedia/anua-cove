import { columnFraction, course, stationAt, upperDischarge } from './upper-course.js'
import { obstacles } from './upper-obstacles.js'

const { abs, floor, max, min, sqrt } = Math
const gravity = 9.81
function ramp(a, b, v) {
  const u = max(0, min(1, (v - a) / (b - a)))
  return u * u * (3 - 2 * u)
}

// s increases uphill. Work in a frame following the bend with +d downstream
// and +c towards the left bank looking uphill. The cylinder dipole cancels
// the incident normal velocity at the rock and accelerates both shoulders.
// The separated lee loses momentum, even where the jets start to converge.
function current(rocks, s, side, out) {
  let along = 1, across = 0, open = 1
  for (const b of rocks) {
    const d = (b.s - s) / b.r, c = (side - b.side) / b.r
    if (d < -3 || d > 5 || abs(c) > 3) continue
    const rr = d * d + c * c, r = sqrt(rr)
    const dipole = b.block * ramp(3, 1, r) / max(1, rr * rr)
    const lee = b.block * ramp(.45, 1.2, d) * ramp(4.2, 1.5, d) * ramp(1, 0, abs(c))
    open *= 1 - b.block * ramp(1.06, .84, r)
    along *= (1 + (c * c - d * d) * dipole) * (1 - .86 * lee)
    if (!out) continue
    across -= 2 * c * d * dipole

    // Backwater piles up on the nose. A lower, aerated roller follows
    // the pressure minimum behind the crest, between the two fast jets.
    const bow = ramp(1.94, 1, r) * ramp(.04, -.89, d)
    const shoulder = ramp(1.68, 1, r) * ramp(1, 0, abs(d)) * ramp(.52, .98, abs(c))
    const boil = ramp(.87, 2.2, d) * ramp(3.8, 2.2, d) * ramp(1, .12, abs(c))
    // Leave a clear seam between the wakes. Their centres draw closer
    // as the separated streams rejoin and the entrained air drains out.
    const strand = ramp(-.4, .8, d) * ramp(5, 1, d) *
      ramp(.38 + .046 * d, 0, abs(abs(c) - (1.06 - .14 * d)))
    out.lift += b.block * (.84 * bow - .23 * shoulder + .26 * boil) - .28 * lee
    out.air = max(out.air, b.block * (.86 * bow + .94 * shoulder + .41 * boil + .32 * strand))
    out.foam = max(out.foam, b.block * (.42 * bow + .69 * shoulder + .22 * boil + .92 * strand))
  }
  // Preserve direction when limiting the shoulder speed. Keep the
  // transverse component in local coordinates until the final rotation.
  const gain = along > 1.62 ? open * 1.62 / along : open
  if (out) out.vz = gain * max(-1, min(1, across))
  return gain * along
}

export function rapidField(stones) {
  const bins = []
  for (const rock of stones) {
    // Only the part interrupting the water column diverts the current.
    const p = stationAt(rock.s)
    const block = ramp(-p.depth, -.01, rock.top - p.level)
    if (!block) continue
    const b = { ...rock, block }
    for (let j = floor(b.s - 5 * b.r); j <= floor(b.s + 3 * b.r); j++)
      (bins[j] ??= []).push(b)
  }

  // Integrate depth × downstream velocity across each surveyed section.
  // Redistribute the same discharge through open lanes, including between
  // paired rocks. Cache just the scale, never a second water height field.
  const ppm = 32, samples = 56
  const length = course.at(-1).s
  const speeds = new Float32Array(Math.ceil(length * ppm) + 1)
  function scale(i) {
    if (speeds[i]) return speeds[i]
    const p = stationAt(min(length, i / ppm)), rocks = bins[floor(p.s)]
    let area = 0
    for (let j = 0; j < samples; j++) {
      const u = (2 * j + 1) / samples - 1
      const shape = columnFraction(u, p.skew)
      const through = rocks ? current(rocks, p.s, u * p.width) : 1
      area += shape * (.68 + .32 * shape) * through
    }
    // A near-dry spring tip must not launch a high-speed jet.
    area *= 2 * p.width * p.depth / samples
    speeds[i] = min(2.85, upperDischarge / max(.001, area))
    return speeds[i]
  }

  return function rapids(p) {
    const out = { vx: 0, vz: 0, lift: 0, foam: 0, air: 0 }
    if (p.depth <= 0) return out
    const t = min(speeds.length - 1, max(0, p.s * ppm)), i = floor(t)
    const left = scale(i), right = scale(min(i + 1, speeds.length - 1))
    const through = left + (right - left) * (t - i)
    const speed = through * (.68 + .32 * min(1, p.depth / (p.centerDepth ?? p.depth)))
    const rocks = bins[floor(p.s)]
    const along = rocks ? current(rocks, p.s, p.side ?? 0, out) : 1
    const across = out.vz
    out.vx = -speed * (p.tx * along + p.tz * across)
    out.vz = -speed * (p.tz * along - p.tx * across)

    // Available head bounds the swash. Air needs both approach energy
    // and a near-critical shallow tongue. Clear, deep pools stay quiet.
    const fr = speed / sqrt(gravity * max(.055, p.depth))
    const onset = ramp(.36, 1.04, speed) * ramp(.39, 1.08, fr) * ramp(.012, .057, p.depth)
    const riffle = ramp(.08, .38, p.slope) * ramp(.84, 1.58, fr)
    out.lift = min(.078, .56 * p.depth, speed * speed / (2 * gravity)) * max(-.55, min(1, out.lift))
    out.air = onset * min(1, out.air + .23 * riffle)
    out.foam = onset * min(1, out.foam + .18 * riffle)
    return out
  }
}

export const rapids = rapidField(obstacles)
