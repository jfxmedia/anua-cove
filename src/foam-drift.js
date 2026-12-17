// Backtrace two sets of texture coordinates with the shallow water. Storing
// displacement in metres keeps the pattern anchored across a moving window.
// Each phase restarts while invisible, bounding strain on long currents.
export const driftPeriod = 0.75

function fields(n) {
  return Array.from({ length: 4 }, () => new Float32Array(n))
}

export class FoamDrift {
  constructor(n) {
    this.fields = fields(n)
    this.next = fields(n)
    this.phase = null
  }
  reset() {
    for (const field of this.fields) field.fill(0)
    this.phase = null
  }
  advance(pool) {
    const { time, dt, dx, w, model } = pool
    const { n, depth, u, v } = model
    const half = Math.floor((2 * time) / driftPeriod + 1e-7)
    const old = this.fields,
      next = this.next
    if (half !== this.phase) {
      const first = (half & 1) * 2
      old[first].fill(0)
      old[first + 1].fill(0)
      this.phase = half
    }
    // Upwind transport of p - source(p). The solver caps |v| at 2.45 m/s,
    // so a step travels less than one cell even along a diagonal. Do not
    // import a dry or solid neighbour's coordinates into the wet film.
    const strain = 0.35 * dx
    for (let i = 0; i < n; i++) {
      if (depth[i] <= 0.0005) {
        next[0][i] = next[1][i] = next[2][i] = next[3][i] = 0
        continue
      }
      const x = dt * u[i],
        z = dt * v[i]
      const a = x > 0 ? i - 1 : i + 1,
        b = z > 0 ? i - w : i + w
      const sx = (x > 0 ? i % w > 0 : i % w < w - 1) && depth[a] > 0.0005 ? a : i
      const sz = depth[b] > 0.0005 ? b : i
      const fx = Math.abs(x) / dx,
        fz = Math.abs(z) / dx
      const limit = strain * (fx + fz)
      for (let c = 0; c < 4; c++) {
        const d = old[c],
          here = d[i]
        // Bound deformation of the pattern at converging fronts and the
        // wet/dry contact. Only the upwind correction is limited.
        const shear = fx * (d[sx] - here) + fz * (d[sz] - here)
        next[c][i] = here + (c & 1 ? z : x) + Math.max(-limit, Math.min(limit, shear))
      }
    }
    this.fields = next
    this.next = old
  }

  // Two RGBA8 rectangles in the shared pool map. Pair
  // high and low bytes so interpolating the map also interpolates metres.
  write(atlas, left, top, w, h, horizontal = false) {
    const { data, width } = atlas
    for (let k = 0; k < 2; k++) {
      const x = this.fields[2 * k],
        z = this.fields[2 * k + 1]
      const start = left + top * width + k * (horizontal ? w : h * width)
      for (let row = 0; row < h; row++) {
        let j = 4 * (start + row * width)
        for (let i = row * w; i < (row + 1) * w; i++) {
          const a = Math.round(32768 + 16384 * x[i])
          const b = Math.round(32768 + 16384 * z[i])
          data[j++] = a >> 8
          data[j++] = a & 255
          data[j++] = b >> 8
          data[j++] = b & 255
        }
      }
    }
  }
}
