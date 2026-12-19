import { markAtlas } from './shore-atlas.js'

// A second footprint beside the existing raft data. Each axis of the
// repeating 20 cm bubble patch is a unit circle, weighted by coverage.
// Linear filtering can cross a repeat boundary without a UV jump. Where
// incompatible patches overlap, cancellation opens a hole in the film.
export class ReturnFilm {
  constructor(atlas, left, top, w, h) {
    this.atlas = atlas
    this.left = left
    this.top = top
    this.pitch = 4 * atlas.image.width
    this.data = new Uint8ClampedArray(atlas.image.data.buffer)
    this.origin = this.pitch * top + 4 * left
    this.clear(0, 0, 3 * w, 3 * h)
    this.x0 = this.y0 = Infinity
    this.x1 = this.y1 = 0
  }
  clear(x, y, right, end) {
    for (let j = y; j < end; j++) {
      const row = this.origin + this.pitch * j
      this.data.fill(128, row + 4 * x, row + 4 * right)
    }
  }
  // Only touch the old and new bounds, including the last empty frame.
  begin() {
    if (!this.x1) return
    this.clear(this.x0, this.y0, this.x1, this.y1)
    this.finish()
    this.x0 = this.y0 = Infinity
    this.x1 = this.y1 = 0
  }
  finish() {
    if (this.x1)
      markAtlas(this.atlas, this.left + this.x0, this.top + this.y0, this.x1 - this.x0, this.y1 - this.y0)
  }
  // Same rotation and scale as bubbleUV. Only the displacement is
  // encoded, keeping the fine detail independent of the grid resolution.
  orient(p) {
    const a = 10 * Math.PI * (0.91 * p.offsetX - 0.41 * p.offsetZ)
    const b = 10 * Math.PI * (0.41 * p.offsetX + 0.91 * p.offsetZ)
    p.cosX = Math.cos(a)
    p.sinX = Math.sin(a)
    p.cosZ = Math.cos(b)
    p.sinZ = Math.sin(b)
  }
  deposit(x, y, add, p, blend) {
    const { data } = this
    const i = this.origin + y * this.pitch + 4 * x
    const q = p.prev ?? p
    const b = blend * add * (124 / 255)
    const a = add * (124 / 255) - b
    data[i] += Math.round(a * p.cosX + b * q.cosX)
    data[i + 1] += Math.round(a * p.sinX + b * q.sinX)
    data[i + 2] += Math.round(a * p.cosZ + b * q.cosZ)
    data[i + 3] += Math.round(a * p.sinZ + b * q.sinZ)
    this.x0 = Math.min(this.x0, x)
    this.y0 = Math.min(this.y0, y)
    this.x1 = Math.max(this.x1, x + 1)
    this.y1 = Math.max(this.y1, y + 1)
  }
}
