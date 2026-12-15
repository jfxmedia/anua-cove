// Independent catchment for the inlet experiment. All dimensions in metres.
// Positive Z points upstream. Only the boundary strips exchange water with the ocean and creek.
import { ShallowWater } from '../src/shallow-water.js'
import { clamp, rng, smooth } from '../src/coast.js'

const { hypot, sin, cos, min, max, abs } = Math
export const w = 64,
  h = 100,
  cell = 0.16,
  west = (-w * cell) / 2,
  south = -6
export const dt = 1 / 60
export const fork = { x: -2.14, y: 0.19, z: 1.05, yaw: 0.27, length: 3.06 }
export const boulders = [
  // x, z, radius at the wet line, rise
  [-1.79, -0.62, 0.54, 0.68],
  [1.92, -2.15, 0.75, 0.93],
  [1.15, -2.64, 0.32, 0.4],
  [-2.34, 2.7, 0.51, 0.6],
  [1.74, 3.38, 0.37, 0.41],
  [1.34, 5.92, 0.62, 0.8],
  [-0.69, 6.77, 0.36, 0.48],
  [-2.96, -3.45, 0.97, 1.3],
]
export const center = (z) => 0.28 * sin(z * 0.82) + 0.44 * smooth(3, 9, z)
export const width = (z) => 2.28 + 0.15 * cos(z * 1.52) - 0.88 * smooth(2, 7, z) + 0.42 * max(0, -z - 1)
export function ground(x, z) {
  const edge = abs(x - center(z)) - width(z)
  const channel = -0.52 + 0.105 * sin(z * 1.18) + 0.07 * cos(x * 2.84 + z * 0.86)
  const bank = channel + (0.62 - channel) * smooth(-1.46, 1.48, edge)
  const shelf = -0.62 + 1.31 * smooth(-6, -0.26, z)
  return (
    min(bank, shelf) +
    0.05 * sin(3.68 * x + z * 1.55) * sin(2.5 * z - x * 0.4) +
    0.023 * cos(x * 6.2 + z * 3.1)
  )
}

export function index(x, z) {
  return (
    clamp(Math.floor((x - west) / cell), 0, w - 1) + w * clamp(Math.floor((z - south) / cell), 0, h - 1)
  )
}

export function swell(x, z, t, squall) {
  return (
    (1 + 0.94 * squall) *
    (0.064 * sin(z * 1.43 - t * 3.34 + 0.45 * sin(x * 0.75)) +
      0.032 * sin(z * 2.39 + x * 0.72 - t * 4.66) +
      0.023 * sin(z * 0.74 - x * 0.22 - t * 2.25))
  )
}

// Distance from the partly submerged trunk used by the debris and hydraulic sill.
export function limb(x, z) {
  const dx = x - fork.x,
    dz = z - fork.z
  const a = clamp(dx * cos(fork.yaw) - dz * sin(fork.yaw), 0, fork.length)
  return hypot(dx - a * cos(fork.yaw), dz + a * sin(fork.yaw))
}

