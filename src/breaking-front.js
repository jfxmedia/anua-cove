import { smooth } from './coast.js'
import { bankCapacity } from './foam-bank.js'
import { foamClusters } from './foam-clusters.js'
import { faceScale } from './swash-roller.js'
import { lipLift } from './swash-front.js'
import { sillLoad } from './sill-impact.js'
import { createPressure } from './particle-pressure.js'
import { CrestLiquid } from './crest-liquid.js'

// A batch is the skin pushed out in one local pressure step. Neighbours
// can share a film across cell boundaries, never across different impacts.
// Only the thin surface layer is tracked here. The depth solver still owns
// the entire water column and its momentum, including the jump at contact.
const gravity = 9.81
const batches = 10
const particles = 512
const capacity = particles * batches
const pockets = 384
const strandSlots = 2048
const maxClusterCell = 0.125
const { min, max, sqrt } = Math

// Bilinear coverage at the cap centre in the same three-texel-per-cell
// patch as raftField(). Read the CPU copy before the atlas upload.
function raftCover(pool, p) {
  const x = 3 * p.x + 1
  const z = 3 * p.z + 1 + pool.h
  const stride = 12 * pool.w
  const i = 4 * (x | 0) + stride * (z | 0)
  const u = x - (x | 0)
  const v = z - (z | 0)
  const a = pool.bytes
  return ((1 - v) * (a[i] * (1 - u) + a[i + 4] * u) +
    v * (a[i + stride] * (1 - u) + a[i + stride + 4] * u)) / 255
}

// Interpolate the same signed correction as beachFace on the water mesh.
// Only the exposed caps ride this optical surface. Ballistics and trapped
// air still cross the physical waterline.
function faceRelief(pool, p) {
  const { relief, firstRow, endRow } = pool.roller
  if (p.z + 1 < firstRow || p.z >= endRow) return 0
  const x = Math.floor(p.x), z = Math.floor(p.z)
  const u = p.x - x, v = p.z - z
  const a = 4 * (x + z * pool.w)
  const b = a + 4 * pool.w
  const low = (1 - u) * (relief[a + 1] - relief[a]) + u * (relief[a + 5] - relief[a + 4])
  const high = (1 - u) * (relief[b + 1] - relief[b]) + u * (relief[b + 5] - relief[b + 4])
  return faceScale * ((1 - v) * low + v * high)
}

// Sweep a bubbly neck between surviving caps. The cross section shrinks
// with drainage and extension. Both ends ride the same water as the caps.
function neck(clusters, at, p, x, y, z, cover, dx) {
  const q = p.prev
  const ax = (q.x + q.capX - p.x - p.capX) * dx
  const az = (q.z + q.capZ - p.z - p.capZ) * dx
  const ay = q.seat - y
  const span = Math.hypot(ax, ay, az)
  if (span < 0.004 || Math.abs(ay) > 0.5 * dx) return at
  const stretch = max(1, span / (dx * p.rest))
  const wet = min(p.liquid * p.packed, q.liquid * q.packed)
  // The raised neck and the surface film share the same remaining
  // cross section, even if the ends drift back together.
  const width = sqrt(p.bridge)
  const radius = 0.011 * width * sqrt(wet * p.wash / stretch)
  if (radius < 0.0012) return at
  clusters.parcel.setXYZW(at, x + 0.5 * ax, y + 0.5 * ay, z + 0.5 * az, radius)
  clusters.roll.setXYZW(at, ax / span, ay / span, az / span, p.seed)
  clusters.foam.setXYZW(at, min(cover, q.cover) * width, 1 + 0.56 * span / radius, 0, -2)
  return at + 1
}

