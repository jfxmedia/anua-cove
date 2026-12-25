import { clamp, smooth } from './coast.js'

// Outside the coastal survey the moving water grid owns the wet sand too.
// Keep the state in metres and seconds. Byte feedback would round away
// slow drying at high frame rates. All four fields scroll with the bed.
export class WindowSand {
  constructor(n) {
    this.wet = new Float32Array(n)
    this.film = new Float32Array(n)
    this.high = new Float32Array(n)
    this.foam = new Float32Array(n)
    this.fields = [this.wet, this.film, this.high, this.foam]
    this.bytes = new Uint8Array(4 * n)
    // Recently streamed-out bed cells, not water mass. A bounded world-
    // keyed cache retains the optical wake of a walk across the beach.
    this.recent = new Map()
    this.capacity = 2 * n
  }
  reset(keepRecent = false) {
    for (const field of this.fields) field.fill(0)
    this.time = null
    if (!keepRecent) {
      this.rate = 1
      this.recent.clear()
    }
  }
  // Capture only departing cells before the in-place scroll. Restore
  // only arriving cells afterwards, at the last history clock so update()
  // applies the remaining elapsed time once. Never restore water or air
  // into the finite-volume solve: this is a draining optical bed record.
  scroll(pool, ax, az, restore = false, all = false) {
    if (this.time == null) return
    const { w, h, dx, bounds, solid } = pool
    const ox = Math.round(bounds.left / dx), oz = Math.round(bounds.south / dx)
    const key = (a, b) => (a + ox) + ':' + (b + oz)
    const shiftX = restore ? ax : -ax, shiftZ = restore ? az : -az
    // Only entering/leaving strips need visiting on a normal walk.
    for (let b = 0; b < h; b++) {
      const v = b + shiftZ
      const full = all || v < 0 || v >= h
      const start = full || shiftX < 0 ? 0 : Math.max(0, w - shiftX)
      const end = full || shiftX > 0 ? w : Math.min(w, -shiftX)
      for (let a = start; a < end; a++) {
        const i = a + b * w
        if (solid[i]) continue
        const k = key(a, b)
        if (!restore) {
          if (this.wet[i] <= .004 && this.film[i] <= .004 && this.foam[i] <= .004) continue
          this.recent.delete(k)
          this.recent.set(k, [this.time, this.wet[i], this.film[i], this.high[i], this.foam[i]])
          continue
        }
        const record = this.recent.get(k)
        if (!record) continue
        this.recent.delete(k)
        const [time, wet, film, high, foam] = record
        const dt = Math.max(0, this.time - time)
        const rate = this.rate
        this.wet[i] = wet * Math.exp(-dt * rate / 16.5)
        this.film[i] = film * Math.exp(-dt * (0.91 + 0.33 * rate))
        this.high[i] = Math.max(-.34, high - .015 * rate * dt)
        this.foam[i] = foam * Math.exp(-dt / 1.17)
      }
    }
    while (this.recent.size > this.capacity) this.recent.delete(this.recent.keys().next().value)
  }
  // A sleeping beach holds only the recent bed record. Starting the
  // solver from the incident sea remains unchanged; no stale current
  // can jump back into the simulation after a long absence.
  sleep(pool) {
    this.scroll(pool, 0, 0, false, true)
  }
  wake(pool, time) {
    this.time = time
    this.scroll(pool, 0, 0, true, true)
  }
  update(pool, rate) {
    const { wet, film, high, foam, bytes } = this
    const { time, waterline, permeability, solid, model } = pool
    const dt = this.time == null ? 0 : Math.max(0, time - this.time)
    this.time = time
    this.rate = rate
    const dry = Math.exp(-dt * rate / 16.5)
    const drain = Math.exp(-dt * (0.91 + 0.33 * rate))
    const collapse = Math.exp(-dt / 1.17)
    for (let i = 0; i < model.n; i++) {
      const depth = model.depth[i]
      const contact = solid[i] ? 0 : smooth(0.0004, 0.004, depth)
      const pores = permeability[i]
      wet[i] = Math.max(contact, wet[i] * dry)
      film[i] = Math.max(contact, film[i] * drain)
      // Only a passing sheet can leave a high mark or stranded air.
      // Air here is optical residue and never feeds the water again.
      const receded = high[i] - 0.015 * rate * dt
      high[i] = contact ? Math.max(waterline[i], receded) : Math.max(-0.34, receded)
      foam[i] = Math.max(contact * pool.surfaceAir(i), foam[i] * collapse)
      const drainage = (0.002 + 0.006 * pores) / 0.005
      const cover = film[i] / (film[i] + (1 - film[i]) * drainage * drainage)
      const j = 4 * i
      bytes[j] = Math.round(255 * wet[i] * (1 - 0.38 * pores * (1 - cover)))
      bytes[j + 1] = Math.round(255 * cover)
      bytes[j + 2] = Math.round(255 * clamp(high[i] + 0.34))
      bytes[j + 3] = Math.round(255 * foam[i])
    }
  }
}