export class Inlet {
  constructor() {
    this.flow = new ShallowWater(w, h, cell)
    this.random = rng(120321)
    this.tick = 0
    this.stormAt = -Infinity
    this.impact = -Infinity
    this.rain = 0
    this.fall = 0
    this.down = false
    this.events = []
    this.exchange = 0
    this.foam = new Float32Array(w * h)
    this.nextFoam = new Float32Array(w * h)
    this.film = new Float32Array(w * h).fill(-1)
    this.movingBed = []
    this.inlets = []
    const f = this.flow
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const x = west + (i + 0.5) * cell,
          z = south + (j + 0.5) * cell,
          k = j * w + i
        let bed = ground(x, z)
        for (const [bx, bz, r, rise] of boulders) {
          bed = max(bed, rise * (1 - (hypot(x - bx, z - bz) / r) ** 2))
        }
        f.bed[k] = bed
        const weight = 1 - smooth(0.09, 0.29, limb(x, z))
        if (weight > 0 && bed < -0.035) this.movingBed.push({ k, x, z, bed, weight })
        if (j < 5 || j >= h - 4)
          this.inlets.push({ k, x, z, sea: j < 5, weight: j < 5 ? (5 - j) / 5 : (j - h + 5) / 4 })
      }
    f.reset()
    // Spin up a repeatable stream before releasing leaves and wildlife.
    this.tick = -90
    while (this.tick < 0) this.advanceWater()
    this.exchange = 0
    this.initial = f.volume()
    this.leaves = Array.from({ length: 24 }, (_, id) => this.leaf(id, -4 + 13 * this.random()))
    this.fish = Array.from({ length: 4 }, (_, id) => ({
      id,
      x: -0.68 + id * 0.32,
      z: -0.96 + id * 0.51,
      heading: id * 1.3,
      speed: 0.3,
      phase: id * 3.7,
      mode: 'cruise',
    }))
  }
  get time() {
    return this.tick * dt
  }
  get age() {
    return this.time - this.stormAt
  }
  get pitch() {
    return 1.2 - 1.237 * this.fall ** 2
  }
  get submerged() {
    return smooth(0.79, 1, this.fall)
  }
  storm() {
    this.stormAt = this.time
    this.dropAt = this.tick + 210
    this.down = false
  }
  changeBranch() {
    this.dropAt = null
    this.down = !this.down
  }
  leaf(id, z = 8.7) {
    return {
      id,
      x: center(z) + (this.random() - 0.5) * 1.82,
      z,
      turn: this.random() * 6.28,
      stuck: false,
    }
  }
  // A local radial impulse changes momentum, never water volume.
  disturb(x, z, strength = 1) {
    this.events.push({ x, z, start: this.time, strength })
    if (this.events.length > 12) this.events.shift()
    const f = this.flow
    for (
      let j = max(0, Math.floor((z - south) / cell) - 4);
      j < min(h, Math.floor((z - south) / cell) + 5);
      j++
    ) {
      for (
        let i = max(0, Math.floor((x - west) / cell) - 4);
        i < min(w, Math.floor((x - west) / cell) + 5);
        i++
      ) {
        const dx = west + (i + 0.5) * cell - x,
          dz = south + (j + 0.5) * cell - z,
          k = i + j * w
        if (f.depth[k] < 0.01) continue
        const force = 5 * strength * Math.exp(-13 * (dx * dx + dz * dz))
        f.u[k] += force * dx
        f.v[k] += force * dz
        this.foam[k] = min(1, this.foam[k] + force * 0.14)
        f.c[k] = min(1, f.c[k] + force * 0.06)
      }
    }
  }
  advanceWater() {
    this.tick++
    const t = this.time,
      f = this.flow
    this.rain = smooth(0, 4, this.age) * (1 - smooth(10, 18, this.age))
    const surge = 0.145 * smooth(1.5, 6, this.age) * (1 - smooth(9, 17, this.age))
    if (this.tick === this.dropAt) this.down = true
    const last = this.submerged
    this.fall = clamp(this.fall + (this.down ? 1 : -1) / 57)
    const now = this.submerged
    // Raising the sill carries the same column of water upward. The finite
    // volume solver redistributes it along the trunk and through the open gap.
    if (now !== last) {
      for (const { k, bed, weight } of this.movingBed) {
        f.bed[k] = bed + (-0.035 - bed) * weight * now
        if (now > last && f.depth[k] > 0.01) f.c[k] = min(1, f.c[k] + (now - last) * weight * 1.55)
      }
      if (now >= 0.99 && last < 0.99) {
        this.impact = t
        for (const a of [0.65, 1.37, 2.03, 2.78])
          this.disturb(fork.x + a * cos(fork.yaw), fork.z - a * sin(fork.yaw), 1.45)
      }
    }
    for (const { k, x, z, sea, weight } of this.inlets) {
      const wave = sea ? swell(x, z, t, this.rain) : 0
      const level = sea ? surge + wave : 0.103 + surge + 0.072 * this.rain
      const dh = (max(0, level - f.bed[k]) - f.depth[k]) * 0.4 * weight
      if (dh > 0) f.c[k] *= f.depth[k] / (f.depth[k] + dh)
      f.depth[k] += dh
      this.exchange += dh * cell * cell
      f.u[k] *= 1 - 0.16 * weight
      const speed = sea ? wave * 3.4 : -0.44 - 0.63 * this.rain
      f.v[k] += (speed - f.v[k]) * 0.21 * weight
    }
    f.advance(dt)
    for (let k = 0; k < f.n; k++) {
      f.c[k] *= 0.998
      // Keep the local high-water mark as a film, draining by 3 cm/s.
      this.film[k] = max(-1, this.film[k] - 0.03 * dt, f.depth[k] > 0.002 ? f.bed[k] + f.depth[k] : -1)
      if (f.depth[k] < 0.002) {
        this.nextFoam[k] = 0
        continue
      }
      const speed2 = f.u[k] ** 2 + f.v[k] ** 2
      const broken = f.depth[k] < 0.2 ? max(0, speed2 - 0.23) * 0.034 : 0
      // First-order upwind transport for the short-lived surface foam.
      const x = k % w
      const prevX = clamp(x - Math.sign(f.u[k]), 0, w - 1) - x + k
      const prevZ = clamp(k - w * Math.sign(f.v[k]), x, f.n - w + x)
      const here = this.foam[k]
      const advected =
        here +
        (dt / cell) * (abs(f.u[k]) * (this.foam[prevX] - here) + abs(f.v[k]) * (this.foam[prevZ] - here))
      this.nextFoam[k] = min(1, 0.974 * advected + broken)
    }
    const previous = this.foam
    this.foam = this.nextFoam
    this.nextFoam = previous
  }
  // Gameplay and the camera sample the same surface as the water vertices.
  level(x, z) {
    const a = clamp((x - west) / cell - 0.5, 0, w - 1.001),
      b = clamp((z - south) / cell - 0.5, 0, h - 1.001)
    const i = Math.floor(a),
      j = Math.floor(b),
      k = i + j * w,
      f = this.flow
    const row = (p) => (f.depth[p] + f.bed[p]) * (1 - a + i) + (f.depth[p + 1] + f.bed[p + 1]) * (a - i)
    return row(k) * (1 - b + j) + row(k + w) * (b - j)
  }
  step() {
    this.advanceWater()
    const f = this.flow
    while (this.events.length && this.time - this.events[0].start > 2) this.events.shift()
    for (const l of this.leaves) {
      const k = index(l.x, l.z)
      const dx = f.u[k] * dt,
        dz = (f.v[k] - 0.06) * dt
      const nx = l.x + dx,
        nz = l.z + dz
      l.stuck = this.submerged > 0.65 && limb(nx, nz) < 0.19
      if (l.stuck) {
        // A stranded leaf can slide along the upstream bark and escape around the fork.
        l.x += max(0, dx) * 0.42
      } else if (nz < south + 0.45 || nz > 9.5 || f.depth[index(nx, nz)] < 0.018) {
        Object.assign(l, this.leaf(l.id))
      } else {
        l.x = nx
        l.z = nz
        l.turn += dt * (0.29 * sin(l.id + this.time) + 0.4 * f.u[k])
      }
    }
    for (const fish of this.fish) this.swim(fish)
  }
  swim(fish) {
    const { x, z, id } = fish,
      t = this.time,
      f = this.flow,
      k = index(x, z)
    const shelter = this.submerged > 0.65
    // Patrol a pool, then favour slower water downstream of the fallen fork.
    let tx = shelter ? -0.46 + 0.36 * cos(id * 2 + t) : 0.72 * sin(0.84 * t + id * 1.86)
    let tz = shelter ? -0.58 + 0.32 * sin(t + id * 2) : 0.12 + 1.58 * cos(0.63 * t + id * 1.57)
    fish.mode = shelter ? 'shelter' : 'cruise'
    for (const hit of this.events) {
      const age = t - hit.start,
        d = hypot(x - hit.x, z - hit.z)
      if (age < 0.85 && d < 1.9) {
        tx = x + (x - hit.x) * 3
        tz = z + (z - hit.z) * 3
        fish.mode = 'dart'
        break
      }
    }
    for (const other of this.fish) {
      if (other === fish) continue
      const vx = x - other.x,
        vz = z - other.z
      if (vx * vx + vz * vz < 0.12) {
        tx += 2 * vx
        tz += 2 * vz
      }
    }
    const dart = fish.mode === 'dart'
    const bearing = Math.atan2(tx - x, tz - z)
    // Steer around shallows. Score candidate headings by depth and current,
    // retaining a turn limit so the body swings before the tail follows.
    let best = -Infinity,
      turn = 0
    for (let j = -4; j <= 4; j++) {
      const a = fish.heading + j * 0.61
      const q = index(x + 0.32 * sin(a), z + 0.32 * cos(a))
      const score =
        cos(a - bearing) -
        0.045 * abs(j) -
        max(0, 0.29 - f.depth[q]) * 14 -
        (shelter && !dart ? 0.32 : 0) * (f.u[q] ** 2 + f.v[q] ** 2)
      if (score > best) {
        best = score
        turn = j * 0.61
      }
    }
    fish.heading += clamp(turn, -0.115, 0.115)
    fish.speed += ((dart ? 1.62 : 0.22 + min(0.44, hypot(tx - x, tz - z) * 0.35)) - fish.speed) * 0.11
    const nx = x + dt * (sin(fish.heading) * fish.speed + 0.16 * f.u[k])
    const nz = z + dt * (cos(fish.heading) * fish.speed + 0.16 * f.v[k])
    if (f.depth[index(nx, nz)] > 0.155 && abs(nx) < 1.62 && abs(nz) < 2.72) {
      fish.x = nx
      fish.z = nz
    } else fish.heading += 0.2
    fish.phase += dt * (6 + fish.speed * 12)
  }
}