// The lens can move independently of the player, even while paused. Test
// projected size with the current camera when compacting the draw.
function surfaceCaps(pool, clusters, at) {
  const { model, bounds, dx } = pool
  for (const p of pool.trails.live) {
    if (at >= capacity + pockets + strandSlots) break
    if (p.strand) p.cover = 0
    if (!p.cap || p.strength < 0.025) continue
    const x = bounds.left + dx * (p.x + (p.capX ?? 0) + 0.5)
    const z = bounds.south + dx * (p.z + (p.capZ ?? 0) + 0.5)
    const i = pool.index(x, z)
    if (i < 0 || pool.solid[i] || pool.weight[i] <= 0 || model.depth[i] < 0.003) continue
    // The surface shader already lifts the rolling foam. As it passes,
    // seat the emerging cap on the remaining mantle used by water.js.
    const roll = max(pool.front[i], pool.roller.air[i])
    const authority = pool.sample(pool.weight, x, z)
    const cover = authority * p.intact * smooth(0.025, 0.37, p.strength) * (1 - smooth(0.04, 0.26, roll))
    if (cover < 0.02) continue
    const y = authority < 1 ? pool.level(x, z, pool.time) : pool.sample(pool.waterline, x, z)
    const depth = pool.sample(model.depth, x, z)
    const wet = smooth(0.004, 0.024, depth) * (1 - smooth(0.14, 0.28, depth))
    // Match the surface and its sand shadow. Filter after combining
    // the two concentrations at each cell, just like the atlas.
    const a = Math.floor(p.x), b = Math.floor(p.z)
    const u = p.x - a, v = p.z - b
    const j = a + b * pool.w, k = j + pool.w
    const air = (1 - v) * ((1 - u) * pool.surfaceAir(j) + u * pool.surfaceAir(j + 1)) +
      v * ((1 - u) * pool.surfaceAir(k) + u * pool.surfaceAir(k + 1))
    const mantle = min(0.006, 0.45 * depth * air) * raftCover(pool, p)
    const face = pool.roller.relief
    const packed = ((1 - v) * ((1 - u) * face[4 * j + 2] + u * face[4 * j + 6]) +
      v * ((1 - u) * face[4 * k + 2] + u * face[4 * k + 6])) / 255
    const lip = depth < 0.066 ? lipLift(depth, air, pool.sample(pool.rise, x, z), packed) : 0
    const faceShift = faceRelief(pool, p)
    const support = faceShift > 0 ? smooth(0.001, 0.008, depth) * (1 - smooth(0.14, 0.28, depth)) : wet
    const lift = authority * (max(wet * mantle, lip) + support * faceShift)
    const height = (0.28 + 0.51 * p.liquid) * (0.4 + 0.6 * p.intact)
    // Retain the signed lift so it can fade with the mesh at draw time.
    clusters.parcel.setXYZW(at, x, y + lift, z, p.cap)
    clusters.roll.setXYZW(at, p.bendX ?? 0, p.bendZ ?? 0, 0, p.seed)
    clusters.left.setXYZW(at, p.gapX ?? 0, p.gapZ ?? 0, 0, 0)
    clusters.right.setXYZW(at, 0, 0, 0, 0)
    clusters.foam.setXYZW(at++, cover, p.liquid, lift, height)
    if (p.strand) {
      p.cover = cover
      p.seat = y + lift
      if (p.prev?.cover && at < capacity + pockets + strandSlots)
        at = neck(clusters, at, p, x, p.seat, z, cover, dx)
    }
  }
  return at
}

