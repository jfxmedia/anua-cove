import { columnFraction, course, stationAt, upperAt, upperDischarge } from './upper-course.js'
import { obstacles } from './upper-obstacles.js'
import { wood } from './upper-wood.js'
import { meanDepth, stageDrop } from './upper-grade.js'

const { abs, floor, max, min, sqrt } = Math
const gravity = 9.81
const maxJet = 4.18 // keep every direction representable in the packed wake chart
function ramp(a, b, v) {
  const u = max(0, min(1, (v - a) / (b - a)))
  return u * u * (3 - 2 * u)
}

// Shallow margins drag on gravel. Use the same profile in both the
// discharge integral and the sampled velocity so the deep lane gains
// exactly the water that slows near the banks.
function profile(shape) {
  return (.68 + .32 * shape) * ramp(0, .34, shape)
}

// At the waterline, exposed bark reflects the player's ripples and
// intercepts spray, even if part of the column passes below the trunk.
export function touchesWood(x, y, z) {
  for (const b of wood) {
    const dx = b.bx - b.ax, dy = b.by - b.ay, dz = b.bz - b.az
    const X = x - b.ax, Y = y - b.ay, Z = z - b.az
    const t = min(1, max(0, (X * dx + Y * dy + Z * dz) / (dx * dx + dy * dy + dz * dz)))
    if ((X - dx * t) ** 2 + (Y - dy * t) ** 2 + (Z - dz * t) ** 2 <= b.r ** 2) return true
  }
  return false
}

// s increases uphill. Work in a frame following the bend with +d downstream
// and +c towards the left bank looking uphill. The cylinder dipole cancels
// the incident normal velocity at the rock and accelerates both shoulders.
// The separated lee loses momentum, even where the jets start to converge.
function current(solids, p, side, depth, out) {
  let along = 1, across = 0, open = 1
  for (const b of solids) {
    let d, c, block, tip = 1
    if (b.axis) {
      // A grounded log redirects flow along its face. Resolve its normal
      // in this section, blending into a rounded tip beyond each end.
      const X = p.x - p.tz * side - b.ax, Z = p.z + p.tx * side - b.az
      const t = (X * b.dx + Z * b.dz) / b.axis
      const u = min(1, max(0, t)), x = X - b.dx * u, z = Z - b.dz * u
      d = -(x * p.tx + z * p.tz) / b.r
      c = (z * p.tx - x * p.tz) / b.r
      tip = ramp(-.6, .6, max(-t, t - 1) * sqrt(b.axis) / b.r)
      // Let flow pass through the gap under raised wood. Estimate stage
      // at the closest point using the tangent of the free surface.
      const h = b.ay + u * b.dy - p.level - p.slope * d * b.r
      const draft = min(0, h + b.r) - max(-depth, h - b.r)
      if (draft <= 0) continue
      block = min(1, draft / depth)
    } else {
      d = (b.s - p.s) / b.r
      c = (side - b.side) / b.r
      block = b.block
    }
    if (d < -3 || d > 5 || abs(c) > 3) continue
    const rr = d * d + c * c, r = sqrt(rr)
    const dipole = block * ramp(3, 1, r) / max(1, rr * rr)
    const lee = block * ramp(.45, 1.2, d) * ramp(4.2, 1.5, d) * ramp(1, 0, abs(c))
    open *= 1 - block * ramp(1.06, .84, r)
    along *= (1 + (tip * c * c - d * d) * dipole) * (1 - 1.17 * lee)
    across -= (1 + tip) * c * d * dipole
    // The faster shoulder feeds the slower lane, not necessarily the
    // centre of the stone. Keep convergence active past the dipole, up
    // to the recovery crest. Include it when limiting the section speed.
    const offset = b.axis ? c : c - b.drift * ramp(1, 3.6, d)
    const merge = b.axis ? 0 : b.jet * ramp(1.3, 2.45, d) * ramp(b.join + .91, b.join, d)
    across -= .42 * merge * offset * ramp(1.77, .55, abs(offset))
    if (out.integrating) continue
    // A pair of short return currents closes behind the pressure shadow.
    // Positive rotation is from +X toward +Z in the horizontal plane.
    out.swirl += 2.3 * c * block * ramp(1.38, .36, abs(c)) *
      ramp(.3, 1.22, d) * ramp(4.4, 1.8, d)

    // Backwater piles up on the nose. A lower, aerated roller follows
    // the pressure minimum behind the crest, between the two fast jets.
    // The parallel face of a trunk sees grazing flow. Save most of
    // its spray for the exposed tip or an oblique hit at the side.
    const hit = block * (tip + (1 - tip) * abs(d) / max(.01, r))
    const bow = ramp(1.94, 1, r) * ramp(.04, -.89, d)
    const shoulder = ramp(1.68, 1, r) * ramp(1, 0, abs(d)) * ramp(.52, .98, abs(c))
    const boil = ramp(.87, 2.2, d) * ramp(3.8, 2.2, d) * ramp(1, .12, abs(c))
    // Leave a clear seam between the wakes. Their centres draw closer
    // as the separated streams rejoin and the entrained air drains out.
    const strand = ramp(-.4, .8, d) * ramp(5, 1, d) *
      ramp(.38 + .046 * d, 0, abs(abs(c) - (1.06 - .14 * d)))
    if (b.axis) {
      out.lift += hit * (.84 * bow - .23 * shoulder + .26 * boil) - .28 * lee
    } else {
      // Recover pressure AFTER the trough. Supercritical jets kick up
      // an expanding V behind a low block. The higher, exposed stones
      // retain a longer separation pocket (Tang et al., 2025, Fig 2,
      // doi:10.1029/2024JF008069). Shape coefficients are tuning, not measured.
      const u = abs(offset)
      const crest = ramp(1.14, 0, abs(d - b.join - b.flare * u)) * ramp(1.48, .23, u)
      const mound = ramp(2.36, 1, r) * ramp(.08, -.92, d)
      out.lift += hit * (.97 * mound - .31 * shoulder + .17 * boil + .57 * b.jet * crest)
        - .48 * lee * ramp(b.join, 1.3, d)
      out.air = max(out.air, .58 * b.jet * crest)
      out.foam = max(out.foam, .33 * b.jet * crest)
    }
    out.air = max(out.air, hit * (.86 * bow + .94 * shoulder + .41 * boil + .32 * strand))
    out.foam = max(out.foam, hit * (.42 * bow + .69 * shoulder + .22 * boil + .92 * strand))
  }
  // Preserve direction when limiting the shoulder speed. Keep the
  // transverse component in local coordinates until the final rotation.
  const gain = along > 1.62 ? open * 1.62 / along : open
  out.vz = gain * max(-1, min(1, across))
  return gain * along
}

