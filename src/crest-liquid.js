import { smooth } from './coast.js'
import { supportRadius } from './particle-pressure.js'
import { faceScale } from './swash-roller.js'

const dt = 1 / 60, g = 9.81
const { min, max, abs, floor } = Math

// Resolve only the upper part that overtakes a breaking wave. These are
// volume-weighted samples of the existing shallow column. Counting them
// as another source of water or momentum would raise the beach twice.
export class CrestLiquid {
  constructor(pressure, trapped) {
    this.pressure = pressure
    this.trapped = trapped
    this.live = []
    this.reset()
  }
  reset() {
    this.count = 0
    this.stats = { released: 0, compressed: 0, returned: 0, blocked: 0, peak: 0 }
  }
  release(pool, layer) {
    if (!layer || layer.t !== pool.time || !layer.end) return
    // The sheet now moves on the water clock. Leave its sill sample for
    // spray but retire the independent ballistic triangles.
    layer.end = 0
    const { dx, model } = pool
    const { xyz, velocity, air } = layer
    for (let j = 0; j < layer.count && this.count < this.pressure.capacity; j++) {
      if (!air[j]) continue
      const k = 3 * j, x = xyz[k], z = xyz[k + 2]
      const i = pool.index(x, z)
      if (!wet(pool, i)) continue
      const head = velocity[k + 1] ** 2 / (2 * g)
      const thickness = min(0.45 * model.depth[i], 0.44 * dx, head)
      const p = this.live[this.count] ??= {}
      p.layer = layer
      p.j = j
      // Four samples share a cell. Follow the bulk column as a reference
      // so uniform translation alone cannot push out a second crest.
      p.volume = 0.25 * dx * dx * thickness
      p.x = p.baseX = x
      p.z = p.baseZ = z
      p.y = xyz[k + 1]
      p.gap = 0
      this.count++
      this.stats.released++
    }
    this.stats.peak = max(this.stats.peak, this.count)
  }
  advance(pool) {
    if (!this.count) return
    // Two pressure steps between consecutive 30 Hz column solutions.
    // Share the waterfall's 3D projection at a local support radius less
    // than one sand cell, so a solid row always separates the two sides.
    const scale = supportRadius / (0.78 * pool.dx)
    this.project(pool, scale, 0.5)
    if (this.count) this.project(pool, scale, 1)
  }
  project(pool, scale, fraction) {
    const { pressure, live, stats } = this
    const { input } = pressure
    const { model, previousDepth, bounds, w } = pool
    const { u, v, bed, depth } = model
    const t = pool.time - (1 - fraction) / 30
    let n = 0
    for (let a = 0; a < this.count; a++) {
      const p = live[a]
      if (t - p.layer.t > 0.3) continue
      const vel = p.layer.velocity, k = 3 * p.j
      const i = pool.index(p.x, p.z)
      if (!wet(pool, i)) continue
      const x = p.x + dt * vel[k], z = p.z + dt * vel[k + 2]
      const y = p.y + dt * (vel[k + 1] - 0.5 * g * dt)
      const j = pool.index(x, z)
      // Reject a diagonal shortcut around the corner of a stone before
      // the neighbour search. No pressure can originate in a blocked cell.
      if (!connected(pool, i, j)) {
        stats.blocked++
        continue
      }
      const r = 8 * n
      input[r] = (x - bounds.left) * scale
      input[r + 1] = y * scale
      input[r + 2] = (z - bounds.south) * scale
      input[r + 3] = p.volume * scale ** 3
      input[r + 4] = vel[k] * scale
      input[r + 5] = (vel[k + 1] - g * dt) * scale
      input[r + 6] = vel[k + 2] * scale
      // A pair can approach across a blocked diagonal without either
      // sample changing cell. Close both corners touching each dry face.
      const mask = (wet(pool, j - 1) ? 0 : 5) | (wet(pool, j + 1) ? 0 : 10) |
                   (wet(pool, j - w) ? 0 : 3) | (wet(pool, j + w) ? 0 : 12)
      input[r + 7] = 16 * j + mask
      p.baseX += dt * u[i]
      p.baseZ += dt * v[i]
      live[a] = live[n]
      live[n++] = p
    }
    this.count = 0
    if (!n) return
    pressure.prepare(n, w)
    const delta = pressure.solve()
    for (let a = 0; a < n; a++) {
      const p = live[a], r = 4 * a
      const { layer, j } = p, vel = layer.velocity, k = 3 * j
      if (delta[r + 3] > 1) stats.compressed++
      vel[k] += delta[r] / scale
      vel[k + 1] += delta[r + 1] / scale - g * dt
      vel[k + 2] += delta[r + 2] / scale
      const x = p.x + dt * vel[k], z = p.z + dt * vel[k + 2]
      const y = p.y + dt * (vel[k + 1] + 0.5 * g * dt)
      const i = pool.index(x, z)
      if (!connected(pool, pool.index(p.x, p.z), i)) {
        stats.blocked++
        continue
      }
      // Intersect the moving water surface, excluding buried or exposed
      // neighbours. The waterline texture may still contain last frame.
      const sx = (x - bounds.left) / pool.dx - 0.5, sz = (z - bounds.south) / pool.dx - 0.5
      const l = floor(sx) + floor(sz) * w
      let sum = 0, surface = 0
      for (let corner = 0; corner < 4; corner++) {
        const b = l + (corner & 1) + (corner >> 1) * w
        if (!connected(pool, i, b)) continue
        const weight = (1 - abs(sx - b % w)) * (1 - abs(sz - floor(b / w)))
        sum += weight
        surface += weight * (bed[b] + previousDepth[b] + fraction * (depth[b] - previousDepth[b]))
      }
      p.gap = y - surface / sum
      if (p.gap <= 0) {
        // The velocity already includes gravity and pressure at landing.
        this.trapped.take(pool, i, x, z, layer, j, 0, t)
        stats.returned++
        continue
      }
      p.x = x
      p.y = y
      p.z = z
      live[a] = live[this.count]
      live[this.count++] = p
    }
  }
  shape(pool) {
    // Project a moving overhang onto the continuous water mesh. Share
    // the displacement between neighbouring faces as the lip crosses
    // the grid. Only the height difference travels into the atlas.
    const { dx, w, bounds } = pool
    for (let a = 0; a < this.count; a++) {
      const p = this.live[a]
      if (p.gap <= 0) continue
      const x = (p.x - bounds.left) / dx - 0.5, z = (p.z - bounds.south) / dx - 0.5
      const u = x - floor(x), v = z - floor(z), i = floor(x) + w * floor(z)
      const key = pool.index(p.x, p.z)
      if (!wet(pool, key)) continue
      const sx = (p.x - p.baseX) / dx, sz = (p.z - p.baseZ) / dx
      const q = p.volume / (dx * dx * faceScale) * smooth(0, 0.03, p.gap) / max(1, abs(sx) + abs(sz))
      for (let corner = 0; corner < 4; corner++) {
        const j = i + (corner & 1) + (corner >> 1) * w
        if (!connected(pool, key, j)) continue
        const share = q * (corner & 1 ? u : 1 - u) * (corner & 2 ? v : 1 - v)
        shift(pool, j - Math.sign(sx), j, share * abs(sx))
        shift(pool, j - w * Math.sign(sz), j, share * abs(sz))
      }
    }
  }
}

function wet(pool, i) {
  return pool.weight[i] > 0 && !pool.solid[i] && pool.model.depth[i] >= 0.004
}

function connected(pool, i, j) {
  if (!wet(pool, j)) return false
  if (i === j) return true
  const dx = j % pool.w - i % pool.w, dz = j - i - dx
  if (abs(dx) > 1 || abs(dz) > pool.w) return false
  return !dx || !dz || (wet(pool, i + dx) && wet(pool, i + dz))
}

function shift(pool, from, to, amount) {
  if (amount < 0.5 || !connected(pool, to, from)) return
  const { roller, w, weight } = pool, { relief } = roller
  const cut = 4 * from, fill = 4 * to + 1
  const room = min(120, floor(0.12 * (pool.model.depth[from] - 0.004) / faceScale))
  const q = min(Math.round(amount * min(weight[from], weight[to])), room - relief[cut], 140 - relief[fill])
  if (q <= 0) return
  relief[cut] += q
  relief[fill] += q
  roller.firstRow = min(roller.firstRow, floor(min(from, to) / w))
  roller.endRow = max(roller.endRow, floor(max(from, to) / w) + 1)
}
