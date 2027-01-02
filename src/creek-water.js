import { stageDrop } from './upper-grade.js'
import { brinkGLSL, brinkLift } from './brink.js'
import { fallsObstacles } from './cascade-contact.js'
import { creekAt, falls, pool } from './jungle-creek.js'
import { land, clamp, smooth } from './coast.js'
import { cascadeFlow, rate, warmTicks, maxLiveTicks, startRange, stopRange } from './cascade.js'
import { markAtlas } from './shore-atlas.js'
import { plungeVolume, plungeGLSL, plungeDensityGLSL, plumeWidth } from './plunge-air.js'
import { flowFraction } from './rain-cycle.js'
import { minBedDepth, plungeReturn } from './plunge-return.js'

// Between the coast surveys and the return films. The second, half-scale
// chart keeps the steady current distinct from particle and wave velocity.
export const creekTop = 576
const x0 = 3, z0 = 16, ppm = 11.25, top = creekTop, w = 192, h = 132
// The current chart samples every other height cell, starting at cell zero.
// Locate the two texel centres straddling the vertical drop in that chart.
const brinkFlow = (falls.x - x0) * (ppm / 2) + .25
const feederFlow = Math.ceil(brinkFlow - .5) + .5
export const creekRows = top + h
// The spare half below the steady current chart holds the plunge volume.
export const creekPlungeGLSL = plungeGLSL(w, top + h / 2)
export const creekDensityGLSL = plungeDensityGLSL(w, top + h / 2)
const dx = 1 / ppm
const sectionPad = 1e-6
const { min, max, floor, abs } = Math
const pixel = (x, z) => floor((x - x0) * ppm) + w * floor((z - z0) * ppm)
function inside(x, z) {
  return x >= x0 + dx && x <= x0 + w * dx - dx && z >= z0 + dx && z <= z0 + h * dx - dx
}
function lip(x, z) {
  return abs(x - falls.x) < .2 && abs(z - falls.z) < 1
}
function interpolate(a, b, c, d, u, v) {
  return ((1 - u) * a + u * b) * (1 - v) + ((1 - u) * c + u * d) * v
}
// Quadratic B-spline weights on the three nearest cell centres. Their
// first moment follows the jet continuously across a cell boundary.
function weight(distance) {
  const r = abs(distance)
  return r < .5 ? .75 - r * r : .5 * (1.5 - r) ** 2
}
let chart
function survey() {
  if (chart) return chart
  const rest = new Float32Array(w * h), column = new Float32Array(w * h)
  const flow = new Uint8Array(w * h), flowVelocity = new Float32Array(2 * w * h)
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const x = x0 + (i + .5) * dx, z = z0 + (j + .5) * dx
      const c = creekAt(x, z)
      if (!c || c.bank > 1.25) continue
      const k = i + w * j
      rest[k] = c.level
      column[k] = c.level - land(x, z)
      flowVelocity[k * 2] = c.vx
      flowVelocity[k * 2 + 1] = c.vz
      if (!(i % 2 || j % 2)) {
        const f = 2 * i + w * j
        flow[f] = Math.round(128 + c.vx * 80)
        flow[f + 1] = Math.round(128 + c.vz * 80)
      }
    }
  }
  return chart = { rest, column, flow, flowVelocity }
}

