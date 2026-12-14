import * as T from 'three'
import { clamp } from './coast.js'

// Cut the original scan at mean sea level. Seed a chamfer distance transform
// with the resulting segments. The flow map stores the outward direction
// (RG) and the distance to the nearest wet contour, up to two metres (B).
export class RockFlow {
  constructor(w, h) {
    this.w = w
    this.h = h
    this.distance = new Float32Array(w * h).fill(99)
  }
  cut(g, x, y, z, width, a, stretch) {
    const p = g.attributes.position,
      ix = g.index.array
    const sx = Math.sin(a),
      cx = Math.cos(a),
      k = this.w / 48
    const points = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i) * width,
        pz = p.getZ(i) * width
      points[3 * i] = (x + cx * px + sx * pz + 24) * k - 0.5
      points[3 * i + 1] = p.getY(i) * width * stretch + y
      points[3 * i + 2] = (z - sx * px + cx * pz + 12) * k - 0.5
    }
    for (let i = 0; i < ix.length; i += 3) {
      let start = -1,
        other = 0
      for (let j = 0; j < 3; j++) {
        const a = ix[i + j] * 3,
          b = ix[i + ((j + 1) % 3)] * 3
        const ya = points[a + 1],
          yb = points[b + 1]
        const crosses = ya > 0 !== yb > 0
        if (!crosses) continue
        const q = ya / (ya - yb)
        const u = points[a] + (points[b] - points[a]) * q
        const v = points[a + 2] + (points[b + 2] - points[a + 2]) * q
        if (start === -1) {
          start = u
          other = v
          continue
        }
        const steps = Math.ceil(Math.hypot(start - u, other - v) * 2) + 1
        for (let m = 0; m <= steps; m++) {
          const tx = Math.round(start + ((u - start) * m) / steps),
            tz = Math.round(other + ((v - other) * m) / steps)
          if (tx >= 0 && tz >= 0 && tx < this.w && tz < this.h) this.distance[tx + tz * this.w] = 0
        }
      }
    }
  }
  bake() {
    const { w, h, distance: d } = this,
      n = d.length,
      unit = 48 / w
    for (const step of [1, -1]) {
      for (let j = w + 1; j < n - w - 1; j++) {
        const i = step === 1 ? j : n - j - 1
        d[i] = Math.min(
          d[i],
          1 + d[i - step],
          1 + d[i - step * w],
          Math.SQRT2 + d[i - step * (w + 1)],
          Math.SQRT2 + d[i - step * (w - 1)],
        )
      }
    }
    const data = new Uint8Array(n * 4)
    for (let i = 0; i < n; i++) {
      const dx = i > 1 && i < n - 2 ? d[i + 2] - d[i - 2] : 0,
        dz = i > 2 * w && i < n - 2 * w ? d[i + 2 * w] - d[i - 2 * w] : 0
      const norm = Math.max(1.6, Math.hypot(dx, dz))
      data[4 * i] = 128 + Math.round((127 * dx) / norm)
      data[4 * i + 1] = 128 + Math.round((127 * dz) / norm)
      data[4 * i + 2] = Math.round(clamp(d[i] * unit * 0.5) * 255)
      data[4 * i + 3] = 255
    }
    this.map = new T.DataTexture(data, w, h)
    this.map.minFilter = this.map.magFilter = T.LinearFilter
    this.map.needsUpdate = true
    return this.map
  }
}
