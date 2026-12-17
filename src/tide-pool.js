// A world-anchored shallow-water solve on the west side of the cove.
// The open sea is a boundary condition. There is no tide forcing inside
// the basin, so water must enter and leave through the actual geometry.
import * as T from 'three'
import { clamp, land, smooth } from './coast.js'
import { cachedSample, seaLevel, tide, breakerStrength } from './surf.js'
import { FoamTrails } from './foam-trails.js'
import { ShallowWater } from './shallow-water.js'

import { poolBounds } from './wave-layout.js'

const { min, max, abs, sqrt } = Math
export function poolWeight(x, z, bounds = poolBounds) {
  const { left, south, width, span, outer, feather } = bounds
  const dx = x - left,
    dz = z - south
  if (dx <= 0 || dz <= 0 || dx >= width || dz >= span) return 0
  if (bounds !== poolBounds) {
    const u = (x + 1.57) / 2.08,
      v = (z - 0.64 + 0.096 * u - 0.12 * Math.sin(4.5 * u)) / 1.45
    return 1 - smooth(0.29, 1, u * u + v * v)
  }
  const mx = min(dx, width - dx),
    mz = min(dz, span - dz)
  const bend = 0.8 + 0.14 * Math.cos(1.96 * x + 1.53 * z) + 0.08 * Math.sin(2.53 * z - 0.62 * x)
  return smooth(outer, feather + 0.45, mx * bend) * smooth(outer, feather + 0.31, mz * bend)
}