// Fit overlapping bubbly surfaces to the kernel height, using the
// same moving seat as the water. Only the draw depends on the camera.
function bankCaps(pool, clusters, at) {
  const { model, bank, dx, bounds } = pool
  for (const p of bank.live) {
    const { x, z, seed, height } = p
    if (p.y !== null) {
      const authority = pool.sample(pool.weight, x, z)
      if (authority <= 0) continue
      const speed = Math.hypot(p.u, p.up, p.v)
      const stretch = 1 + 0.74 * min(2, speed)
      const radius = (0.003 + 0.007 * seed) / sqrt(stretch)
      clusters.parcel.setXYZW(at, x, p.y, z, radius)
      if (speed > 1e-6) clusters.roll.setXYZW(at, p.u / speed, p.up / speed, p.v / speed, seed)
      else clusters.roll.setXYZW(at, 0, 1, 0, seed)
      clusters.foam.setXYZW(at++, 0.86 * authority, stretch, 0, -2)
      continue
    }
    const i = pool.index(x, z)
    if (i < 0 || pool.weight[i] <= 0 || model.depth[i] < 0.001) continue
    const authority = pool.sample(pool.weight, x, z)
    const depth = pool.sample(model.depth, x, z)
    const y = authority < 1 ? pool.level(x, z, pool.time) : pool.sample(pool.waterline, x, z)
    const wet = smooth(0.001, 0.006, depth) * (1 - smooth(0.12, 0.23, depth))
    const cover = authority * wet * smooth(0.001, 0.012, height) * smooth(0.0000008, 0.000007, p.air)
    if (cover < 0.015) continue
    let seat = 0
    if (pool.roller) {
      const gx = (x - bounds.left) / dx - 0.5
      const gz = (z - bounds.south) / dx - 0.5
      const packed = pool.sample(pool.drift.lip, x, z)
      const lip = lipLift(depth, pool.surfaceAir(i), pool.sample(pool.rise, x, z), packed)
      seat = lip + wet * faceRelief(pool, { x: gx, z: gz })
    }
    const radius = (0.023 + 0.013 * seed) * smooth(0, 0.000012, p.volume)
    // A wide, low base overlaps the adjacent rafts even when looking
    // along the bank. The column compacts as the stack grows deeper.
    const thick = wet * 0.089 * height / (height + 0.048)
    const slope = wet * 0.089 * 0.048 / ((height + 0.048) ** 2)
    const lift = authority * (seat + 0.47 * thick)
    clusters.parcel.setXYZW(at, x, y + lift, z, radius)
    clusters.roll.setXYZW(at, p.bendX, p.bendZ, 0, seed)
    clusters.left.setXYZW(at, p.shade, p.liquid / p.volume, slope * p.slopeX, slope * p.slopeZ)
    clusters.right.setXYZW(at, 0, 0, 0, 0)
    clusters.foam.setXYZW(at++, cover, thick, lift, -3)
  }
  return at
}

class Skin {
  constructor() {
    this.t = -Infinity
    this.sill = { power: 0 }
    this.spill = { power: 0 }
    this.xyz = new Float32Array(3 * particles)
    this.velocity = new Float32Array(3 * particles)
    this.roll = new Float32Array(4 * particles)
    this.counter = new Float32Array(particles)
    this.air = new Float32Array(particles)
    this.faces = new Uint16Array(6 * particles)
    this.count = this.end = 0
  }
  join(a, b, c, d) {
    const f = this.faces
    f[this.end++] = a
    f[this.end++] = c
    f[this.end++] = b
    f[this.end++] = b
    f[this.end++] = c
    f[this.end++] = d
  }
}

