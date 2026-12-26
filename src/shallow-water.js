import { smooth } from './coast.js'

// Finite-volume, depth-averaged water. Each internal face is visited once.
// h is water depth. u and v are cell velocities. c is a dimensionless tracer
// concentration, so h*c is its amount per square metre. Closed outer walls.
const g = 9.81,
  minDepth = 1e-6
const { max, min, abs, sqrt } = Math

// Argument order of integrate() in native/shore.cpp, shared by both heaps.
export const modelKeys = ['bed', 'depth', 'u', 'v', 'c', 'next', 'qx', 'qz', 'mass', 'head']
export function bindIntegration(m, api) {
  const pointers = modelKeys.map((k) => m[k].byteOffset)
  m.integrate = (dt) => api.integrate(m.w, m.n, dt, m.dx, ...pointers, +m.surf)
}

export class ShallowWater {
  constructor(width, height, spacing) {
    this.w = width
    this.h = height
    this.dx = spacing
    this.surf = false
    const n = (this.n = width * height)
    // Double-precision depths prevent slow volume drift in trapped puddles.
    for (const a of modelKeys) this[a] = new Float64Array(n)
    this.stats = { steps: 0, limited: 0 }
  }
  reset(level = 0) {
    const { n, bed, depth } = this
    for (let i = 0; i < n; i++) depth[i] = max(0, level - bed[i])
    this.u.fill(0)
    this.v.fill(0)
    this.c.fill(0)
    this.stats.steps = this.stats.limited = 0
  }
  volume() {
    let m = 0
    for (const h of this.depth) m += h
    return m * this.dx ** 2
  }
  // Hydrostatic reconstruction at a shared face. Upwind tangential
  // momentum preserves shear as a jet enters a wider basin.
  sweep(offset, normal, tangent, qn, qt, lambda) {
    const { n, w, bed, depth, head, next, mass, c, surf } = this
    const maxSpeed = 0.48 / lambda
    const horizontal = normal === this.u
    for (let a = 0, b = offset; b < n; a++, b++) {
      if (horizontal && b % w === 0) continue
      if (depth[a] + depth[b] === 0) continue
      const sill = max(bed[a], bed[b])
      const l = max(0, head[a] - sill),
        r = max(0, head[b] - sill)
      const ul = normal[a],
        ur = normal[b]
      if (l + r <= minDepth) {
        // Reflect normal momentum at a wall above both local surfaces.
        // No mass, dye or tangential momentum crosses this face.
        if (ul > 0) qn[a] -= lambda * ul * depth[a] * (ul + sqrt(g * depth[a]))
        if (ur < 0) qn[b] -= lambda * ur * depth[b] * (sqrt(g * depth[b]) - ur)
        continue
      }
      const cl = sqrt(g * l),
        cr = sqrt(g * r)
      let f, adv, leftPressure, rightPressure
      if (surf) {
        // HLL with one signal speed in each direction. If a bore outruns
        // gravity waves, only the upstream state crosses this face. A dry
        // bed admits the rarefaction tip at u +/- 2 sqrt(gh).
        const back = min(maxSpeed, max(0, l ? cl - ul : 2 * cr - ur, r ? cr - ur : 0))
        const ahead = min(maxSpeed, max(0, r ? cr + ur : 2 * cl + ul, l ? cl + ul : 0))
        const scale = lambda / (ahead + back)
        const fromLeft = scale * ahead * l * (ul + back)
        const fromRight = scale * back * r * (ur - ahead)
        f = fromLeft + fromRight
        adv = fromLeft * ul + fromRight * ur
        // Subtract the hydrostatic term of each reconstructed side
        // analytically. Equal heads at rest have zero pressure residual.
        const pressure = 0.5 * g * scale * (r * r - l * l)
        leftPressure = back * pressure
        rightPressure = ahead * pressure
      } else {
        const speed = min(maxSpeed, max(abs(ul) + cl, abs(ur) + cr))
        f = 0.5 * lambda * (l * (ul + speed) + r * (ur - speed))
        adv = 0.5 * lambda * (l * ul * (ul + speed) + r * ur * (ur - speed))
        leftPressure = rightPressure = 0.25 * g * lambda * (r * r - l * l)
      }
      const donor = f >= 0 ? a : b
      const ft = f * tangent[donor],
        dye = f * c[donor]
      next[a] -= f
      next[b] += f
      mass[a] -= dye
      mass[b] += dye
      qt[a] -= ft
      qt[b] += ft
      qn[a] -= adv + leftPressure
      qn[b] += adv - rightPressure
    }
  }
  advance(dt) {
    if (this.integrate) {
      this.stats.limited += this.integrate(dt)
      this.stats.steps++
      return
    }
    const { w, n, bed, depth, next, head, mass, u, v, c, qx, qz } = this
    const lambda = dt / this.dx
    // With |velocity| below a and a*dt/dx <= .48, at most .96 of
    // a cell's water can leave across the four faces during one step.
    const maxSpeed = 0.48 / lambda
    const cap = min(2.45, maxSpeed)
    for (let i = 0; i < n; i++) {
      const d = depth[i]
      // A splash can inject momentum between solves. Bound both incoming
      // components before exchanging mass so the CFL bound still holds.
      if (this.surf && (abs(u[i]) > maxSpeed || abs(v[i]) > maxSpeed)) {
        const scale = maxSpeed / max(abs(u[i]), abs(v[i]))
        u[i] *= scale
        v[i] *= scale
        this.stats.limited++
      }
      head[i] = bed[i] + d
      next[i] = d
      mass[i] = d * c[i]
      qx[i] = d * u[i]
      qz[i] = d * v[i]
    }
    this.sweep(1, u, v, qx, qz, lambda)
    this.sweep(w, v, u, qz, qx, lambda)
    for (let i = 0; i < n; i++) {
      const d = (depth[i] = max(0, next[i]))
      c[i] = d > 0 ? max(0, mass[i] / d) : 0
      if (d <= minDepth) {
        u[i] = v[i] = 0
        continue
      }
      const a = qx[i] / d,
        b = qz[i] / d
      const vel = sqrt(a * a + b * b)
      // Quadratic bottom stress becomes stronger as the film thins.
      // The leading sheet has had less time to develop bed stress.
      // Relax drag only during rapid wetting on shallow beach cells.
      let drag = 0.021
      if (this.surf && d < 0.055 && bed[i] > -0.08) {
        const rise = (d + bed[i] - head[i]) / dt
        drag -= 0.013 * smooth(0, 0.045, rise) * (1 - smooth(0.018, 0.055, d))
      }
      let scale = 1 / (1 + dt * (0.092 + (drag * vel) / max(0.002, d)))
      if (vel * scale > cap) {
        scale = cap / vel
        this.stats.limited++
      }
      u[i] = a * scale
      v[i] = b * scale
    }
    this.stats.steps++
  }
}
