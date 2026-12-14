import * as T from 'three'
import { clamp, land, smooth } from './coast.js'

// The 12.5 cm samples store elastic bend in X/Z, compression and an
// immutable terrain height for mist. Only disturbed springs need integration.
export const brushGLSL = `
uniform sampler2D brushMap;
vec4 brushAt(vec2 p) {
 return texture2D(brushMap,(p+vec2(16.,1.))/vec2(32.,27.));
}
`
export class BrushField {
  constructor() {
    const w = (this.w = 256),
      h = (this.h = 216),
      n = w * h
    this.state = new Float32Array(n * 6)
    this.active = new Set()
    this.data = new Uint8Array(n * 4)
    this.texture = new T.DataTexture(this.data, w, h)
    this.texture.magFilter = this.texture.minFilter = T.LinearFilter
    this.texture.needsUpdate = true
    for (let i = 0; i < n; i++) {
      this.data[4 * i] = this.data[4 * i + 1] = 128
      this.data[4 * i + 3] = Math.round(
        255 * clamp((land(((i % w) + 0.5) / 8 - 16, (((i / w) | 0) + 0.5) / 8 - 1) + 1) / 10),
      )
    }
    this.reset()
  }
  reset() {
    for (const i of this.active) {
      this.data[4 * i] = this.data[4 * i + 1] = 128
      this.data[4 * i + 2] = 0
    }
    this.texture.needsUpdate = true
    this.active.clear()
    this.state.fill(0)
    this.time = -1
  }
  step(p, t) {
    if (t < this.time) this.reset()
    let dt = this.time < 0 ? 1 / 60 : t - this.time
    if (dt === 0) return
    const { w, h, active, state: a, data: q } = this
    if (dt > 0.48) this.reset()
    const start = this.time < 0
    this.time = t
    dt = start ? 1 / 60 : dt
    const steps = Math.ceil(dt * 90),
      step = dt / steps
    for (let j = 1; j <= steps; j++) {
      const px = start ? p.x : this.x + ((p.x - this.x) * j) / steps
      const pz = start ? p.z : this.z + ((p.z - this.z) * j) / steps
      const x = Math.floor((px + 16) * 8),
        z = Math.floor((pz + 1) * 8)
      const vx = clamp(p.vx * 0.18, -0.46, 0.46),
        vz = clamp(p.vz * 0.18, -0.46, 0.46)
      for (let v = Math.max(1, z - 7); v <= Math.min(h - 2, z + 7); v++)
        for (let u = Math.max(1, x - 7); u <= Math.min(w - 2, x + 7); u++) active.add(v * w + u)
      for (const i of active) {
        const dx = ((i % w) + 0.5) / 8 - 16 - px,
          dz = (((i / w) | 0) + 0.5) / 8 - 1 - pz
        const r = Math.sqrt(0.003 + dx * dx + dz * dz)
        const f =
          (1 - smooth(0.14, 0.73 + 0.13 * p.landing, r)) * (1 - 0.61 * smooth(0.11, 0.52, p.lift))
        const press = (1 - smooth(0.17, 0.52, r)) * (1 - smooth(0.01, 0.23, p.lift))
        const k = i * 6,
          o = i * 4
        // Stiffer on loading. A little overshoot on release keeps stalks alive.
        const spring = f > 0 ? 372 : 92,
          friction = f > 0 ? 27 : 11
        const force = 0.91 * f
        a[k + 3] += ((force * (dx / r + vx) - a[k]) * spring - a[k + 3] * friction) * step
        a[k + 4] += ((force * (dz / r + vz) - a[k + 1]) * spring - a[k + 4] * friction) * step
        a[k + 5] += ((press - a[k + 2]) * (press ? 280 : 54) - a[k + 5] * (press ? 27 : 13)) * step
        for (let j = 0; j < 3; j++) a[k + j] += step * a[k + j + 3]
        if (
          !f &&
          Math.abs(a[k]) +
            Math.abs(a[k + 1]) +
            Math.abs(a[k + 2]) +
            0.08 * (Math.abs(a[k + 3]) + Math.abs(a[k + 4]) + Math.abs(a[k + 5])) <
            0.004
        ) {
          a.fill(0, k, k + 6)
          active.delete(i)
        }
        q[o] = Math.round(128 + 102 * clamp(a[k], -1.24, 1.24))
        q[o + 1] = Math.round(128 + 102 * clamp(a[k + 1], -1.24, 1.24))
        q[o + 2] = Math.round(255 * clamp(a[k + 2]))
      }
    }
    this.x = p.x
    this.z = p.z
    this.texture.needsUpdate = true
  }
  // Same bilinear lookup as the position shader. Dew leaves a moving tip
  // with its velocity at release, then falls independently.
  read(x, z, out) {
    const { w, h, data } = this
    const u = clamp((x + 16) * 8 - 0.5, 0, w - 1.01),
      v = clamp((z + 1) * 8 - 0.5, 0, h - 1.01)
    const a = u % 1,
      b = v % 1,
      k = ((u | 0) + w * (v | 0)) * 4
    for (let c = 0; c < 3; c++) {
      const i = k + c
      const n =
        (data[i] * (1 - a) + data[i + 4] * a) * (1 - b) +
        (data[i + w * 4] * (1 - a) + data[i + w * 4 + 4] * a) * b
      out[c] = c === 2 ? n / 255 : (n - 128) / 102
    }
    return out
  }
  dispose() {
    this.texture.dispose()
  }
}