class BreakingFront {
  constructor(pool, trapped, beach) {
    this.beach = beach
    this.pool = pool
    this.trapped = trapped
    // Sand and the western inlet sample every 30th of a second.
    // The spring runs at 40 Hz, including the eastern rock shelf.
    this.rate = 1 / (pool.dt * (pool.stride ?? 1))
    this.cells = new Int16Array(pool.model.n)
    this.layers = Array.from({ length: batches }, () => new Skin())
    this.reset()
  }
  reset() {
    this.trapped.clear(this.pool)
    this.liquid?.reset()
    for (const layer of this.layers) layer.t = -Infinity
    this.next = 0
    this.layer = null
  }
  launch(i, nx, nz, jump, incoming, ahead, speed, side, strength, lift, drift = speed) {
    const { time, dx, w, bounds, model } = this.pool
    // Available head from the falling face and kinetic energy lost when
    // two currents mix. Uniform translation or old foam supplies neither.
    const opposition = incoming * max(0, -ahead)
    const drive = min(1.42, lift ?? sqrt(2 * (gravity * jump + opposition)))
    // A level collision lifts small bubbles from the already raised
    // waterline. Keep the higher launch threshold for travelling sheets.
    const pinch = jump === 0 && opposition > 0
    if (strength < 0.055 || drive < (pinch ? 0.32 : 0.51)) return
    if (time !== this.layer?.t) {
      this.cells.fill(-1)
      const layer = (this.layer = this.layers[this.next])
      this.next = (this.next + 1) % batches
      layer.t = time
      layer.sill.power = layer.spill.power = 0
      layer.end = layer.count = 0
    }
    const layer = this.layer
    if (layer.count === particles) return
    const j = layer.count
    const { xyz, velocity, air } = layer
    const x = bounds.left + ((i % w) + 0.5) * dx
    const z = bounds.south + (Math.floor(i / w) + 0.5) * dx
    const level = model.bed[i] + model.depth[i]
    // Reuse the rising, compressing fronts already found by the solver.
    // Keep just the strongest spill per step, in world space across shifts.
    if (incoming > 0.49 && ahead >= 0 && jump > 0.006 && strength > layer.sill.power) {
      const power = strength * sillLoad(this.pool, i, nx, nz)
      if (power > 0.06 && power > layer.sill.power)
        Object.assign(layer.sill, { x, z, nx, nz, power, side, drift: ahead })
    }
    // The upper sheet can overrun slower water even without backwash.
    // Retain one falling, compressing front per solver tick for the 3D
    // sheet solve. A reflected jet at a wall has negative travel speed.
    if (
      !this.beach &&
      ahead >= 0 &&
      speed >= incoming &&
      incoming - ahead > 0.18 &&
      jump > 0.014 &&
      strength > layer.spill.power &&
      strength >= 0.18
    ) {
      // Balance two equal rows of particles in their moving frame.
      const seam = 0.5 * (incoming + ahead)
      Object.assign(layer.spill, {
        x, z, nx, nz, power: strength, incoming, returning: -ahead, drift: seam,
        along: side, roll: min(1.35, speed - seam), drive,
      })
    }
    const fill = smooth(0.055, 0.32, strength)
    // Across a rolling layer, the difference in tangential speeds
    // divided by its thickness gives the turnover rate. Resolve the
    // additional mixing only when the current ahead is running back.
    const counter = sqrt(opposition)
    const closing = incoming - ahead
    const churn = smooth(0.04, 0.36, counter)
    const omega = min(34, (0.5 * closing + counter) / (0.5 * dx))
    const spread = 0.46 + 0.51 * churn
    // Partition the available energy among unresolved eddies. Perturb
    // velocity only at launch, with a repeatable seed per solved cell.
    // The upper flow rides over the slow foot of the wave.
    let seed = Math.imul(i + 1, 2654435761) ^ Math.imul(Math.round(time * this.rate), 2246822519)
    // Opposite corners share a displacement of opposite sign. Strong
    // eddies scatter a cell's air without moving its centre of mass.
    // On a coarse shelf, a small cap can form anywhere within the
    // remaining half-cell. Keep the four launch sites in their quadrants.
    const clearance = 0.5 * max(0, 1 - maxClusterCell / dx)
    const scatter = (0.12 + 0.18 * spread + clearance) * smooth(0.51, 1.1, drive)
    const offsets = Math.imul(seed ^ (seed >>> 16), 1597334677)
    for (let k = 0; k < 4; k++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const noise = (seed >>> 16) / 65535
      const roll = 4 * (j + k)
      layer.roll[roll] = nx
      layer.roll[roll + 1] = nz
      layer.roll[roll + 2] = omega * (0.72 + 0.56 * noise)
      layer.roll[roll + 3] = noise
      const pair = k === 0 || k === 3 ? offsets : offsets >>> 16
      const a = (k & 1 ? 1 : -1) * (0.25 + scatter * ((pair & 255) / 255 - 0.5))
      const b = (k & 2 ? 1 : -1) * (0.25 + scatter * (((pair >>> 8) & 255) / 255 - 0.5))
      const slope = a * nx + b * nz
      const along = ((seed & 255) / 255 - 0.5) * spread
      const across = (((seed >>> 8) & 255) / 255 - 0.5) * spread
      let up = drive * sqrt(1 - along * along - across * across) * (0.64 + 0.36 * noise)
      let carry = speed + drive * along - slope * closing
      if (!pinch) carry -= counter * (1 - noise)
      // In the moving contact frame the low, leading parcels brake first.
      // Turn part of the lost forward kinetic energy upward. The upper
      // layer overtakes them, buckling and tearing the existing links.
      if (drift < speed && carry > drift) {
        const approach = carry - drift
        const brake = approach * churn * (0.18 + 0.65 * smooth(-0.32, 0.3, slope))
        carry -= brake
        up = min(1.42, sqrt(up * up + 0.72 * brake * (2 * approach - brake)))
      }
      const lateral = side + drive * across
      const at = 3 * (j + k)
      xyz[at] = x + dx * a
      xyz[at + 1] = level - 0.5 * slope * jump
      xyz[at + 2] = z + dx * b
      velocity[at] = nx * carry - nz * lateral
      velocity[at + 1] = up
      velocity[at + 2] = nz * carry + nx * lateral
      air[j + k] = fill
      layer.counter[j + k] = this.pool.roller ? counter : 0
    }
    // A level pinch has no high side. Centre its horizontal scatter
    // on the measured drift so the stencil cannot choose a direction.
    if (pinch) {
      for (const component of [0, 2]) {
        const k = 3 * j + component
        const mean = (velocity[k] + velocity[k + 3] + velocity[k + 6] + velocity[k + 9]) / 4
        const target = component === 0 ? nx * drift - nz * side : nz * drift + nx * side
        for (let a = k; a < k + 12; a += 3) velocity[a] += target - mean
      }
    }
    // Row-major solver order. Join only particles with a continuous
    // supply under them. Never span a dry patch, rock or quiet interval.
    const l = this.cells[i - 1],
      s = this.cells[i - w],
      d = this.cells[i - w - 1]
    layer.join(j, j + 1, j + 2, j + 3)
    if (l >= 0) layer.join(l + 1, j, l + 3, j + 2)
    if (s >= 0) layer.join(s + 2, s + 3, j, j + 1)
    if (l >= 0 && s >= 0 && d >= 0) layer.join(d + 3, s + 2, l + 1, j)
    this.cells[i] = j
    layer.count += 4
  }
}