export function rapidField(stones, logs = []) {
  const bins = []
  for (const rock of stones) {
    // Only the part interrupting the water column diverts the current.
    const p = stationAt(rock.s)
    const block = ramp(-p.depth, -.01, rock.top - p.level)
    if (!block) continue
    // Estimate shoulder imbalance once from the surveyed bed, before
    // flux redistribution. A bank-side obstruction may have only one
    // wet shoulder. Its jet turns into the lee but cannot collide with
    // a missing jet. Never generate a standing crest in still water.
    const shoulderDepth = sign => columnFraction((rock.side + sign * rock.r) / p.width, p.skew)
    const left = shoulderDepth(-1), right = shoulderDepth(1)
    const h = meanDepth(p)
    const velocity = upperDischarge / (2 * p.width * h)
    const fr = velocity / sqrt(gravity * h)
    const overtops = ramp(0, 1, 1 - (rock.top - p.level) / (velocity * velocity / (2 * gravity)))
    const b = { ...rock, block,
      drift: .61 * (left - right),
      jet: block * ramp(.55, 1.29, fr) * (.34 + .66 * sqrt(left * right)),
      join: 3.16 - .85 * overtops,
      flare: .29 + .52 * overtops
    }
    for (let j = floor(b.s - 5 * b.r); j <= floor(b.s + 3 * b.r); j++)
      (bins[j] ??= []).push(b)
  }

  for (const log of logs) {
    const a = upperAt(log.ax, log.az), b = upperAt(log.bx, log.bz)
    if (!a || !b) continue
    const dx = log.bx - log.ax, dy = log.by - log.ay, dz = log.bz - log.az
    const axis = dx * dx + dz * dz
    if (!axis) continue
    const trunk = { ...log, dx, dy, dz, axis }
    const end = floor(max(a.s, b.s) + 4 * log.r)
    for (let j = floor(min(a.s, b.s) - 6 * log.r); j <= end; j++)
      (bins[j] ??= []).push(trunk)
  }

  // Integrate depth × downstream velocity across each surveyed section.
  // Redistribute the same discharge through open lanes, including between
  // paired rocks. Cache the speed and bank gradient, never a second stage.
  const ppm = 40, samples = 64
  const lane = { integrating: true, vz: 0 }
  const transport = new Float32Array(samples), lowFlow = new Float32Array(samples)
  const limits = new Float32Array(samples)
  const length = course.at(-1).s
  const speeds = new Float32Array(Math.ceil(length * ppm) + 1)
  const bankSlope = new Float32Array(speeds.length)
  const rollers = new Float32Array(speeds.length)
  const hydraulic = new Float32Array(speeds.length)
  function scale(i) {
    if (speeds[i]) return speeds[i]
    const p = stationAt(min(length, i / ppm)), solids = bins[floor(p.s)]
    bankSlope[i] = (stationAt(p.s + .15).width - stationAt(p.s - .15).width) / .3
    // A supercritical tongue can still be shedding energy just below a
    // step. Measure kinetic head lost into the next half-metre of deeper
    // water. A flat pool with no incoming jet cannot make its own roller.
    const up = stationAt(p.s + .55)
    const incoming = upperDischarge / (2 * up.width * meanDepth(up))
    const outgoing = upperDischarge / (2 * p.width * meanDepth(p))
    const loss = (incoming * incoming - outgoing * outgoing) / (2 * gravity)
    rollers[i] = ramp(.012, .067, loss) * ramp(1.06, 1.75, incoming / sqrt(gravity * meanDepth(up)))
    const target = upperDischarge * samples / (2 * p.width * p.depth)
    const drop = stageDrop(p.level, .16)
    const drawdown = drop / p.depth
    let area = 0, lowArea = 0, fastest = 0
    for (let j = 0; j < samples; j++) {
      const u = (2 * j + 1) / samples - 1
      const shape = columnFraction(u, p.skew)
      const along = solids ? current(solids, p, u * p.width, p.depth * shape, lane) : 1
      const gain = profile(shape)
      area += transport[j] = shape * gain * along
      lowArea += lowFlow[j] = max(0, shape - drawdown) * gain * along
      if (solids) {
        const across = lane.vz * ramp(0, .32, shape) - along * bankSlope[i] * u
        const norm = gain * sqrt(along * along + across * across)
        fastest = max(fastest, norm)
        limits[j] = maxJet / max(.001, norm)
      }
    }
    // Strongly converging shoulders can otherwise exceed the pressure
    // chart. Keep their direction, sharing excess discharge between the
    // remaining open lanes. Most sections need no redistribution.
    let v = target / max(.001, area)
    if (fastest * v > maxJet) {
      for (let k = 0; k < 3; k++) {
        let held = 0, free = 0
        for (let j = 0; j < samples; j++) {
          if (v > limits[j]) held += limits[j] * transport[j]
          else free += transport[j]
        }
        v = (target - held) / max(.001, free)
      }
    }
    speeds[i] = min(maxJet, v)
    if (fastest * v > maxJet) {
      for (let j = 0; j < samples; j++) {
        const excess = max(0, 1 - limits[j] / speeds[i])
        area -= excess * transport[j]
        lowArea -= excess * lowFlow[j]
      }
    }
    // Fit one equivalent parabolic depth to the actual flow left in
    // the wet lanes at low water. Integrate *after* diverting around
    // rocks so the reduced stage cannot drain a jet into an obstacle.
    // This rating drives the speed only. Bed and stage stay unchanged.
    hydraulic[i] = drop > .0001
      ? min(.9, drop / max(.001, 1 - (max(.001, lowArea) / area) ** (2 / 3)))
      : p.depth
    return speeds[i]
  }

  return function rapids(p) {
    const out = { vx: 0, vz: 0, lift: 0, foam: 0, air: 0, swirl: 0, hydraulicDepth: p.centerDepth ?? p.depth }
    if (p.depth <= 0) return out
    const t = min(speeds.length - 1, max(0, p.s * ppm)), i = floor(t)
    const j = min(i + 1, speeds.length - 1), left = scale(i), right = scale(j)
    const through = left + (right - left) * (t - i)
    out.hydraulicDepth = hydraulic[i] + (hydraulic[j] - hydraulic[i]) * (t - i)
    const side = p.side ?? 0, shape = min(1, p.depth / (p.centerDepth ?? p.depth))
    const speed = through * profile(shape)
    const solids = bins[floor(p.s)]
    const along = solids ? current(solids, p, side, p.depth, out) : 1
    // Follow the widening and pinching banks. Near shore, only the
    // tangential component survives as the water column thins.
    const slope = bankSlope[i] + (bankSlope[j] - bankSlope[i]) * (t - i)
    const across = out.vz * ramp(0, .32, shape) - along * slope * side / p.width
    const shear = -.55 * Math.sign(side) * ramp(.46, .1, shape)
    out.swirl = max(-1, min(1, out.swirl + shear)) * ramp(.035, .62, speed)
    const normSq = speed * speed * (along * along + across * across)
    const limited = normSq > maxJet * maxJet ? speed * maxJet / sqrt(normSq) : speed
    out.vx = -limited * (p.tx * along + p.tz * across)
    out.vz = -limited * (p.tz * along - p.tx * across)

    // Available head bounds the swash. Air needs both approach energy
    // and a near-critical shallow tongue. Clear, deep pools stay quiet.
    const fr = speed / sqrt(gravity * max(.055, p.depth))
    const onset = ramp(.44, 1.04, speed) * ramp(.39, 1.08, fr) * ramp(.012, .057, p.depth)
    const riffle = ramp(.08, .36, p.slope) * ramp(.84, 1.58, fr)
    const roller = (rollers[i] + (rollers[j] - rollers[i]) * (t - i)) * ramp(.18, .86, shape)
    out.roller = roller
    out.lift = min(.078, .56 * p.depth, speed * speed / (2 * gravity)) * max(-.55, min(1, out.lift))
    out.air = min(1, onset * (out.air + .36 * riffle) + .52 * roller)
    out.foam = min(1, onset * (out.foam + .24 * riffle) + .66 * roller)
    return out
  }
}

export const rapids = rapidField(obstacles, wood)