// The bends carry the prescribed spring discharge. Only the plunge pool
// needs a second, time-dependent solve. Advance deviations from its rest
// head, so injecting a pressure pulse never adds a steady rise in level.
export function creekWater(atlas, seed) {
  const { rest, column, flow, flowVelocity } = survey()
  const { width: stride, data } = atlas.image
  if (stride < w + plumeWidth || atlas.image.height < creekRows) throw Error('Creek exceeds water atlas')
  const cells = [], wet = new Array(w * h)
  const speed = new Float32Array(w * h), height = new Float32Array(w * h)
  const fresh = new Float32Array(w * h), surface = new Float32Array(w * h)
  const foam = new Float32Array(w * h)
  const sectionRange = { min: -sectionPad, max: sectionPad }
  const dt = 1 / rate
  // Large pockets vent rapidly. A thinner film rides the outflow after
  // the surface has fallen back. Neither changes the surveyed discharge.
  const vent = Math.exp(-dt / .125), survival = Math.exp(-dt / .92)
  const jetDrag = Math.exp(-dt / .16), pressureDecay = Math.exp(-dt / .035)
  // Incoming volume × vertical speed per area per second has units
  // of squared speed. Normalize the short pressure filter, including
  // the decay applied before the bubble step sees this tick's input.
  const fluxGain = (1 - pressureDecay) / (pressureDecay * dt * dx * dx)
  // At this air concentration the unconstrained plume reaches half its
  // rise. Roughly 3 mm of accumulated downward push suppresses most of it.
  const halfLift = .33, confinement = 320
  let left = w, bottom = h, right = 0, north = 0
  let last
  function pack(i, a) {
    const word = Math.round((rest[i] + surface[i]) * 8192)
    data[a] = word >> 8
    data[a + 1] = word & 255
    data[a + 3] = Math.round(foam[i] * 255)
  }
  for (let j = 0; j < h; j++) {
    if (j < h / 2) data.set(flow.subarray(j * 2 * w, (j + 1) * 2 * w), 4 * ((top + j) * stride + w))
    for (let k = j * w; k < (j + 1) * w; k++) {
      if (!rest[k]) continue
      // Surveyed bed depth and the atlas address stay fixed across ticks.
      const offset = 4 * ((top + j) * stride + k % w)
      data[offset + 2] = Math.round(clamp((column[k] + .52) / 3.2) * 255)
      pack(k, offset)
      if (rest[k] !== falls.y || column[k] <= .008) continue
      left = Math.min(left, k % w)
      right = Math.max(right, k % w)
      bottom = min(bottom, j)
      north = Math.max(north, j)
      // Use the intrinsic speed for ~1.25 m gravity waves. The wake
      // field resolves the faster-decaying capillary detail nearby.
      const c2 = 9.81 / 5 * Math.tanh(5 * column[k])
      const link = n => column[n] > .008 && rest[n] === falls.y ? n : k
      const l = link(k - 1), r = link(k + 1), b = link(k - w), t = link(k + w)
      const diag = (a, d) => a === k || d === k ? k : link(a + d - k)
      const cell = { k, offset, l, r, b, t, bl: diag(b,l), br: diag(b,r), tl: diag(t,l), tr: diag(t,r),
        gain: c2 * (dt * ppm) ** 2 / 6, drag: .996 - .19 * (1 - smooth(.01, .14, column[k])),
        vx: flowVelocity[k * 2], vz: flowVelocity[k * 2 + 1], jetX: 0, jetZ: 0, pressure: 0,
        bedFlux: 0, bedMX: 0, bedMZ: 0, bedX: 0, bedZ: 0,
        rise: 0, downFlux: 0, returnFlux: 0, updraft: 0, inverseVolume: 1 / (dx * dx * max(.08, column[k])) }
      cells.push(cell)
      wet[k] = cell
    }
  }
  // Bound the full-resolution height and film upload to the wet footprint.
  const columns = right - left + 1, rows = north - bottom + 1
  const patch = new Uint8Array(columns * rows * 4)
  const lines = Array.from({ length: rows }, (_, j) => {
    const start = 4 * ((top + bottom + j) * stride + left)
    return data.subarray(start, start + 4 * columns)
  })
  // The current chart samples the even cell centres. Its two spare
  // channels carry short-lived air and the actual pressure-limited lift.
  // Include both coarse neighbours of a strike on an odd cell.
  const xAir = floor(left / 2), zAir = floor(bottom / 2)
  const airWidth = Math.ceil(right / 2) + 1 - xAir, airHeight = Math.ceil(north / 2) + 1 - zAir
  const plume = new Uint8Array(4 * airWidth * airHeight)
  const plumeRows = Array.from({ length: airHeight }, (_, j) => {
    const start = 4 * ((top + zAir + j) * stride + w + xAir)
    return data.subarray(start, start + 4 * airWidth)
  })
  function filtered(field, k) {
    // Separable tent over the pool and its dry border. A jet can cross
    // either axis without skipping a texel or snapping to its neighbour.
    return (4 * field[k] + 2 * (field[k - 1] + field[k + 1] + field[k - w] + field[k + w])
      + field[k - w - 1] + field[k - w + 1] + field[k + w - 1] + field[k + w + 1]) / 16
  }
  const next = new Float32Array(w * h), air = new Float32Array(w * h), film = new Float32Array(w * h)
  const cascade = cascadeFlow(seed)
  const returning = plungeReturn(wet, column, w, ppm, rate, weight, cascade.seed)
  const targets = new Array(9), weights = new Float64Array(9)
  const poolStats = { applied: 0, cells: 0, corrected: 0 }
  let poolData, dirty

  // Give only wet cells a GPU address. Reuse the survey's exact reflected
  // neighbours, including diagonals blocked by a dry corner.
  function preparePool() {
    const count = cells.length
    const ids = new Uint32Array(w * h)
    const stencil = new Uint32Array(count * 10)
    const constants = new Float32Array(stencil.buffer)
    for (let i = 0; i < count; i++) ids[cells[i].k] = i
    for (let i = 0; i < count; i++) {
      const c = cells[i]
      stencil.set([ids[c.l], ids[c.r], ids[c.b], ids[c.t], ids[c.bl], ids[c.br], ids[c.tl], ids[c.tr]], i * 10)
      constants[i * 10 + 8] = c.gain
      constants[i * 10 + 9] = c.drag
    }
    dirty = new Uint8Array(w * h)
    return { count, stencil, input: new Float32Array(count * 6), travel: dt * ppm, survival, vent }
  }

  function strike(x, z, momentum, rough, trapped, mx = 0, mz = 0, volume = 0) {
    const u = (x - x0) * ppm, v = (z - z0) * ppm
    const i = floor(u), j = floor(v), center = wet[i + w * j]
    if (!center || !(momentum > 0)) return
    const a = u - i - .5, b = v - j - .5
    if (volume) returning.dive(center, a, b, volume, momentum, mx, mz)
    // Reflect the pressure at a bank. Renormalize the input over the
    // connected wet footprint so no air or thrust leaks onto dry land.
    let sum = 0, count = 0
    for (let t = -1; t <= 1; t++) for (let s = -1; s <= 1; s++) {
      const c = wet[center.k + s + w * t]
      if (!c || (s && t && (!wet[center.k + s] || !wet[center.k + w * t]))) continue
      targets[count] = c
      weights[count] = weight(a - s) * weight(b - t)
      sum += weights[count++]
    }
    // A shallower pool redirects more of the diving jet out along
    // the surface. Keep player and stone impulses at their own gain.
    const deflection = volume ? 1 + .58 * (1 - smooth(.32, .9, column[center.k])) : 1
    const impulse = momentum * (2.45 + 3.2 * rough + 1.9 * trapped) * deflection
    // A rising wave meets the jet harder. The work spent entraining air
    // depends on approach normal to the moving surface. Use the previous
    // liquid step so another impact this tick cannot change the answer.
    let approach = momentum
    if (volume) {
      const sx = .5 * ppm * (height[center.r] - height[center.l])
      const sz = .5 * ppm * (height[center.t] - height[center.b])
      approach = max(0, momentum + volume * center.rise + mx * sx + mz * sz) / Math.sqrt(1 + sx * sx + sz * sz)
    }
    const dose = approach * (78 + 226 * rough + 216 * trapped)
    // Split each opposing pair without changing the total displaced
    // water. A glancing jet pushes the ring towards its actual exit.
    const bias = .23 / max(momentum * .58, abs(mx), abs(mz), 1e-10)
    const bx = mx * bias, bz = mz * bias
    for (let n = 0; n < count; n++) {
      const c = targets[n], k = c.k
      const share = weights[n] / sum
      const push = share * impulse
      if (dirty) dirty[k] = dirty[c.l] = dirty[c.r] = dirty[c.b] = dirty[c.t] = 1
      c.pressure += push
      // A pressure-only impulse can make a wave without feeding a jet.
      if (volume) c.downFlux += share * momentum * fluxGain
      speed[k] -= push
      speed[c.l] += (.25 - bx) * push
      speed[c.r] += (.25 + bx) * push
      speed[c.b] += (.25 - bz) * push
      speed[c.t] += (.25 + bz) * push
      const mix = share * c.inverseVolume
      c.jetX += mx * mix
      c.jetZ += mz * mix
      fresh[k] += share * dose
      foam[k] = min(1, foam[k] + 2.34 * share * dose)
    }
  }

  function update(tick, bodies, steps, submitNext = false) {
    cascade.advance(tick, level, strike, bodies, steps, true)
    const fluid = cascade.fluid
    const prediction = fluid?.poolResult
    // Land the returning crown and rain on the same water tick as the
    // waterfall. A slow display can span several different receivers.
    creek.entryStep?.(tick * dt, strike)
    // The atlas stores the full reference velocity. Scale the throughflow,
    // never the impulse from an actual arrival. Predict with the next tick's
    // factor so a late GPU result and a local solve see the same current.
    const fraction = flowFraction(tick * dt)
    const forecast = flowFraction((tick + 1) * dt)
    if (prediction) {
      poolStats.applied++
      poolStats.cells += cells.length
    }
    let net = 0
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i]
      const { k, l, r, b, t } = c
      // Impacts write speed, bubbles and jet velocity, never height.
      // Only the four side neighbours can read a newly changed value.
      if (prediction && !(dirty[k] | dirty[l] | dirty[r] | dirty[b] | dirty[t])) {
        next[k] = prediction[3 * i]
        film[k] = prediction[3 * i + 1]
        air[k] = prediction[3 * i + 2]
        net += next[k]
        continue
      }
      if (prediction) poolStats.corrected++
      // Nine-point pressure stencil suppresses square wavefronts.
      // Viscosity is proportional to velocity curvature, so short
      // creases die away first while longer rings can reach the bank.
      const plus = height[l] + height[r] + height[b] + height[t] - 4 * height[k]
      const cross = height[c.bl] + height[c.br] + height[c.tl] + height[c.tr] - 4 * height[k]
      const viscous = speed[l] + speed[r] + speed[b] + speed[t] - 4 * speed[k]
      next[k] = speed[k] * c.drag + (4 * plus + cross) * c.gain + .016 * viscous
      net += next[k]
      // Transport both populations with the local jet and the creek.
      // Limit travel to reserve the rest of the stencil for diffusion.
      const vx = c.vx * fraction + c.jetX, vz = c.vz * fraction + c.jetZ
      const travel = min(dt * ppm, .68 / (abs(vx) + abs(vz)))
      const ax = abs(vx) * travel, az = abs(vz) * travel
      const fromX = vx < 0 ? r : l, fromZ = vz < 0 ? t : b
      const mix = foam[l] + foam[r] + foam[b] + foam[t] - 4 * foam[k]
      film[k] = survival * (foam[k] + ax * (foam[fromX] - foam[k]) + az * (foam[fromZ] - foam[k]) + .024 * mix)
      const spread = fresh[l] + fresh[r] + fresh[b] + fresh[t] - 4 * fresh[k]
      air[k] = vent * (fresh[k] + ax * (fresh[fromX] - fresh[k]) + az * (fresh[fromZ] - fresh[k]) + .054 * spread)
    }
    returning.advance(next)
    // Remove the mean velocity introduced by spatially varying drag
    // and phase speed. Ripples redistribute the surveyed volume.
    const bias = net / cells.length
    // A busy slot cannot accept a prediction. Skip packing the six inputs
    // per cell and let solve() prepare the same pressure graph on demand.
    const submit = (steps === 1 || submitNext) && fluid?.canPredict(submitNext)
    if (submit) poolData ??= preparePool()
    const input = submit && poolData.input
    // Include the zero deviation of non-moving neighbours. Bound the
    // actual Float32 solve on the final tick, before atlas quantization.
    let low = 0, high = 0
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i]
      const { k, offset, l, r, b, t } = c
      speed[k] = next[k] - bias
      c.rise = speed[k] / dt
      height[k] += speed[k]
      foam[k] = film[k]
      fresh[k] = air[k]
      // Downward pressure holds air under the core. The shoulders
      // rise as the jet shifts and releases the pockets. Smooth only
      // the lift, keeping gas expansion out of the wave Laplacian.
      const q = .56 * air[k] + .11 * (air[l] + air[r] + air[b] + air[t])
      surface[k] = height[k] + min(.127, .52 * column[k]) * q / (halfLift + q + confinement * c.pressure)
      c.pressure *= pressureDecay
      c.downFlux *= pressureDecay
      c.jetX *= jetDrag
      c.jetZ *= jetDrag
      if (input) {
        input[6 * i] = height[k]
        input[6 * i + 1] = speed[k]
        input[6 * i + 2] = foam[k]
        input[6 * i + 3] = fresh[k]
        input[6 * i + 4] = c.vx * forecast + c.jetX
        input[6 * i + 5] = c.vz * forecast + c.jetZ
      }
      if (steps === 1) {
        low = min(low, surface[k])
        high = max(high, surface[k])
        pack(k, offset)
      }
    }
    if (steps === 1) {
      // A zero surface would defer to the outside tide. Fail open for
      // that case or a non-finite/out-of-range solution.
      const valid = low > -falls.y && high < 1
      sectionRange.min = valid ? low - sectionPad : -Infinity
      sectionRange.max = valid ? high + sectionPad : Infinity
    }
    if (submit) {
      dirty.fill(0)
      fluid.predict(tick + 1, poolData, submitNext)
    }
    // Give live contact foam the actual waterline before the next tick
    // replaces it. The last tick still belongs to the normal draw step.
    if (steps > 1) for (const step of creek.foamSteps) step(cascade)
  }
  function publish() {
    // Upload contiguous rows without the unused atlas columns between them.
    for (let j = 0; j < rows; j++) patch.set(lines[j], 4 * columns * j)
    markAtlas(atlas, left, top + bottom, columns, rows, patch)
    for (let j = 0; j < airHeight; j++) {
      const row = plumeRows[j]
      for (let i = 0; i < airWidth; i++) {
        const k = 2 * ((zAir + j) * w + xAir + i)
        const q = filtered(fresh, k)
        // Submerged air can still scatter light where a strong jet
        // presses it down. Only the released fraction raises the film.
        const lift = filtered(surface, k) - filtered(height, k)
        row[4 * i + 2] = Math.round(255 * q / (halfLift + q))
        row[4 * i + 3] = Math.round(255 * clamp(lift / .127))
      }
      plume.set(row, 4 * airWidth * j)
    }
    markAtlas(atlas, w + xAir, top + zAir, airWidth, airHeight, plume)
  }
  let outstanding, missed = 0, retryAt = -Infinity
  let previousRange = Infinity, previousTick, lastInside
  function reset() {
    outstanding?.cancel()
    missed = 0
    retryAt = -Infinity
    previousRange = Infinity
    previousTick = lastInside = undefined
    cascade.reset()
    returning.reset()
    creek.foamSteps.clear()
    creek.plume.publish(false)
    if (last === undefined) return
    for (const c of cells) {
      const { k, offset } = c
      c.jetX = c.jetZ = c.pressure = c.rise = c.downFlux = 0
      height[k] = speed[k] = foam[k] = fresh[k] = surface[k] = 0
      pack(k, offset)
    }
    sectionRange.min = -sectionPad
    sectionRange.max = sectionPad
    last = undefined
    publish()
  }
  function flush() {
    outstanding?.finish()
  }

  // At 30 Hz a second water tick is due before the next draw. Its
  // pressure and pool work can overlap the independent coastal grids.
  // The caller joins only after those grids have started. Keep the
  // original pose and sweep fraction until the second tick commits.
  function finishFrame(tick, bodies, result) {
    let timer
    const { stats } = cascade.fluid
    const previous = stats.applied
    const { promise, resolve, reject } = Promise.withResolvers()
    const job = outstanding = {
      finish() {
        if (outstanding !== job) return
        clearTimeout(timer)
        outstanding = null
        try {
          update(tick, bodies, 1)
          last = tick
          publish()
          // A saturated GPU can miss an entire sequence of mid-frame
          // deadlines. Keep the normal prediction going, but stop
          // spending extra time waiting for a second one on every draw.
          if (stats.applied > previous) missed = 0
          else if (++missed >= 3) {
            retryAt = tick + 2 * rate
            missed = 0
          }
          resolve(true)
        } catch (error) {
          reject(error)
        }
      },
      cancel() {
        clearTimeout(timer)
        outstanding = null
        resolve(false)
      },
    }
    result.then(job.finish, job.finish)
    timer = setTimeout(job.finish, cascade.fluid.waitMs)
    return promise
  }

  function advance(t, player, overlap = false, eye = player) {
    flush()
    if (!player) return
    const tick = floor(t / dt + 1e-6)
    // A seek invalidates the archive as well as the live pressure forecast.
    // Normal slow frames can be longer than the eight-tick startup history.
    if (tick < previousTick || tick - previousTick > maxLiveTicks) reset()
    // Free Look can wake the falls, but only the traveler displaces water.
    const bodyRange = Math.hypot(player.x - pool.x, player.z - pool.z)
    const range = eye === player ? bodyRange : min(bodyRange, Math.hypot(eye.x - pool.x, eye.z - pool.z))
    const closing = previousRange - range
    const elapsed = tick - previousTick
    previousRange = range
    previousTick = tick
    if (range <= startRange) lastInside = tick
    // Coast briefly across the edge to avoid restarting on every footstep.
    // Never keep a full solve running for someone standing outside the bend.
    else if (lastInside === undefined || tick - lastInside > maxLiveTicks || range > stopRange) {
      if (last !== undefined) reset()
      // Spread the 153 survey rows over an inbound walk. Even at a run
      // there are at least 40 water ticks in this band. Cap work per draw.
      if (closing > 0 && elapsed > 0 && range < 18.5) {
        // Seed from the crossing of the band, independent of whether a
        // draw spanned one or two water ticks.
        const lead = floor(elapsed * min(1, (18.5 - range) / closing) + 1e-6)
        cascade.prepare(tick - warmTicks + 1, min(12, 5 * elapsed), level, lead)
      }
      return
    }
    if (tick === last) return
    // When several draws fall behind, keep the end-of-frame prediction but
    // remove the optional mid-frame readback wait. Resume it after a second
    // without another large backlog. All intermediate ticks still run.
    if (tick - last > warmTicks) retryAt = max(retryAt, tick + rate)
    const split = overlap && cascade.fluid?.onGPU && tick >= retryAt && tick - last >= 2
    last ??= tick - warmTicks
    const near = player.x > 12 && player.x < falls.x + 1.2 && abs(player.z - falls.z) < 2.4
    const bodies = fallsObstacles(player, near ? creek.contactPose?.(player, t) : null)
    while (last < tick) {
      const submit = split && last === tick - 2
      update(last + 1, bodies, tick - last, submit)
      last++
      if (submit && cascade.fluid.pending) return finishFrame(tick, bodies, cascade.fluid.pending)
    }
    publish()
  }
  // A fully surveyed, unblended stencil is a convex combination of
  // resting heights plus deviations within sectionRange. Exclude holes,
  // the lip override and upper shelf. Leave a micron for interpolation
  // and the final base + (surface - base) rounding at island scales.
  function sectionRest(x, z) {
    if (z < 17.5 || !inside(x, z) || lip(x, z)) return NaN
    const a = (x - x0) * ppm - .5, b = (z - z0) * ppm - .5
    const i = floor(a) + w * floor(b)
    const l = rest[i], r = rest[i + 1], s = rest[i + w], t = rest[i + w + 1]
    if (!(min(l, r, s, t) > 0 && Math.max(l, r, s, t) <= falls.y)) return NaN
    return interpolate(l, r, s, t, a - floor(a), b - floor(b))
  }
  function level(x, z, base, time) {
    if (x > 17.1) {
      const site = creekAt(x, z)
      if (!site || site.bank >= .18) return base
      const supply = flowFraction(time ?? (previousTick ?? 0) * dt)
      return site.level - stageDrop(site.level, supply) + supply * site.lift
    }
    if (!inside(x, z)) return base
    const a = (x - x0) * ppm - .5, b = (z - z0) * ppm - .5
    const i = floor(a) + w * floor(b), u = a - floor(a), v = b - floor(b)
    let y = interpolate(rest[i] + surface[i], rest[i + 1] + surface[i + 1],
      rest[i + w] + surface[i + w], rest[i + w + 1] + surface[i + w + 1], u, v)
    if (!y) return base
    // Keep the two water levels separate even within one filter footprint.
    const run = x - falls.x
    // Keep both gradient taps on the straight release grade. Beyond
    // the drawdown, ease into the oblique section of the new bend.
    if (run >= 0 && run < .95 && abs(z - falls.z) < 1) {
      const discharge = flowFraction(time ?? (previousTick ?? 0) * dt)
      const grade = falls.y + falls.drop + .058 * run + brinkLift(run, discharge)
      y = grade + (y - grade) * smooth(.72, .95, run)
    } else if (lip(x, z)) y = falls.y
    return base + (y - base) * smooth(16.4, 17.5, z)
  }
  // The published current map is the steady survey (also used by wakes).
  // Let visible pockets drift with the same short-lived impact momentum
  // as the pool film without repacking it. Fade to zero at a dry neighbour.
  function jetDrift(x, z, out, submerged = false, nearBed = submerged) {
    if (!inside(x, z)) return false
    const k = pixel(x, z), c = wet[k]
    if (!c) return false
    const a = (x - x0) * ppm - .5, b = (z - z0) * ppm - .5
    const i = floor(a) + w * floor(b), u = a - floor(a), v = b - floor(b)
    const l = wet[i], r = wet[i + 1], s = wet[i + w], t = wet[i + w + 1]
    const lx = l?.jetX ?? 0, rx = r?.jetX ?? 0, sx = s?.jetX ?? 0, tx = t?.jetX ?? 0
    const lz = l?.jetZ ?? 0, rz = r?.jetZ ?? 0, sz = s?.jetZ ?? 0, tz = t?.jetZ ?? 0
    out.x = interpolate(lx, rx, sx, tx, u, v)
    out.z = interpolate(lz, rz, sz, tz, u, v)
    if (submerged) {
      // Use the same footprint on either side of the turning flow.
      out.downFlux = interpolate(l?.downFlux ?? 0, r?.downFlux ?? 0, s?.downFlux ?? 0, t?.downFlux ?? 0, u, v)
      out.updraft = interpolate(l?.updraft ?? 0, r?.updraft ?? 0, s?.updraft ?? 0, t?.updraft ?? 0, u, v)
      // Interpolate from the occupied cell outwards. No diagonal
      // contribution can slip between two faces of a dry shelf.
      out.bedX = out.bedZ = 0
      if (!nearBed || column[k] < minBedDepth) return true
      const dx = u < .5 ? 1 : -1, dz = v < .5 ? w : -w
      const sideX = column[k + dx] >= minBedDepth && wet[k + dx]
      const sideZ = column[k + dz] >= minBedDepth && wet[k + dz]
      const corner = sideX && sideZ && wet[k + dx + dz]
      const fx = min(u, 1 - u), fz = min(v, 1 - v)
      out.bedX = interpolate(c.bedX, sideX?.bedX ?? 0, sideZ?.bedX ?? 0, corner?.bedX ?? 0, fx, fz)
      out.bedZ = interpolate(c.bedZ, sideX?.bedZ ?? 0, sideZ?.bedZ ?? 0, corner?.bedZ ?? 0, fx, fz)
      return true
    }
    // Half the local curl turns the satellite caps with the swirl.
    out.spin = .5 * ppm * ((rz - lz) * (1 - v) + (tz - sz) * v -
      (sx - lx) * (1 - u) - (tx - rx) * u)
    return true
  }
  function boil(x, z) {
    if (!inside(x, z)) return 0
    const a = (x - x0) * ppm - .5, b = (z - z0) * ppm - .5
    const i = floor(a) + w * floor(b)
    const q = interpolate(fresh[i], fresh[i + 1], fresh[i + w], fresh[i + w + 1], a - floor(a), b - floor(b))
    return q / (halfLift + q)
  }
  function splash(x, z, power, entry) {
    if (x > 17.1) return
    if (x >= falls.x) return cascade.disturb(x, z, power)
    if (x < x0 || z < z0 || z >= z0 + h * dx) return
    const i = pixel(x, z)
    if (rest[i] !== falls.y || column[i] < .02) return
    const impulse = min(1, power) * .003
    if (entry) {
      // A low throw can miss the ledge and enter the pool directly.
      // Use its single entry pulse and the same tangential velocity and
      // cavity closure as the crown, without also firing the radial kick.
      const mass = impulse / max(.1, entry.speed)
      strike(x, z, impulse, .4, entry.closure, mass * entry.tx, mass * entry.tz)
      return
    }
    for (const j of [i - 1, i + 1, i - w, i + w])
      if (column[j] > .008 && rest[j] === falls.y) {
        if (dirty) dirty[i] = dirty[j] = 1
        speed[j] += impulse
        speed[i] -= impulse
      }
  }
  function inPool(x, z) {
    return inside(x, z) && !!wet[pixel(x, z)]
  }
  function poolCell(x, z) {
    return inside(x, z) && wet[pixel(x, z)]
  }
  function poolBed(x, z) {
    if (!inPool(x, z)) return Infinity
    const a = (x - x0) * ppm - .5, b = (z - z0) * ppm - .5
    const i = floor(a) + w * floor(b)
    return falls.y - interpolate(column[i], column[i + 1], column[i + w], column[i + w + 1], a - floor(a), b - floor(b))
  }
  const creek = { advance, reset, flush, level, boil, jetDrift, inPool, sectionRest, sectionRange, splash, cascade, poolStats,
    poolCell, poolBed, plume: plungeVolume(atlas, w, top + h / 2),
    contactPose: null, entryStep: null, foamSteps: new Set() }
  return creek
}