function distance2(p, a, b) {
  return (p[a] - p[b]) ** 2 + (p[a + 1] - p[b + 1]) ** 2 + (p[a + 2] - p[b + 2]) ** 2
}

// A landing against the current traps a little air. The returning film
// carries it from here, independently of the faster airborne crest.
function trappedAir() {
  const active = Array.from({ length: pockets }, () => ({}))
  let count = 0
  function retire(j) {
    const q = active[j]
    active[j] = active[--count]
    active[count] = q
  }
  function clear(pool) {
    for (let j = count - 1; j >= 0; j--) if (active[j].pool === pool) retire(j)
  }
  function take(pool, i, x, z, layer, j, age, t) {
    if (count === pockets || layer.air[j] < 0.19) return
    const k = j * 3,
      r = j * 4,
      v = layer.velocity,
      { model } = pool
    const down = gravity * age - v[k + 1]
    if (down < 0.08) return
    const slip = (v[k] - model.u[i]) * layer.roll[r] + (v[k + 2] - model.v[i]) * layer.roll[r + 1]
    const load = layer.air[j] * smooth(0.22, 1.12, slip) * smooth(0.08, 0.62, down)
    if (load < 0.08) return
    const q = active[count++]
    q.pool = pool
    q.x = x
    q.z = z
    q.t = q.last = t
    q.nx = layer.roll[r]
    q.nz = layer.roll[r + 1]
    q.seed = layer.roll[r + 3]
    q.strength = load
    q.speed = min(0.84, sqrt(down * slip) * 0.6)
    // The returning sheet catches the foot of the lip. Keep some of its
    // downward and along-crest velocity while the water strips off air.
    // Carry the launch sample because the front has moved by touchdown.
    const mix = smooth(0.04, 0.36, layer.counter[j])
    q.plunge = mix * (q.speed + min(down, 1.5 * q.speed))
    q.spin = mix * layer.roll[r + 2]
    const side = (v[k + 2] - model.v[i]) * q.nx - (v[k] - model.u[i]) * q.nz
    q.side = mix * max(-q.speed, min(q.speed, side))
  }
  function drift(t, eye, clusters, at) {
    for (let j = count - 1; j >= 0; j--) {
      const q = active[j],
        { pool } = q
      // The fixed water clock accepts a tick up to 1e-7 s ahead of
      // presentation. Keep a pocket born on that boundary at zero age.
      const now = max(t, q.last)
      const age = now - q.t,
        dt = now - q.last
      const life = 0.08 + 0.14 * q.strength
      const { model } = pool
      const i = pool.index(q.x, q.z)
      if (i >= 0 && t >= q.last - 1e-7 && age < life && !pool.solid[i] && model.depth[i] > 0.006) {
        // Integrate the decaying slip using the difference of
        // displacements so short and long render steps shed equal drift.
        const decay = 1 / (1 + 18 * age)
        const travel = (q.side * dt * decay) / (1 + 18 * (q.last - q.t))
        q.x += dt * model.u[i] - travel * q.nz
        q.z += dt * model.v[i] + travel * q.nx
        q.last = now
        const dst = pool.index(q.x, q.z)
        const d2 = (q.x - eye.x) ** 2 + (q.z - eye.z) ** 2
        if (dst >= 0 && !pool.solid[dst] && model.depth[dst] > 0.006 && d2 < 36) {
          const air = q.strength * (1 - smooth(0.01, life, age)) * (1 - smooth(20, 36, d2))
          const radius = 0.012 + 0.016 * air
          // Downward momentum dies out faster than the buoyant rise.
          // Clip the submerged part against the local shallow column.
          const rise = max(-0.5 * model.depth[dst], age * decay * (q.speed - q.plunge / (1 + 27 * age)))
          const y = pool.sample(pool.waterline, q.x, q.z) + rise
          clusters.parcel.setXYZW(at, q.x, y, q.z, radius)
          clusters.roll.setXYZW(at, q.nx, q.nz, -age * decay * (q.speed / radius + q.spin), q.seed)
          clusters.left.setXYZW(at, 0, 0, 0, 0)
          clusters.right.setXYZW(at, 0, 0, 0, 0)
          clusters.foam.setXYZW(at++, air, air, rise, 0)
          continue
        }
      }
      retire(j)
    }
    return at
  }
  return { take, drift, clear }
}

