import { pages, layered } from './shore-pages.js'
import { clamp } from './coast.js'

// Exact Euclidean distance to the rasterized shoreline. A chamfer sweep
// leaves eight straight sectors around each point, visible as kinks in
// reflected foam. First find the closest seed in each row, then the lower
// envelope of squared-distance parabolas down each column (Felzenszwalb
// and Huttenlocher). One linear pass per axis at scene setup.
function distances(d, w, rows, start) {
  for (let y = 0; y < rows; y++) {
    const left = start + y * w
    let gap = 99
    for (let i = left; i < left + w; i++) {
      gap = d[i] === 0 ? 0 : Math.min(99, gap + 1)
      d[i] = gap
    }
    for (let i = left + w - 2; i >= left; i--) d[i] = Math.min(d[i], 1 + d[i + 1])
  }
  const center = new Int32Array(rows)
  const begin = new Float64Array(rows)
  const cost = new Float32Array(rows)
  for (let x = 0; x < w; x++) {
    const top = start + x
    let k = -1
    for (let y = 0; y < rows; y++) {
      cost[y] = d[top + y * w] ** 2
      let split = -Infinity
      while (k >= 0) {
        const j = center[k]
        split = (cost[y] + y * y - cost[j] - j * j) / (2 * (y - j))
        if (split > begin[k]) break
        k--
      }
      center[++k] = y
      begin[k] = split
    }
    for (let y = rows - 1; y >= 0; y--) {
      while (begin[k] > y) k--
      const j = center[k]
      d[top + y * w] = Math.sqrt(cost[j] + (y - j) ** 2)
    }
  }
}

// Cut the original scan at mean sea level. The flow map stores the outward direction
// (RG) and the distance to the nearest wet contour, up to two metres (B).
export class RockFlow {
  constructor(w, h, count = 1, profile = null) {
    this.profile = profile
    this.pages = count
    this.w = w
    this.h = h
    this.distance = new Float32Array(w * h).fill(99)
  }
  cut(g, x, y, z, width, a, stretch) {
    for (let layer = 0; layer < this.pages; layer++) {
      const { left, south, span } = pages[layer]
      if (
        x + width < left ||
        z + width < south ||
        x - width > left + span ||
        z - width > south + span * 0.75
      )
        continue
      if (layer && Math.abs(x) + width < 17 && z - width > -7 && z + width < 19) continue
      this.trace(g, x, y, z, width, a, stretch, layer)
    }
  }
  trace(g, x, y, z, width, a, stretch, layer) {
    const { left, south, span } = pages[layer]
    const rows = this.h / this.pages
    const p = g.attributes.position,
      ix = g.index.array
    const sx = Math.sin(a),
      cx = Math.cos(a),
      k = this.w / span
    const points = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i) * width,
        pz = p.getZ(i) * width
      points[3 * i] = (x + cx * px + sx * pz - left) * k - 0.5
      points[3 * i + 1] = p.getY(i) * width * stretch + y
      points[3 * i + 2] = (z - sx * px + cx * pz - south) * k - 0.5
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
          if (tx >= 0 && tz >= 0 && tx < this.w && tz < rows)
            this.distance[tx + (tz + layer * rows) * this.w] = 0
        }
      }
    }
  }
  bake() {
    const { w, h, distance: d } = this,
      n = d.length,
      size = n / this.pages
    for (let start = 0; start < n; start += size) distances(d, w, size / w, start)
    const data = new Uint8Array(n * 4)
    for (let i = 0; i < n; i++) {
      const x = i % w,
        local = i % size
      const dx = x >= 2 && x < w - 2 ? d[i + 2] - d[i - 2] : 0,
        dz = local >= 2 * w && local < size - 2 * w ? d[i + 2 * w] - d[i - 2 * w] : 0
      const norm = Math.max(1.6, Math.hypot(dx, dz))
      data[4 * i] = 128 + Math.round((127 * dx) / norm)
      data[4 * i + 1] = 128 + Math.round((127 * dz) / norm)
      data[4 * i + 2] = Math.round(clamp(((d[i] * pages[Math.floor(i / size)].span) / w) * 0.5) * 255)
    }
    // Alpha only gates the optical contact. Keep the highest scanned
    // rock touching each bilinear footprint, in StoneProfile byte units.
    // The opaque depth, not this coarse grid, locates the waterline.
    if (this.profile) {
      const { bytes, ppm, w: width, h: height, left, south } = this.profile
      const rows = size / w
      for (let layer = 0; layer < this.pages; layer++) {
        const page = pages[layer], scale = w / page.span
        for (let z = 0; z < height; z++) {
          const y = Math.floor((south + (z + 0.5) / ppm - page.south) * scale - 0.5)
          if (y < -1 || y >= rows) continue
          for (let x = 0; x < width; x++) {
            const top = bytes[2 * (z * width + x) + 1]
            if (!top) continue
            const col = Math.floor((left + (x + 0.5) / ppm - page.left) * scale - 0.5)
            for (let b = Math.max(0, y); b <= Math.min(rows - 1, y + 1); b++)
              for (let a = Math.max(0, col); a <= Math.min(w - 1, col + 1); a++) {
                const j = 4 * (layer * size + b * w + a) + 3
                if (top > data[j]) data[j] = top
              }
          }
        }
      }
    }
    this.map = layered(data, w, h, this.pages)
    return this.map
  }
}
