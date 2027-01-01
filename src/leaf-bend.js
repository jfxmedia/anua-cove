import { Vector4 } from 'three'
import { clamp } from './coast.js'

// One mode along the midrib and a faster torsional mode about it.
// Exact damped spring transition for a fixed load during one water tick.
// Cache its coefficients so steady rain needs no trig per blade per tick.
export function mode(omega, loss) {
  return { omega, loss, dt: 0, x: 0, v: 0 }
}

export function swing(m, dt, rest, limit) {
  if (m.dt !== dt) {
    const w = m.omega, d = m.loss * w, decay = Math.exp(-d * dt)
    const c = decay * Math.cos(w * dt), s = decay * Math.sin(w * dt) / w
    m.xx = c + d * s
    m.xv = s
    m.vx = -(w * w + d * d) * s
    m.vv = c - d * s
    m.dt = dt
  }
  const dx = m.x - rest
  m.x = rest + m.xx * dx + m.xv * m.v
  m.v = m.vx * dx + m.vv * m.v
  if (Math.abs(m.x) > limit) {
    m.x = Math.sign(m.x) * limit
    if (m.v * m.x > 0) m.v = 0
  }
  if (Math.abs(m.x - rest) < .00001 && Math.abs(m.v) < .0002) {
    m.x = rest
    m.v = 0
  }
}

// Append a compact rain table to the existing contact texture before its
// first upload. Holes between groups of hinge IDs only cost one static float
// each. The one-texel-per-leaf dynamic rows stay together for writeTexture.
export class LeafBend {
  constructor(brush, side) {
    this.brush = brush
    this.side = side
    this.range = new Vector4(1, 0, side, 0)
    this.blades = new Map()
    this.active = new Set()
    this.time = null
    this.frame = this.version = 0
    this.dirty = false
  }
  setup(leaves) {
    if (!leaves.length) return
    const { brush, side } = this
    if (brush.ready || this.blades.size) throw Error('Register rain blades once before first draw')
    const ordered = [...leaves].sort((a, b) => a.id - b.id)
    const first = ordered[0].id, last = ordered.at(-1).id
    const span = last - first + 1
    const lookup = span === ordered.length ? 0 : Math.ceil(span / (4 * side))
    const row = side + lookup
    const height = row + Math.ceil(ordered.length / side)
    const data = new Float32Array(height * side * 4)
    data.set(brush.data)
    this.range.set(first, last, row, 0)
    this.start = row * side * 4
    this.count = ordered.length * 4
    for (let j = 0; j < ordered.length; j++) {
      const { id, length, width, flip = 1 } = ordered[j]
      if (!brush.hinges[id] || this.blades.has(id) || !(length > 0 && width > 0))
        throw Error('Invalid blade hinge or dimensions')
      if (lookup) data[side * side * 4 + id - first] = j + 1
      // Area and length proxy effective mass and compliance. These
      // coefficients tune the response, not measured species constants.
      const omega = clamp(23 / Math.sqrt(length), 13, 47)
      this.blades.set(id, {
        at: this.start + 4 * j, flip, load: 0, frame: -1,
        mass: Math.max(110, 26000 * length * width),
        travel: clamp(.031 * length, .006, .023),
        rib: mode(omega, .25), twist: mode(1.46 * omega, .29),
      })
    }
    brush.data = brush.rotations.image.data = data
    brush.rotations.image.height = height
    brush.rotations.needsUpdate = true
  }
  hit(id, speed, massMg, u, v) {
    const a = this.blades.get(id)
    if (!a || !(massMg > 0 && Math.abs(speed) > 0)) return
    const mass = a.mass * (1 + .33 * a.load) + massMg
    const dv = Math.abs(speed) * massMg / mass * clamp(v)
    if (!dv) return
    a.rib.v += dv
    a.twist.v += dv * a.flip * (2 * clamp(u) - 1)
    this.active.add(a)
  }
  setLoad(id, wetness) {
    const a = this.blades.get(id)
    if (!a || a.load === wetness) return
    a.load = clamp(wetness)
    this.active.add(a)
  }
  live(id) {
    const a = this.blades.get(id)
    if (!a) return false
    const { data } = this.brush
    return !!(data[a.at] || data[a.at + 1] || data[a.at + 3] % 4096)
  }
  bend(id, wind, u = .5, v = 1, film = 0) {
    const a = this.blades.get(id)
    if (!a) return 0
    const { data } = this.brush
    const sag = data[a.at] + data[a.at + 1] * (2 * u - 1) * (4 * v * (1 - v))
    return wind * clamp(.017 * film + sag, -.043, .043)
  }
  beginFrame() {
    this.frame++
    this.range.w = this.active.size ? 1 : 0
  }
  step(t) {
    if (this.time === t) return
    const dt = this.time === null ? 0 : Math.round((t - this.time) * 1e6) * 1e-6
    this.time = t
    if (dt <= 0 || !this.active.size) return
    this.range.w = 2
    const { data } = this.brush
    let changed = false
    for (const a of this.active) {
      const { at, rib, twist, load } = a
      // The previous *displayed* pose survives multiple catch-up ticks.
      if (a.frame !== this.frame) {
        a.previous = data[at]
        a.previousTwist = Math.round(100000 * data[at + 1])
        a.frame = this.frame
      }
      swing(rib, dt, load * a.travel, .032)
      swing(twist, dt, 0, .011)
      const x = Math.fround(rib.x), y = Math.fround(twist.x)
      // Signed previous twist in 10 µm steps and 12 bits of wetness.
      // The combined integer is exactly representable in a float texel.
      const packed = 4096 * a.previousTwist + Math.round(4095 * load)
      if (!load && !x && !y && !rib.v && !twist.v && !a.previous && !a.previousTwist)
        this.active.delete(a)
      if (data[at] === x && data[at + 1] === y &&
          data[at + 2] === a.previous && data[at + 3] === packed) continue
      data[at] = x
      data[at + 1] = y
      data[at + 2] = a.previous
      data[at + 3] = packed
      changed = true
    }
    if (changed) this.publish()
  }
  publish() {
    this.version++
    if (this.dirty) return
    this.dirty = true
    this.brush.upload()
  }
  reset() {
    this.time = null
    this.range.w = 0
    if (!this.active.size) return
    for (const a of this.active) {
      a.load = a.rib.x = a.rib.v = a.twist.x = a.twist.v = 0
      a.frame = -1
    }
    this.active.clear()
    this.brush.data.fill(0, this.start, this.start + this.count)
    this.publish()
  }
}
