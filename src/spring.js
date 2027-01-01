import { flowFraction } from './rain-cycle.js'
import { discharge } from './jungle-creek.js'
import { channelBounds, channelWeight, head, section } from './spring-layout.js'
import { land, clamp, smooth } from './coast.js'
import { ShallowWater } from './shallow-water.js'
import { coveImpact } from './cove-impact.js'
import { impactLoad } from './rock-contact.js'
import { cachedSample, seaLevel, tide } from './surf.js'

const { max, min, exp, abs } = Math
const foamRetention = (dt, fresh) => 1 - dt * (0.78 + 0.91 * fresh)
// A depth-averaged channel driven by a spring head inland and by the same
// wave field as the sea at the open end. c is a conservative fresh fraction.
// Surface foam has a much shorter lifetime and its own backtraced transport.
export class Spring {
  constructor(profile) {
    const { width, span, dx, left, south } = (this.bounds = channelBounds)
    this.dx = dx
    const w = (this.w = width / dx),
      h = (this.h = span / dx)
    const m = (this.model = new ShallowWater(w, h, dx))
    this.dt = 1 / 40
    this.cells = []
    this.open = []
    this.inlets = []
    this.solid = new Uint8Array(m.n)
    this.weight = new Float32Array(m.n)
    this.bytes = new Uint8Array(4 * m.n)
    for (const key of ['waterline', 'foam', 'nextFoam', 'shear', 'start', 'dir'])
      this[key] = new Float32Array(m.n)
    let area = 0
    for (let i = 0; i < m.n; i++) {
      const x = left + ((i % w) + 0.5) * dx,
        z = south + (Math.floor(i / w) + 0.5) * dx
      const floor = land(x, z)
      const rest = (this.start[i] = head(z))
      const stone = profile?.at(x, z)
      m.bed[i] = stone ? max(stone[1], floor) : floor
      this.dir[i] = (section(z + 0.15) - section(z - 0.15)) / 0.3
      this.solid[i] = +(m.bed[i] > floor + 0.012)
      const mix = (this.weight[i] = channelWeight(x, z))
      // A set can wet the high end of the inlet. Every foam source must
      // pass through transport so an old patch cannot alternate buffers.
      if (z < 1.45 && mix < 1 && m.bed[i] < 0.52)
        this.open.push({ i, x, z, wave: cachedSample(x, z), k: 1 - exp(-12 * this.dt * (1 - mix)) })
      else if (floor > max(0.406, rest + 0.12)) continue
      this.cells.push(i)
      // Pass the upper reach's discharge through the last two rows.
      const column = rest - m.bed[i]
      if (i >= m.n - 2 * w && column > .02) {
        this.inlets.push({ i, column })
        area += column * dx * dx
      }
    }
    this.area = area
    this.reset()
  }
  index(x, z) {
    const a = Math.floor((x - this.bounds.left) / this.dx),
      b = Math.floor((z - this.bounds.south) / this.dx)
    return a >= 0 && b >= 0 && a < this.w && b < this.h ? a + b * this.w : -1
  }
  sample(f, x, z) {
    const a = clamp((x - this.bounds.left) / this.dx - 0.5, 0, this.w - 1.0001),
      b = clamp((z - this.bounds.south) / this.dx - 0.5, 0, this.h - 1.0001)
    const i = (a | 0) + this.w * (b | 0),
      u = a - (a | 0),
      v = b - (b | 0),
      j = i + this.w
    return (1 - v) * (f[i] + (f[i + 1] - f[i]) * u) + v * (f[j] + (f[j + 1] - f[j]) * u)
  }
  level(x, z, t, offshore) {
    const weight = channelWeight(x, z)
    if (weight <= 0) return offshore ? offshore(t) : tide(x, z, t)
    const y = this.sample(this.waterline, x, z)
    return weight >= 1 ? y : (offshore ? offshore(t) : tide(x, z, t)) * (1 - weight) + y * weight
  }
  reset() {
    this.churn?.reset()
    this.study?.reset()
    const m = this.model
    this.time = null
    this.sleepUntil = this.foamThrough = -Infinity
    this.stats = { inflow: 0, exchange: 0, skipped: 0, steps: 0 }
    this.foam.fill(0)
    this.nextFoam.fill(0)
    this.shear.fill(0)
    m.reset()
    for (let i = 0; i < m.n; i++) {
      const z = this.bounds.south + (Math.floor(i / this.w) + 0.5) * this.dx
      const d = (m.depth[i] = max(0, this.start[i] - m.bed[i]))
      if (d > 0) {
        m.c[i] = smooth(-2.4, 2.1, z)
        m.v[i] = -0.38 * smooth(-1.8, 1.5, z) * smooth(0, 0.12, d)
        m.u[i] = m.v[i] * this.dir[i]
      }
    }
    this.surface()
    this.initial = m.volume()
  }
  force(t) {
    const { model: m, dt } = this,
      { u, v, c, depth, bed } = m
    let exchange = 0
    const extra = { swell: 0, rate: 0 }
    const batch = this.bulkWaves?.(t)
    let j = 0
    for (const b of this.open) {
      const { i, x, z, wave, k } = b
      const y = batch ? batch[j++] : wave ? seaLevel(wave, t, extra) : tide(x, z, t)
      if (batch) {
        extra.rate = batch[j++]
        extra.swell = batch[j++]
      }
      const d = depth[i],
        target = max(0, y - bed[i])
      // Relax the open boundary to the ocean, exporting outgoing fresh
      // water and admitting seawater. Never inject salt up at the inlet.
      const change = k * (target - d)
      const h = (depth[i] += change)
      exchange += change
      if (h === 0) {
        u[i] = v[i] = c[i] = 0
        continue
      }
      // Only the incoming k * target metres carry ocean momentum and
      // zero freshwater. The remaining (1 - k) * d keeps its composition.
      const mix = (k * target) / h
      const surge = clamp(5.6 * extra.swell + 0.81 * extra.rate + 1.1 * y, -0.85, 1.1)
      v[i] += mix * (surge - v[i])
      u[i] += mix * (-0.12 * surge - u[i])
      c[i] *= 1 - mix
      if (target > 0.025)
        this.foam[i] = max(
          this.foam[i],
          k * 2.7 * smooth(0.018, 0.085, extra.swell) * smooth(-0.13, 0.16, extra.rate),
        )
    }
    this.stats.exchange += exchange * this.dx ** 2
    // The inland reach supplies fresh momentum and volume. Ease the
    // inflow when the tailwater backs up during a strong ocean surge.
    // Modulate the inlet, not the downstream water: a wave can still
    // reverse the mouth, and the tracer follows the actual volume added.
    const source = discharge * flowFraction(t)
    for (const { i, column } of this.inlets) {
      const d = depth[i]
      const amount = column * dt / this.area * clamp(source + 2 * (column - d), 0, .43)
      if (amount > 0) {
        c[i] = (c[i] * d + amount) / (d + amount)
        v[i] = (v[i] * d - .69 * amount) / (d + amount)
        depth[i] = d + amount
        this.stats.inflow += amount * this.dx ** 2
      }
    }
  }
  surface() {
    const { bed, depth, c } = this.model
    const { w, waterline: y, bytes } = this
    for (let i = 0; i < y.length; i++) {
      // Extend surface to the dry bank for interpolation only. Avoid the
      // wet/dry edge following the stair steps of a dry finite-volume cell.
      if (depth[i] > 0.0002) y[i] = bed[i] + depth[i]
      else {
        let sum = 0,
          weight = 0
        if (i >= w && i < y.length - w && i % w > 0 && i % w < w - 1)
          for (let dz = -w; dz <= w; dz += w)
            for (let j = i + dz - 1; j <= i + dz + 1; j++) {
              if (depth[j] > 0.001) {
                const a = min(1, depth[j] * 45)
                weight += a
                sum += a * (bed[j] + depth[j])
              }
            }
        y[i] = min(bed[i] - 0.004, weight ? sum / weight : this.start[i])
      }
      const word = clamp(Math.round(32768 + 32768 * y[i]), 0, 65535)
      bytes[4 * i] = word >> 8
      bytes[4 * i + 1] = word & 255
      bytes[4 * i + 2] = Math.round(255 * clamp(c[i]))
      bytes[4 * i + 3] = Math.round(255 * clamp(this.foam[i]))
    }
  }
  // Both integrators leave the pre-step surface in head. Shear alone
  // moves silt and old bubbles, but only a rising front entrains new air.
  impact(i) {
    const { bed, depth, head } = this.model
    return impactLoad((depth[i] + bed[i] - head[i]) / this.dt)
  }
  transport() {
    const { model: m, dt, w, foam, nextFoam: next } = this
    const { u, v, depth, c } = m,
      k = dt / this.dx
    for (const i of this.cells) {
      // Finite-volume division can overshoot a pure fresh cell by one ulp.
      if (c[i] > 1) c[i] = 1
      if (depth[i] < 0.002 || i < w || i >= m.n - w || i % w === 0 || i % w === w - 1) {
        next[i] = this.shear[i] = 0
        continue
      }
      const vx = u[i],
        vz = v[i]
      const a = i + (vx > 0 ? -1 : 1),
        b = i + (vz > 0 ? -w : w)
      const tx = abs(k * vx),
        tz = abs(k * vz)
      const advected =
        (1 - tz) * (foam[i] * (1 - tx) + foam[a] * tx) + tz * (foam[b] * (1 - tx) + foam[b + a - i] * tx)
      const crush = u[i - 1] - u[i + 1] + v[i - w] - v[i + w]
      const shear = abs(v[i - 1] - v[i + 1] - u[i - w] + u[i + w])
      const mixing = clamp(abs(c[i + w] - c[i - w]) + abs(c[i + 1] - c[i - 1]))
      const power = (this.shear[i] = clamp(
        (0.73 * max(0, crush) + 0.44 * shear + 0.35 * mixing) * smooth(0.005, 0.067, depth[i]),
      ))
      const impact = this.impact(i)
      let air = 0
      if (impact) {
        if (this.churn && m.head[i] - m.bed[i] > 0.008)
          coveImpact(this.churn, i, impact, 1 - c[i])
        air =
          impact *
          (1 - 0.89 * c[i]) *
          smooth(0.093, 0.58, power) *
          smooth(0.07, 0.88, abs(vz) + abs(vx) + max(0, crush))
      }
      next[i] = clamp(advected * foamRetention(dt, c[i]) + dt * air * 5.4 * (1 - advected))
    }
    this.foam = next
    this.nextFoam = foam
  }
  // Apply just the missing 40 Hz loss at the last local salinity. The
  // hydraulic replay still owns transport and any new breaking waves.
  drainFoam(until) {
    const from = max(this.time, this.foamThrough)
    if (this.time === null || until <= from) return
    const { foam, dt, model: { c } } = this
    const steps = (until - from) / dt
    for (let i = 0; i < foam.length; i++)
      if (foam[i]) foam[i] *= foamRetention(dt, c[i]) ** steps
    this.foamThrough = until
  }
  wakeFoam(time, catchUp) {
    if (this.time !== null && time - this.time > catchUp + 0.005) this.drainFoam(time - catchUp)
    this.sleepUntil = this.foamThrough = -Infinity
  }
  advance(t, catchUp = 0.2) {
    if (this.time !== null && t < this.time - 1e-6) this.reset()
    if (this.time === null) this.time = t - this.dt
    if (t - this.time > catchUp + 0.005) {
      this.stats.skipped += t - this.time - catchUp
      this.time = t - catchUp
      this.churn?.reset()
    }
    let dirty = false
    while (this.time + this.dt <= t + 1e-7) {
      this.time += this.dt
      this.force(this.time)
      this.study?.flow.before()
      this.model.advance(this.dt)
      this.transport()
      this.study?.after()
      this.stats.steps++
      dirty = true
    }
    if (dirty) this.surface()
    return dirty
  }
  splash(x, z, strength, spray = false) {
    const i = this.index(x, z)
    if (i < 0 || this.model.depth[i] < 0.004) return
    if (this.sleepUntil > this.foamThrough) this.drainFoam(this.sleepUntil)
    this.foam[i] = clamp(this.foam[i] + 0.44 * strength)
    if (spray) return
    const { u, v, depth } = this.model
    for (let k = -1; k <= 1; k++)
      for (let j = -1; j <= 1; j++) {
        if ((i % this.w) + j < 0 || (i % this.w) + j >= this.w) continue
        const b = i + k * this.w + j
        if (depth[b] > 0.004) {
          u[b] += j * 0.22 * strength
          v[b] += k * 0.22 * strength
        }
      }
  }
}