export function breakingFront(scene, shore, uniforms, sheets) {
  const trapped = trappedAir()
  // The two beaches step serially and retain their own trajectories.
  // Only the temporary pressure graph and projection buffers are shared.
  const sources = [shore.sand, shore.roaming]
    .filter((pool) => pool?.roller)
    .map((pool) => (pool.roller.front = new BreakingFront(pool, trapped, true)))
  if (sources.length) {
    const pressure = createPressure()
    for (const front of sources) front.liquid = new CrestLiquid(pressure, trapped)
  }
  for (const pool of [shore.pool, shore.spring]) {
    if (pool) sources.push((pool.churn = new BreakingFront(pool, trapped, false)))
  }
  const banks = sources.filter(({ pool }) => pool.bank)
  const slots = capacity + pockets + strandSlots + (sheets?.capacity ?? 0) + banks.length * bankCapacity
  const clusters = foamClusters(scene, uniforms, slots)
  const p = new Float32Array(particles * 3)
  const gap = new Float32Array(particles)
  const alpha = new Float32Array(particles)
  const linked = new Float32Array(particles)
  // Follow the two sides of the same crest as it folds. Choose neighbours
  // in the launch grid, never by proximity after two folds cross in space.
  const neighbours = new Int16Array(2 * particles)
  function bond(layer, a, b) {
    const { xyz, roll } = layer
    const nx = roll[4 * a], nz = roll[4 * a + 1]
    // Low index bits are X and Z in each group of four. Exclude the
    // diagonal shared by both triangles and the edge across the wave.
    if (((a ^ b) & 3) !== (Math.abs(nz) > Math.abs(nx) ? 1 : 2)) return
    const x = xyz[3 * b] - xyz[3 * a]
    const z = xyz[3 * b + 2] - xyz[3 * a + 2]
    neighbours[2 * a + (nx * z > nz * x ? 1 : 0)] = b
  }
  function arm(field, at, j, k, side, layer, dx, size) {
    if (k < 0) return field.setXYZW(at, 0, 0, 0, 0)
    const x = side * (p[3 * k] - p[3 * j])
    const y = side * (p[3 * k + 1] - p[3 * j + 1])
    const z = side * (p[3 * k + 2] - p[3 * j + 2])
    // Release the neck before a fold turns inside out, breaks its last
    // link, or one end becomes submerged. Distances here are in metres.
    const along = z * layer.roll[4 * j] - x * layer.roll[4 * j + 1]
    const hold = smooth(0.08, 0.33, along / dx) * smooth(0.02, 0.47, min(alpha[j], alpha[k]))
    const span2 = x * x + y * y + z * z
    const support = hold * (1 - smooth(0.54, 1.04 ** 2, span2 / (dx * dx)))
    // A mechanical link across a coarse cell can outlive the visible
    // neck. Let light through as soon as the caps pull half a cell apart.
    const neck = dx > size ? 1 - smooth(0.5 ** 2, 0.81 ** 2, span2 / (size * size)) : 1
    field.setXYZW(at, x, y, z, support * neck)
  }
  let count = 0
  function step(t, eye) {
    count = 0
    for (const { pool, layers, beach } of sources) {
      const { dx, solid, waterline, model } = pool
      // On open beaches the surface already carries the foam. Track the
      // flight and rupture for trapped air, without a second raised mesh.
      const strain2 = (1.04 * dx) ** 2
      // Four parcels share one cell. Each triangle starts with an
      // allowance of dx²/8 of film. Expansion opens holes before rupture.
      const film = 0.5 * dx * dx
      // Keep bubbles small on the coarser stream grid.
      const size = min(dx, maxClusterCell)
      for (const layer of layers) {
        const age = t - layer.t
        if (age >= batches / 30) layer.end = 0
        if (age <= 0 || !layer.end) continue
        const { xyz, velocity, air, faces, roll } = layer
        linked.fill(0, 0, layer.count)
        if (!beach) neighbours.fill(-1, 0, 2 * layer.count)
        for (let j = 0; j < layer.count; j++) {
          if (!air[j]) continue
          const k = j * 3
          const x = xyz[k] + velocity[k] * age
          const y = xyz[k + 1] + age * (velocity[k + 1] - 0.5 * gravity * age)
          const z = xyz[k + 2] + velocity[k + 2] * age
          const i = pool.index(x, z)
          const r2 = (x - eye.x) ** 2 + (z - eye.z) ** 2
          if (i < 0 || solid[i] || model.depth[i] < 0.004 || r2 > 49) {
            air[j] = 0
            continue
          }
          gap[j] = y - pool.sample(waterline, x, z)
          if (gap[j] <= 0) {
            trapped.take(pool, i, x, z, layer, j, age, t)
            air[j] = 0
            continue
          }
          p[k] = x
          p[k + 1] = y
          p[k + 2] = z
          if (!beach) alpha[j] = air[j] * smooth(0, 0.014, gap[j]) * (1 - smooth(25, 49, r2))
        }
        // The links track support and rupture. Never rasterize these
        // centimetre-wide triangles as visible folds in the foam.
        let keep = 0
        for (let k = 0; k < layer.end; k += 3) {
          const a = faces[k],
            b = faces[k + 1],
            c = faces[k + 2]
          if (!air[a] || !air[b] || !air[c]) continue
          const ab = distance2(p, 3 * a, 3 * b)
          const ac = distance2(p, 3 * a, 3 * c)
          const bc = distance2(p, 3 * b, 3 * c)
          if (max(ab, ac, bc) > strain2) continue
          faces[keep++] = a
          faces[keep++] = b
          faces[keep++] = c
          if (beach) {
            linked[a] = linked[b] = linked[c] = 1
            continue
          }
          // 16 times the squared area, using the same three lengths.
          const area = 4 * ab * ac - (ab + ac - bc) ** 2
          const support = area > film * film ? film / sqrt(area) : 1
          linked[a] += support
          linked[b] += support
          linked[c] += support
          bond(layer, a, b)
          bond(layer, b, a)
          bond(layer, b, c)
          bond(layer, c, b)
          bond(layer, c, a)
          bond(layer, a, c)
        }
        layer.end = keep
        for (let j = 0; j < layer.count; j++) {
          if (!air[j]) continue
          const k = 3 * j
          if (linked[j]) {
            if (beach || count === capacity || alpha[j] < 0.02) continue
            const r = 4 * j,
              spin = roll[r + 2],
              seed = roll[r + 3]
            const coverage = alpha[j] * (0.38 + 0.62 * smooth(0, 4, linked[j]))
            // Stretch leaves less liquid per unit area to support a
            // rolling crest. Thin both the crown and the exposed ends.
            const support = smooth(0, 5, linked[j])
            const radius =
              size * (0.083 + 0.14 * coverage + 0.095 * seed * seed) * (0.64 + 0.36 * support)
            clusters.parcel.setXYZW(count, p[k], p[k + 1], p[k + 2], radius)
            clusters.roll.setXYZW(count, roll[r], roll[r + 1], spin * age, seed)
            arm(clusters.left, count, j, neighbours[2 * j], -1, layer, dx, size)
            arm(clusters.right, count, j, neighbours[2 * j + 1], 1, layer, dx, size)
            clusters.foam.setXYZW(count++, coverage * (size / dx), smooth(2, 15, spin), gap[j], 0)
            continue
          }
          air[j] = 0
        }
      }
    }
    count = trapped.drift(t, eye, clusters, count)
    for (const { pool } of sources) {
      // The fixed basin retains its last markers while it sleeps. Do
      // not spend the roaming beach's slots on those frozen positions.
      if (pool === shore.sand && shore.sectors?.cove === false) continue
      if (pool === shore.roaming && !shore.windowActive) continue
      if (pool.sandVents) count = pool.sandVents.draw(pool, clusters, count, capacity + pockets)
      if (pool.porous && pool.trails) count = surfaceCaps(pool, clusters, count)
    }
    if (sheets) count = sheets.froth(clusters, count)
    for (const { pool } of banks) {
      if (pool === shore.roaming ? !shore.windowActive : shore.sectors?.cove === false) continue
      count = bankCaps(pool, clusters, count)
    }
  }
  function cull(view) {
    clusters.draw(count, view)
  }
  function reset() {
    for (const front of sources) front.reset()
    count = 0
    clusters.draw(0)
  }
  // The basins launch parcels on their own substeps, before the render step.
  function setEnabled(enabled) {
    if (!enabled) reset()
    for (const source of sources) {
      const { pool, beach } = source
      if (beach) pool.roller.front = enabled ? source : null
      else pool.churn = enabled ? source : null
    }
  }
  return { mesh: clusters.mesh, step, cull, reset, setEnabled }
}