export class TidePool {
  constructor(profile, compact, bounds = poolBounds) {
    this.bounds = bounds
    this.porous = bounds !== poolBounds
    const { left, south, width, span } = bounds
    const ppm = compact ? 8 : 32 / 3
    const w = (this.w = Math.round(width * ppm)),
      h = (this.h = Math.round(span * ppm))
    const dx = (this.dx = width / w)
    this.dt = 1 / (compact ? 90 : 120)
    const model = (this.model = new ShallowWater(w, h, dx)),
      n = model.n
    this.trails = new FoamTrails(w, h, dx, compact)
    this.bytes = new Uint8Array(3 * w * 4 * h * 4)
    this.texture = new T.DataTexture(this.bytes, 3 * w, 4 * h)
    this.texture.minFilter = this.texture.magFilter = T.LinearFilter
    this.waterline = new Float32Array(n)
    this.stride = compact ? 3 : 4
    this.base = new Float32Array(n)
    this.weight = new Float32Array(n)
    this.permeability = this.porous ? new Float32Array(n) : null
    this.curl = new Float32Array(n)
    this.shear = new Float32Array(n)
    this.front = new Float32Array(n)
    this.breaker = { time: -Infinity, x: 0, z: 0, power: 0, nx: 0, nz: 1 }
    this.strikes = []
    this.strikeHistory = []
    this.axes = [
      [w, 0, 1],
      [1, 1, 0],
      [w + 1, Math.SQRT1_2, Math.SQRT1_2],
      [w - 1, -Math.SQRT1_2, Math.SQRT1_2],
    ]
    this.previousDepth = new Float32Array(n)
    this.mouth = []
    this.rock = []
    for (let i = 0; i < n; i++) {
      const x = left + ((i % w) + 0.5) * dx,
        z = south + (Math.floor(i / w) + 0.5) * dx
      const y = (this.base[i] = land(x, z))
      // Narrow, meandering tracks of compacted wet sand drain more
      // slowly than loose grains between them. Change infiltration only.
      if (this.porous) {
        const track = x + 0.16 * z + 0.057 * Math.sin(4.3 * z + 2.7 * x)
        const slit = Math.sin(11.7 * track) + 0.51 * Math.sin(18.3 * track - 1.7 * z)
        this.permeability[i] = smooth(-0.77, 0.9, slit)
      }
      const stone = profile.at(x, z)
      // Exposed ledges can be overtopped. High scan columns are walls.
      const top = stone && stone[0] < 0.38 ? max(y, stone[1]) : y
      model.bed[i] = top > 0.36 && top > y + 0.012 ? 1 : top
      if (top > y + 0.012) this.rock.push(i)
      const weight = (this.weight[i] = poolWeight(x, z, this.bounds))
      if (weight < 1 && top < 0.36)
        this.mouth.push({
          i,
          x,
          z,
          coeff: cachedSample(x, z),
          angle: this.porous ? -0.16 + 0.23 * Math.sin(2.7 * x + 0.72 * z) : 0.12,
          relax: 1 - Math.exp(-this.dt * (this.porous ? 12 : 19) * (1 - weight) ** 2),
          factor: sqrt(9.81 / max(0.13, -top)),
          flank: this.porous ? smooth(-0.16, -0.025, top) : 0,
        })
    }
    // Extend the wet edge under stone only for mesh interpolation. This
    // prevents a wall above the waterline from becoming a spike in the sea.
    // Each wall reads at most three fixed neighbours. Cache the distance
    // denominators once, preserving the order and precision of the solve.
    this.neighbors = new Int32Array(3 * this.rock.length).fill(-1)
    this.distance = new Float64Array(this.neighbors.length)
    for (let k = 0; k < this.rock.length; k++) {
      const i = this.rock[k]
      const near = []
      for (let b = -3; b <= 3; b++)
        for (let a = -3; a <= 3; a++) {
          const j = i + a + b * w
          if (j < 0 || j >= n || abs((j % w) - (i % w)) > 3 || a * a + b * b > 10) continue
          if (model.bed[j] <= this.base[j] + 0.012) near.push([j, a * a + b * b])
        }
      near.sort((a, b) => a[1] - b[1])
      for (let j = 0; j < min(3, near.length); j++) {
        this.neighbors[3 * k + j] = near[j][0]
        this.distance[3 * k + j] = 0.55 + near[j][1]
      }
    }
    this.stats = { steps: 0, exchange: 0, skipped: 0, addedFoam: 0, impacts: 0, infiltrated: 0 }
    this.reset()
  }
  reset() {
    this.time = null
    this.model.reset(0)
    this.trails.reset()
    this.curl.fill(0)
    this.shear.fill(0)
    this.front.fill(0)
    this.strikes.length = this.strikeHistory.length = 0
    this.breaker.time = -Infinity
    this.breaker.power = 0
    this.previousDepth.set(this.model.depth)
    this.waterline.fill(0)
    for (const key of Object.keys(this.stats)) this.stats[key] = 0
  }
  dispose() {
    this.texture.dispose()
  }
  index(x, z) {
    const { left, south } = this.bounds
    const a = Math.floor((x - left) / this.dx),
      b = Math.floor((z - south) / this.dx)
    return a >= 0 && a < this.w && b >= 0 && b < this.h ? b * this.w + a : -1
  }
  sample(field, x, z) {
    const { left, south } = this.bounds
    const a = clamp((x - left) / this.dx - 0.5, 0, this.w - 1.00001),
      b = clamp((z - south) / this.dx - 0.5, 0, this.h - 1.00001)
    const i = (a | 0) + (b | 0) * this.w,
      u = a - (a | 0),
      v = b - (b | 0),
      j = i + this.w
    return (
      (1 - v) * (field[i] * (1 - u) + field[i + 1] * u) + v * (field[j] * (1 - u) + field[j + 1] * u)
    )
  }
  level(x, z, t) {
    const a = poolWeight(x, z, this.bounds)
    if (!a || this.time === null) return tide(x, z, t)
    const h = this.sample(this.waterline, x, z)
    return a === 1 ? h : h * a + (1 - a) * tide(x, z, t)
  }
  // Add a radial momentum impulse and bubbles only to occupied cells.
  splash(x, z, strength, spray = false) {
    const { left, south } = this.bounds
    const i = this.index(x, z)
    if (i < 0) return
    const { depth, u, v, c } = this.model
    if (spray) {
      if (depth[i] > 0.002) c[i] += min(0.4, strength * 0.39) * (1 - c[i])
      return
    }
    const r = Math.ceil(0.32 / this.dx)
    for (let b = -r; b <= r; b++)
      for (let a = -r; a <= r; a++) {
        const j = i + a + b * this.w
        if (j < 0 || j >= c.length || abs((j % this.w) - (i % this.w)) > r || depth[j] < 0.005) continue
        const xx = left + ((j % this.w) + 0.5) * this.dx - x,
          zz = south + (Math.floor(j / this.w) + 0.5) * this.dx - z
        const power = strength * Math.exp(-(xx * xx + zz * zz) / 0.022)
        u[j] += 3.25 * power * xx
        v[j] += 3.25 * power * zz
        c[j] += min(0.8, 0.69 * power) * (1 - c[j])
      }
    this.stats.impacts++
  }
  boundary(time) {
    const { bed, depth, u, v, c } = this.model
    const info = { swell: 0, rate: 0 }
    let exchange = 0
    const batch = this.bulkWaves?.(time)
    let k = 0
    for (const a of this.mouth) {
      const { i, coeff, relax, factor, flank } = a
      const eta = batch ? batch[k++] : coeff ? seaLevel(coeff, time, info) : tide(a.x, a.z, time)
      if (batch) {
        info.rate = batch[k++]
        info.swell = batch[k++]
      }
      // Incoming crests can replenish even a thin film. Backwash on
      // porous banks has to drain outward or infiltrate the sand.
      const target = max(0, eta - bed[i]),
        old = depth[i]
      // Let large bores enter through the wet mouth. Forcing the same
      // elevation on the sandy flanks keeps feeding a detached crest.
      const feed = flank ? 1 - 0.94 * flank * smooth(0.075, 0.2, info.swell) : 1
      const drain = this.porous ? 1 - (0.92 - 0.77 * smooth(0.026, 0.13, old)) * this.weight[i] : 1
      const dh = (target - old) * relax * (target < old ? drain : feed)
      const d = (depth[i] = old + dh)
      exchange += dh
      if (d < 1e-6) {
        u[i] = v[i] = c[i] = 0
        continue
      }
      // Transfer some of the falling face's head to forward motion at
      // the wet mouth. The interior solver handles the climb and reversal.
      const air = breakerStrength(info.swell, info.rate, target, bed[i])
      const uprush = this.porous && air
        ? 0.58 * (1 - flank) * air * sqrt(9.81 * max(0, info.swell))
        : 0
      const incoming = clamp(
        (eta - flank * max(0, bed[i])) * factor + 0.22 * info.rate + uprush,
        -1.28,
        1.55 - 0.55 * flank,
      )
      // Drive only the outer sponge. Preserve outgoing flow on the
      // inside of it so that backwash can join the next breaker.
      const blend = (relax * feed * target) / d
      // Oblique uprush enters the two sides of the sandy gully at different speeds.
      const angle = a.angle
      u[i] += (angle * incoming - u[i]) * blend
      v[i] += (incoming - v[i]) * blend
      c[i] += (0.9 * air - c[i]) * blend
    }
    this.stats.exchange += exchange * this.dx * this.dx
  }
  // Generate at compressing, fast, shallow fronts and shear layers.
  // The concentration then travels with the solver's conserved face flux.
  recordStrike(i, power, nx, nz, rise) {
    const { strikes, w, dx, bounds, time } = this
    const x = bounds.left + ((i % w) + 0.5) * dx
    const z = bounds.south + (Math.floor(i / w) + 0.5) * dx
    // Suppress neighbours along a single seam before retaining the four
    // strongest independent impacts. A spent seam must not emit again.
    let slot = -1
    for (let j = 0; j < strikes.length; j++) {
      const hit = strikes[j]
      if ((x - hit.x) ** 2 + (z - hit.z) ** 2 < 0.38) {
        if (power <= hit.power) return
        slot = j
        break
      }
    }
    if (slot < 0 && strikes.length === 4) {
      slot = 0
      for (let j = 1; j < 4; j++) if (strikes[j].power < strikes[slot].power) slot = j
      if (power <= strikes[slot].power) return
    }
    strikes[slot < 0 ? strikes.length : slot] = { x, z, nx, nz, power, time, rise }
  }
  whitewater(dt) {
    const { u, v, depth, c, n, w } = this.model
    const k = 0.5 / this.dx,
      decay = Math.exp(-dt * 0.81),
      drain = Math.exp(-dt / 0.1)
    const { front, previousDepth, weight, breaker } = this
    this.strikes.length = 0
    for (let i = w + 1; i < n - w - 1; i++) {
      if (i % w === 0 || i % w === w - 1) continue
      const d = depth[i]
      if (d < 0.002) {
        c[i] = this.shear[i] = this.curl[i] = front[i] = 0
        continue
      }
      // A returning sheet can meet the next wave at nearly zero centre
      // speed. Mark a rising fold only between wet, opposing flows. This
      // measurement leaves the solved momentum and tracer untouched.
      let fold = 0
      const rise = (d - previousDepth[i]) / dt
      if (rise > 0.015 && d > 0.01 && previousDepth[i] > 0.01 && weight[i] === 1) {
        let squeeze = 0.1,
          nx = 0,
          nz = 0
        for (let axis = 0; axis < 4; axis++) {
          const [step, ax, az] = this.axes[axis]
          const l = i - step,
            r = i + step
          const closing = min(u[l] * ax + v[l] * az, -u[r] * ax - v[r] * az)
          if (closing <= squeeze || min(depth[l], depth[r]) <= 0.01 || min(weight[l], weight[r]) < 1)
            continue
          // Do not mistake tangential shear or solid corners for head-on flow.
          if (abs((u[l] - u[r]) * az - (v[l] - v[r]) * ax) > 3 * closing) continue
          if (axis > 1 && min(depth[i - 1], depth[i + 1], depth[i - w], depth[i + w]) <= 0.01) continue
          squeeze = closing
          // The stencil picks a pair of cells. Their actual relative
          // velocity gives a continuous spray direction between axes.
          const vx = u[l] - u[r],
            vz = v[l] - v[r],
            norm = 1 / sqrt(vx * vx + vz * vz)
          nx = vx * norm
          nz = vz * norm
        }
        fold = 0.65 * smooth(0.1, 0.32, squeeze) * smooth(0.015, 0.16, rise) * smooth(0.01, 0.035, d)
        if (fold > 0.18) this.recordStrike(i, fold / 0.65, nx, nz, rise)
      }
      front[i] = d > 0.01 ? max(fold, front[i] * drain) : 0
      const curl = (v[i + 1] - v[i - 1] - u[i + w] + u[i - w]) * k
      const closing = (u[i - 1] - u[i + 1] + v[i - w] - v[i + w]) * k
      this.curl[i] = curl
      const speed = sqrt(u[i] * u[i] + v[i] * v[i])
      const turbulence =
        smooth(0.12, 0.82, speed) *
        smooth(0.002, 0.045, d) *
        clamp(0.29 * max(0, closing) + 0.106 * abs(curl) + (0.46 * speed) / sqrt(9.81 * d) - 0.17)
      const shear = (this.shear[i] = max(turbulence, this.shear[i] * max(0, 1 - dt * 3.85)))
      const amount = (1 - c[i]) * min(1, dt * (2.23 * turbulence + 0.57 * shear))
      c[i] = c[i] * decay + amount
      this.stats.addedFoam += amount * d * this.dx * this.dx
    }
    // Spray consumes a half-open time interval per display frame. Retain
    // all four possible 30 Hz samples in its 125 ms catch-up window.
    const history = this.strikeHistory
    while (history.length && history[0].time <= this.time - 0.125) history.shift()
    if (this.strikes.length) {
      this.strikes.sort((a, b) => b.power - a.power)
      Object.assign(breaker, this.strikes[0])
      history.push(...this.strikes)
      if (history.length > 16) history.splice(0, history.length - 16)
    }
    previousDepth.set(depth)
  }
  resolve() {
    const { depth, bed, c, n } = this.model
    const { waterline: h, bytes } = this
    for (let i = 0; i < n; i++) {
      // A dry cell places the water mesh a little below the sand.
      const dry = 1 - smooth(0.0004, 0.004, depth[i])
      h[i] = bed[i] + depth[i] - dry * ((this.porous ? 0.012 : 0.025) + max(0, bed[i] - this.base[i]))
    }
    for (let j = 0; j < this.rock.length; j++) {
      const i = this.rock[j]
      if (depth[i] > 0.004) continue
      let sum = 0,
        weight = 0
      for (let at = 3 * j; at < 3 * j + 3; at++) {
        const k = this.neighbors[at]
        if (k === -1) break
        const q = smooth(0.0003, 0.01, depth[k]) / this.distance[at]
        sum += q * h[k]
        weight += q
      }
      // Never join a wet neighbor to the buried base of a steep ledge.
      // Virtual heights inside stone cannot cross its top.
      h[i] = min(bed[i] - 0.001, weight > 0 ? sum / weight : Math.min(bed[i] - 0.014, 0.032))
    }
    for (let i = 0, row = 0; i < n; i += this.w, row += 12 * this.w) {
      for (let x = 0; x < this.w; x++) {
        const at = i + x
        const q = clamp(Math.round(32768 + 32768 * h[at]), 0, 65535)
        const j = row + 4 * x
        bytes[j] = q >> 8
        bytes[j + 1] = q & 255
        bytes[j + 2] = Math.round(255 * c[at])
        bytes[j + 3] = Math.round(255 * max(this.shear[at], this.front[at]))
      }
    }
    this.trails.paint(bytes)
    this.texture.needsUpdate = true
  }
  advance(t) {
    if (this.time !== null && t < this.time - 1e-6) this.reset()
    if (this.time === null) this.time = t - this.dt
    const { dt, model } = this
    if (t - this.time > 0.205) {
      this.stats.skipped += t - this.time - 0.2
      this.time = t - 0.2
    }
    let count = 0
    while (this.time + dt <= t + 1e-7) {
      this.time += dt
      this.boundary(this.time)
      model.advance(dt)
      if (this.porous) {
        // A small downward seep through permeable sand. Removing water
        // at its local velocity leaves the remainder's velocity unchanged.
        const { depth, n } = model
        let infiltrated = 0
        for (let k = 0; k < n; k++) {
          const d = depth[k]
          if (d <= 0) continue
          const sheet = 1 - smooth(0.004, 0.036, d)
          const rate = 0.0017 + sheet * (0.0048 * this.permeability[k] - 0.00136)
          const seep = min(d, dt * rate * this.weight[k])
          depth[k] -= seep
          infiltrated += seep
        }
        this.stats.infiltrated += infiltrated * this.dx * this.dx
      }
      if (model.stats.steps % this.stride === 0) this.whitewater(1 / 30)
      if (model.stats.steps % 2 === 0) this.trails.advance(this, 2 * dt)
      count++
    }
    if (count) {
      this.stats.steps += count
      this.resolve()
    }
    return count > 0
  }
}