// Height is unsigned in eighths of a millimetre. Blue holds the signed
// resting column for refracted light and wake propagation, alpha holds film.
export const creekGLSL = `
${brinkGLSL}
bool inCreekChart(vec2 p){
 return p.y>16.4 && p.y<${z0 + h * dx - dx} && p.x>${x0 + dx} && p.x<${x0 + w * dx - dx};
}
vec2 creekTexel(vec2 p){
 return (p-vec2(${x0}.,${z0}.))*${ppm}+vec2(0.,${top}.);
}
vec4 creekCell(vec2 p){
 return textureLod(poolMap,creekTexel(p)/vec2(textureSize(poolMap,0)),0.);
}
float brinkLevel(float x,bool upper){
 return ${falls.y}+(upper?${falls.drop}+.058*(x-${falls.x})+brinkLift(x-${falls.x}):0.);
}
float creekHeight(vec4 cell,vec2 p){
 float h=dot(cell.rg,vec2(65280.,255.))/8192.;
 float run=p.x-${falls.x};
 if(run>-.2 && run<.95 && abs(p.y-${falls.z}.)<1.)
   h=mix(brinkLevel(p.x,run>=0.),h,smoothstep(.72,.95,run));
 return h;
}
// The two levels do not form one tilted surface. Continue the centre's
// local grade only for a tap across the drop. Keep the other taps intact,
// including pressure waves and transverse slopes on the pool side.
float brinkTap(vec2 p,float x,float height){
 bool upper=p.x>=${falls.x};
 if(upper!=(x>=${falls.x}) && abs(p.y-${falls.z}.)<1.)return brinkLevel(x,upper);
 return height;
}
vec4 creekCurrent(vec2 p){
 vec2 at=(p-vec2(${x0}.,${z0}.))*${ppm / 2}+.25;
 float release=0.;
 // Never filter a feeder sample with the pool. On approach, continue
 // the survey's quadratic easing from the first clean column to the
 // launch velocity. Filter air and lift only on their own side too.
 if(at.x>${feederFlow - 1} && at.x<${feederFlow} && abs(p.y-${falls.z}.)<1.){
   if(p.x<${falls.x})at.x=${feederFlow - 1};
   else{
     float u=(at.x-${brinkFlow})/${feederFlow - brinkFlow};
     release=1.-u*u;
     at.x=${feederFlow};
   }
 }
 vec4 cell=textureLod(poolMap,(at+vec2(${w}.,${top}.))/vec2(textureSize(poolMap,0)),0.);
 vec2 velocity=(cell.rg*255.-128.)/80.;
 return vec4(mix(velocity,vec2(-${falls.speed},0.),release),cell.ba);
}
vec2 creekFlow(vec2 p){
 return creekCurrent(p).xy;
}
`
