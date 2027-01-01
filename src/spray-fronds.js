import { Vector3, Vector4 } from 'three'
import { maxLiveTicks, rate } from './cascade.js'
import { clamp } from './coast.js'
import { falls } from './jungle-creek.js'
import { mode, swing } from './leaf-bend.js'

const g = 9.81, dt = 1 / rate
const cell = x => Math.floor(x * 4)
const key = (x, y, z) => x + 256 * (y + 256 * z)

// Register the exposed tips at planting, independently of the player's
// contact mesh. The same blade may have several sites but only one spring.
export class SprayFronds {
  constructor(brush) {
    this.brush = brush
    this.range = new Vector4(1, 0, 0, 0)
    this.blades = new Map()
    this.grid = new Map()
    this.air = []
    this.active = new Set()
    this.near = Infinity
    this.point = new Vector3()
  }
  sample(id, x, y, z, radius) {
    if (x < falls.x - 4 || x > falls.x + .5 || Math.abs(z - falls.z) > 2.3 ||
        y <= falls.y || y > falls.y + falls.drop + 1) return
    const hinge = this.brush.hinges[id]
    const length = this.point.set(x, y, z).distanceTo(hinge.pivot)
    if (length < .06) return
    let blade = this.blades.get(id)
    if (!blade) {
      blade = { hinge, length: 0, load: 0 }
      this.blades.set(id, blade)
    }
    blade.length = Math.max(blade.length, length)
    const site = { blade, x, y, z, radius, length }
    // Pad for a full bend, droplet radius and half a flight step.
    const r = radius + .11
    this.near = Math.min(this.near, Math.abs(z - falls.z) - r)
    for (let i = cell(x - r); i <= cell(x + r); i++)
      for (let j = cell(y - r); j <= cell(y + r); j++)
        for (let k = cell(z - r); k <= cell(z + r); k++) {
          const index = key(i, j, k)
          if (!this.grid.has(index)) this.grid.set(index, [])
          this.grid.get(index).push(site)
        }
  }
  // Append a sparse hinge lookup and one dynamic texel per local blade
  // after the rain table. Keep player contact, rain and spray independent.
  setup(colliders = []) {
    if (!this.blades.size) return
    this.banks = colliders.filter(o => o.creek && !o.cascade && o.shape &&
      o.x > falls.x - 5 && Math.abs(o.z - falls.z) < 4).map(o => o.shape)
    const { brush, blades } = this
    const { width, height } = brush.rotations.image
    const first = Math.min(...blades.keys()), last = Math.max(...blades.keys())
    const row = height + Math.ceil((last - first + 1) / (4 * width))
    // The final four texels are shared by every local blade. Store the
    // lookup bounds and the three strike regions once per water tick.
    const rows = row + Math.ceil((blades.size + 4) / width)
    const data = new Float32Array(4 * width * rows)
    data.set(brush.data)
    this.range.set(first, 0, height, row)
    this.start = row * width * 4
    this.count = data.length - this.start
    this.header = data.length - 16
    let index = 0
    for (const [id, blade] of blades) {
      blade.at = this.start + 4 * index
      data[4 * width * height + id - first] = ++index
      const p = blade.hinge.pivot
      const seed = Math.abs(Math.sin(p.x * 91 + p.z * 103 + blade.length * 37))
      // Tune stiffness, effective mass (mg) and drainage to size. Short
      // pinnae ring faster and take less momentum to deflect.
      blade.rib = mode(clamp(21 / Math.sqrt(blade.length), 24, 48) + 6 * seed, .21 + .07 * seed)
      blade.mass = 85 + 1200 * blade.length ** 2
      blade.drain = Math.exp(-dt * (1.25 + .83 * seed))
    }
    brush.data = brush.rotations.image.data = data
    brush.rotations.image.height = rows
    brush.rotations.needsUpdate = true
  }
  // The cascade handles its shelves. The surrounding bank blocks are in
  // the walking survey. Only retrace paths to a confirmed leaf candidate.
  screened(e, age) {
    for (let t = age; t > 0; t -= dt) {
      const x = e.x + t * e.vx, z = e.z + t * e.vz, y = e.y + t * (e.vy - .5 * g * t)
      for (const shape of this.banks) {
        const { min, max } = shape.bounds
        if (y < min.y || y > max.y || x < min.x || x > max.x || z < min.z || z > max.z) continue
        if (shape.height(x, z) >= y) return true
      }
    }
    return false
  }
  // Sweep the same ballistic chord as the cascade. Stop at the first
  // sample reached and discard paths intercepted by rock, water or a body.
  fly(flow, e, time) {
    const end = time - e.t
    if (end <= 0) return true
    const start = Math.max(0, end - dt)
    const x = e.x + start * e.vx, z = e.z + start * e.vz
    const y = e.y + start * (e.vy - .5 * g * start)
    const dx = (end - start) * e.vx, dz = (end - start) * e.vz
    const dy = (end - start) * (e.vy - .5 * g * (start + end))
    const candidates = this.grid.get(key(cell(x + dx * .5), cell(y + dy * .5), cell(z + dz * .5)))
    let first = 1, hit
    if (candidates) {
      const d2 = dx * dx + dy * dy + dz * dz
      for (const s of candidates) {
        const { hinge, rib, length } = s.blade
        const p = this.point.set(s.x, s.y, s.z)
        if (hinge.angle.lengthSq()) p.sub(hinge.pivot).applyQuaternion(hinge.rotation).add(hinge.pivot)
        p.y -= rib.x * (s.length / length) ** 2
        const u = p.x - x, v = p.y - y, w = p.z - z
        const along = u * dx + v * dy + w * dz
        const gap = u * u + v * v + w * w - (s.radius + e.r) ** 2
        const disc = along * along - d2 * gap
        if (gap > 0 && (along <= 0 || disc < 0)) continue
        const fraction = gap <= 0 ? 0 : (along - Math.sqrt(disc)) / d2
        if (fraction > first) continue
        first = fraction
        hit = s
      }
    }
    const age = start + first * (end - start)
    if (flow.landed(e, age, e.vy <= g * age)) return false
    if (!hit) return y + dy > falls.y || e.vy > g * end
    if (this.screened(e, age)) return false
    const a = hit.blade
    const mass = 4e9 * Math.PI / 3 * e.r ** 3
    const speed = g * age - e.vy
    a.rib.v += speed * mass / (a.mass + mass) * (hit.length / a.length) ** 2
    a.load = Math.min(1, a.load + mass / (45 + 110 * a.length))
    this.active.add(a)
    return false
  }
  step(flow, foam = 1) {
    const { tick, events } = flow
    if (!this.blades.size || (tick === this.tick && foam === this.foam)) return
    if (tick === undefined || tick < this.tick || tick - this.tick > maxLiveTicks) this.reset()
    if (tick === undefined) return
    const { data } = this.brush
    let index = 0
    while (index < events.length && events[index].i <= this.tick) index++
    for (let i = (this.tick ?? (events[0]?.i ?? tick) - 1) + 1; i <= tick; i++) {
      while (index < events.length && events[index].i <= i) {
        const e = events[index++]
        if (e.remaining !== undefined || e.vy <= 0) continue
        const life = (e.vy + Math.sqrt(e.vy ** 2 + 2 * g * Math.max(0, e.y - falls.y))) / g
        if (Math.abs(e.z - falls.z) + Math.abs(e.vz) * life >= this.near) this.air.push(e)
      }
      let count = 0
      for (const e of this.air) if (this.fly(flow, e, i / rate)) this.air[count++] = e
      this.air.length = count
      for (const a of this.active) {
        const { at, rib } = a
        if (a.frame !== tick) {
          data[at + 1] = data[at]
          a.frame = tick
        }
        a.load *= a.drain
        if (a.load < .002) a.load = 0
        swing(rib, dt, .003 * a.load, Math.min(.024, .14 * a.length))
        data[at] = rib.x
        data[at + 2] = a.load
        data[at + 3] = 1 / a.length
        if (!a.load && !rib.x && !rib.v && !data[at + 1]) this.active.delete(a)
      }
    }
    this.tick = tick
    this.foam = foam
    const sources = flow.drips?.sources
    if (this.active.size || this.range.y || sources) {
      this.range.y = 0
      for (const a of this.active) this.range.y = Math.max(this.range.y, a.hinge.id)
      this.range.toArray(data, this.header)
      if (sources) for (let i = 0; i < 3; i++) {
        const offset = this.header + 4 * (1 + i)
        sources[i].toArray(data, offset)
        data[offset + 3] *= clamp(foam, 0, 1)
      }
      this.dirty = true
      this.brush.upload()
    }
  }
  reset() {
    const initialized = this.tick !== undefined
    this.tick = undefined
    this.air.length = 0
    if (!initialized) return
    for (const a of this.active) {
      a.frame = undefined
      a.load = a.rib.x = a.rib.v = 0
    }
    this.active.clear()
    this.range.y = 0
    this.brush.data.fill(0, this.start, this.start + this.count)
    this.dirty = true
    this.brush.upload()
  }
}
