// Finite-volume, depth-averaged water. Each internal face is visited once.
// h is water depth. u and v are cell velocities. c is a dimensionless tracer
// concentration, so h*c is its amount per square metre. Closed outer walls.
const g = 9.81,
  minDepth = 1e-6
const { max, min, abs, sqrt } = Math

export class ShallowWater {
  constructor(width, height, spacing) {
    this.w = width
    this.h = height
    this.dx = spacing
    const n = (this.n = width * height)
    // Double-precision depths prevent slow volume drift in trapped puddles.
    for (const a of ['bed', 'depth', 'u', 'v', 'c', 'next', 'qx', 'qz', 'mass', 'head', 'speed'])
      this[a] = new Float64Array(n)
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
  // Hydrostatic reconstruction at a shared face. The normal momentum
  // flux uses the local Lax-Friedrichs speed. Upwind tangential momentum
  // preserves shear as a jet enters a wider basin.
  sweep(offset, normal, tangent, qn, qt, lambda) {
    const { n, w, bed, depth, head, next, mass, c } = this
    const maxSpeed = 0.48 / lambda
    for (let a = 0, b = offset; b < n; a++, b++) {
      if (offset === 1 && b % w === 0) continue
      if (depth[a] + depth[b] === 0) continue
      const sill = max(bed[a], bed[b])
      const l = max(0, head[a] - sill),
        r = max(0, head[b] - sill)
      const ul = normal[a],
        ur = normal[b]
      if (l + r <= minDepth) {
        // Reflect normal momentum at a wall above both local surfaces.
        // No mass, dye or tangential momentum crosses this face.
        if (ul > 0) qn[a] -= lambda * ul * depth[a] * (ul + this.speed[a])
        if (ur < 0) qn[b] -= lambda * ur * depth[b] * (this.speed[b] - ur)
        continue
      }
      const speed = min(maxSpeed, max(abs(ul) + sqrt(g * l), abs(ur) + sqrt(g * r)))
      const f = 0.5 * lambda * (l * (ul + speed) + r * (ur - speed))
      const donor = f >= 0 ? a : b
      const ft = f * tangent[donor],
        dye = f * c[donor]
      next[a] -= f
      next[b] += f
      mass[a] -= dye
      mass[b] += dye
      qt[a] -= ft
      qt[b] += ft
      const adv = 0.5 * lambda * (l * ul * (ul + speed) + r * ur * (ur - speed))
      // Subtract each side's hydrostatic pressure analytically. With
      // equal head and no motion the terms vanish, even on a steep bed.
      const pressure = 0.25 * g * lambda * (r * r - l * l)
      qn[a] -= adv + pressure
      qn[b] += adv - pressure
    }
  }
  advance(dt) {
    if (this.integrate) {
      this.stats.limited += this.integrate(dt)
      this.stats.steps++
      return
    }
    const { w, n, bed, depth, next, head, mass, u, v, c, qx, qz, speed } = this
    const lambda = dt / this.dx
    // With |velocity| below a and a*dt/dx <= .48, at most .96 of
    // a cell's water can leave across the four faces during one step.
    const cap = min(2.45, 0.48 / lambda)
    for (let i = 0; i < n; i++) {
      const d = depth[i]
      head[i] = bed[i] + d
      speed[i] = sqrt(g * d)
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
      let scale = 1 / (1 + dt * (0.092 + (0.021 * vel) / max(0.002, d)))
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
