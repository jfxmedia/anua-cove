import { land, rng, smooth } from './coast.js'

// A sparse sample of connected pores in the top few mm of sand.
// Jitter in world metres so a moving survey doesn't move the outlets.
// Infiltration displaces air, but only a wet seal can hold pressure.
const pitch = 0.25
const seal = 0.003
const open = 0.0018

export class SandVents {
  constructor() {
    this.sites = []
  }
  index(pool) {
    const { left, south, width, span } = pool.bounds
    const old = new Map(this.sites.map(s => [s.key, s]))
    this.sites.length = 0
    for (let b = Math.floor(south / pitch); b * pitch < south + span; b++) {
      for (let a = Math.floor(left / pitch); a * pitch < left + width; a++) {
        const key = (a << 16) ^ (b & 65535)
        const random = rng(Math.imul(a, 73856093) ^ Math.imul(b, 19349663))
        const x = (a + random()) * pitch, z = (b + random()) * pitch
        const i = pool.index(x, z)
        if (i < 0 || pool.weight[i] < 1 || pool.solid[i] || pool.base[i] <= 0.01 ||
            pool.base[i] > 0.32 || pool.permeability[i] < random()) continue
        let site = old.get(key)
        if (!site) {
          const y = land(x, z)
          const sx = (land(x - 0.04, z) - land(x + 0.04, z)) / 0.08
          const sz = (land(x, z - 0.04) - land(x, z + 0.04)) / 0.08
          if (y <= 0 || sx * sx + sz * sz > 0.35 ** 2) continue
          site = { key, x, z, y, sx, sz, seed: random(), age: -1, charge: 0, vx: 0, vz: 0 }
        }
        site.i = i
        this.sites.push(site)
      }
    }
  }
  reset() {
    for (const s of this.sites) {
      s.age = -1
      s.charge = s.vx = s.vz = 0
    }
  }
  advance(pool) {
    const { dt, model, drainLimits } = pool
    const { depth, u, v } = model
    for (const s of this.sites) {
      const i = s.i
      const d = depth[i]
      if (d > seal) {
        // A new sheet drowns the old plume. While sealed, all of the
        // drain limit was met. Retain the last direction of runoff.
        s.age = -1
        s.charge = Math.min(0.004, s.charge + drainLimits[i])
        const follow = Math.min(1, 16 * dt)
        s.vx += follow * (u[i] - s.vx)
        s.vz += follow * (v[i] - s.vz)
      } else if (s.age >= 0) {
        s.age += dt
        if (s.age > s.duration + 0.55) s.age = -1
      } else if (d < open && s.charge) {
        // A finite displaced volume feeds a short train through the
        // remaining film. A barely wetted patch leaves no visible air.
        if (s.charge > 0.00045) {
          s.age = 0
          s.duration = s.charge / (0.0046 + 0.0028 * s.seed)
          const vx = 0.45 * s.vx + s.sx, vz = 0.45 * s.vz + s.sz
          const scale = 0.23 / Math.max(0.18, Math.hypot(vx, vz))
          s.dx = vx * scale
          s.dz = vz * scale
        }
        s.charge = s.vx = s.vz = 0
      }
    }
  }
  // Use the existing lit, depth-tested bubble shells. Each parcel grows
  // at the outlet, drifts downhill with the thinning film and bursts.
  // Evaluate from simulation age, independent of frame or camera rate.
  draw(pool, clusters, at, limit) {
    const { depth } = pool.model
    for (const s of this.sites) {
      if (s.age < 0 || depth[s.i] > open || pool.sample(pool.waterline, s.x, s.z) > s.y) continue
      const interval = 0.034 + 0.022 * s.seed
      const end = Math.min(s.duration, s.age)
      for (let j = Math.max(0, Math.ceil((s.age - 0.55) / interval)); j * interval <= end; j++) {
        if (at >= limit) return at
        const t = s.age - j * interval
        const seed = (s.seed + j * 0.618034) % 1
        const life = 0.3 + 0.25 * seed
        if (t >= life) continue
        const size = smooth(0, 0.055, t) * (1 - smooth(0.52 * life, life, t))
        const radius = (0.006 + 0.009 * seed) * Math.sqrt(size)
        if (radius < 0.002) continue
        const turn = (seed - 0.5) * 0.37
        const x = s.x + t * (s.dx - turn * s.dz)
        const z = s.z + t * (s.dz + turn * s.dx)
        const i = pool.index(x, z)
        if (i < 0 || pool.solid[i] || depth[i] > seal) continue
        const y = pool.sample(pool.base, x, z)
        if (pool.sample(pool.waterline, x, z) > y + 0.001) continue
        clusters.parcel.setXYZW(at, x, y + 0.001, z, radius)
        clusters.roll.setXYZW(at, 1, 0, -2 * Math.PI * seed, seed)
        clusters.left.setXYZW(at, 0, 0, 0, 0)
        clusters.right.setXYZW(at, 0, 0, 0, 0)
        // Negative marks a compact sand cluster for subpixel culling.
        clusters.foam.setXYZW(at++, size, 0, 0.004, -1)
      }
    }
    return at
  }
}
