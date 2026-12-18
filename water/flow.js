import { markAtlas } from '../src/shore-atlas.js'
import { clamp, smooth } from '../src/coast.js'

// The bole pivots from the west bank. Along and across are metres in the
// horizontal projection of the same local frame used to draw the wood.
export const snag = { x: 5.25, z: 12, y: 0.355, yaw: 0.27, length: 2.25 }
export const pitch = (fall) => 1.04 * (1 - Math.min(1, fall / 0.94) ** 2) - 0.085
const c = Math.cos(snag.yaw),
  s = Math.sin(snag.yaw)
const along = (x, z) => (x - snag.x) * c - (z - snag.z) * s
const across = (x, z) => (x - snag.x) * s + (z - snag.z) * c

// This is a depth-averaged obstruction. The raised cells represent the
// submerged wood and the debris below it. Displace water by lifting the
// bed under a column, never by adding/removing depth or freshwater mass.
export class BranchFlow {
  constructor(spring) {
    this.spring = spring
    this.footprint = []
    this.trail = []
    this.silt = new Float32Array(spring.model.n)
    this.next = new Float32Array(spring.model.n)
    const { bounds, w, dx, model } = spring
    for (const i of spring.cells) {
      const x = bounds.left + ((i % w) + 0.5) * dx,
        z = bounds.south + (Math.floor(i / w) + 0.5) * dx
      if (z < -1.5 || z > 14 || x < 3 || x > 11) continue
      this.trail.push(i)
      const a = along(x, z),
        b = Math.abs(across(x, z))
      if (a < 0 || a > snag.length || b > 0.24) continue
      const bed = model.bed[i]
      const rise = Math.max(0, 0.202 - 0.016 * a - bed) * (1 - smooth(0.09, 0.24, b))
      if (rise > 0) this.footprint.push({ i, bed, rise })
    }
    this.reset()
  }
  reset() {
    for (const { i, bed } of this.footprint) this.spring.model.bed[i] = bed
    this.silt.fill(0)
    this.next.fill(0)
    this.lastPose = null
    this.fall = 0
    this.down = false
    this.dirty = false
    this.hit = false
    this.elapsed = 0
  }
  displace(wake, time) {
    const angle = pitch(this.fall)
    const { spring, lastPose } = this
    const dt = lastPose ? time - lastPose.time : 0
    const reach = Math.cos(angle)
    const speed = dt > 0 && dt < 0.16 ? (reach - lastPose.reach) / dt : 0
    this.lastPose = { time, reach }
    if (this.fall < 0.73) return
    // The same rotating, tapered trunk as the visible snag. Sample flow
    // on its upstream side, outside the cells occupied by the log.
    for (let j = 0; j < 6; j++) {
      const d = 0.81 + j * 0.278,
        radius = 0.143 - (0.077 * d) / snag.length
      const x = snag.x + c * d * reach,
        z = snag.z - s * d * reach
      const y = snag.y + d * Math.sin(angle)
      const px = x + s * 0.25,
        pz = z + c * 0.25
      const water = spring.sample(spring.waterline, px, pz)
      const depth = Math.min(2 * radius, water - y + radius, spring.sample(spring.model.depth, px, pz))
      const vx = c * d * speed - spring.sample(spring.model.u, px, pz)
      const vz = -s * d * speed - spring.sample(spring.model.v, px, pz)
      wake.moving(j, x, z, vx, vz, radius, depth, time)
    }
  }
  before() {
    if (!this.down && this.fall === 0) return
    const { model, dt } = this.spring
    const before = this.fall
    this.fall = clamp(before + dt * (this.down ? 1.25 : -0.83))
    if (this.fall === before) return
    const weight = smooth(0.89, 0.96, this.fall)
    for (const { i, bed, rise } of this.footprint) {
      model.bed[i] = bed + rise * weight
      if (weight > 0 && model.depth[i] > 0.012) {
        this.silt[i] = 1
        this.spring.foam[i] = Math.max(this.spring.foam[i], 0.85 * weight)
        this.dirty = true
        this.elapsed = 0
      }
    }
    if (before < 0.92 && this.fall >= 0.92) this.hit = true
  }
  after() {
    if (!this.dirty) return
    const { dt, dx, w, model, foam, shear } = this.spring
    const { depth, u, v } = model
    // Passive optical tracer, separate from the conserved freshwater fraction.
    // Upwind transport is bounded even through a fast, shallow spill.
    const { silt, next } = this,
      retain = Math.exp(-0.19 * dt)
    const jam = smooth(0.8, 1, this.fall)
    for (const i of this.trail) {
      if (depth[i] < 0.004) {
        next[i] = 0
        continue
      }
      const x = clamp((Math.abs(u[i]) * dt) / dx),
        z = clamp((Math.abs(v[i]) * dt) / dx)
      const a = u[i] > 0 ? -1 : 1,
        b = v[i] > 0 ? -w : w
      const top = silt[i] * (1 - x) + silt[i + a] * x
      const bottom = silt[i + b] * (1 - x) + silt[i + a + b] * x
      const plume = (next[i] = ((1 - z) * top + z * bottom) * retain)
      if (plume > 0.008) foam[i] = clamp(foam[i] + dt * 9 * plume * shear[i] * this.spring.impact(i))
    }
    this.next = silt
    this.silt = next
    // Turbulence at the wood entrains fresh fines. Lifting it releases
    // the remaining plume, which travels out of the pool and settles.
    if (jam)
      for (const { i } of this.footprint) {
        if (depth[i] > 0.01) this.silt[i] = Math.max(this.silt[i], jam * (0.21 + 0.47 * shear[i]))
      }
    this.elapsed += dt
    if (!jam && this.elapsed > 26) {
      this.silt.fill(0)
      this.next.fill(0)
      this.dirty = false
    }
  }
  deflect(leaf, dt) {
    if (this.fall < 0.92) return
    const a = along(leaf.x, leaf.z),
      b = across(leaf.x, leaf.z)
    if (a < 0 || a > snag.length || b < -0.04 || b > 0.17) return
    const slip = dt * (0.04 + 0.09 * Math.abs(Math.sin(leaf.spin)))
    leaf.x += s * (0.17 - b) + c * slip
    leaf.z += c * (0.17 - b) - s * slip
  }
  // Reuse the empty rows below the spring. Leave the atlas dimensions,
  // existing basins and the ocean's 16-sampler budget unchanged.
  pack(atlas) {
    const { data, width, height } = atlas.image,
      { w, h, foam } = this.spring
    if (height < 2 * h) throw new Error('Water study atlas has no tracer region')
    for (const i of this.trail) {
      const o = 4 * ((h + Math.floor(i / w)) * width + width - w + (i % w))
      data[o] = Math.round(255 * this.silt[i])
      data[o + 1] = Math.round(255 * foam[i] * smooth(0.007, 0.16, this.silt[i]))
    }
    markAtlas(atlas, width - w, h, w, h)
  }
}
