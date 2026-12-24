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
  }
  reset() {
    for (const field of this.fields) field.fill(0)
    this.time = null
  }
  update(pool, rate) {
    const { wet, film, high, foam, bytes } = this
    const { time, waterline, permeability, solid, model } = pool
    const dt = this.time == null ? 0 : Math.max(0, time - this.time)
    this.time = time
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
