import { clamp, smooth } from './coast.js'

// Surface parcels resolve a fraction of the visible aerated layer. Water,
// momentum and the air tracer in the depth solver still own the bulk flow.
// Distances are metres, velocities m/s and volumes cubic metres.
export const bankCapacity = 8192
// Native Parcel stores 16 doubles followed by two int32 indices.
// The last slot holds the bin on input and the previous bin head on output.
export const parcelStride = 17
const packet = 0.000016
const reach = 0.068
const kernel = 4 / (Math.PI * reach * reach)
const gravity = 9.81
const { min, max, sqrt } = Math

// Sample a point inside the contributing cell without camera or frame
// dependent jitter. Keep the same material coordinates as a parcel ages.
function sample(key) {
  key = Math.imul(key ^ (key >>> 16), 0x7feb352d)
  key = Math.imul(key ^ (key >>> 15), 0x846ca68b)
  return ((key ^ (key >>> 16)) >>> 0) / 4294967296
}

// Keep the full hot-loop layout from birth. Adding the pair fields one
// at a time in advance() can put a parcel into dictionary storage. Both
// solvers overwrite their scratch before use, including after recycling.
function parcel() {
  return {
    x: 0, z: 0, u: 0, v: 0, y: null, up: 0, age: 0, seed: 0,
    bendX: 0, bendZ: 0, air: 0, liquid: 0, height: 0, volume: 0, level: 0,
    normal: 0, shear: 0, support: 0, slopeX: 0, slopeZ: 0, shade: 0,
    ax: 0, az: 0, cell: 0, next: -1,
  }
}

export class FoamBank {
  constructor(pool) {
    this.pitch = Math.ceil(pool.bounds.width / reach) + 2
    // The rounded row count can extend just beyond the nominal span.
    const span = Math.max(pool.bounds.span, pool.h * pool.dx)
    this.head = new Int32Array(this.pitch * (Math.ceil(span / reach) + 2))
    this.credit = new Float32Array(pool.model.n)
    // The optional particle mode allocates its per-cell scratch only
    // when a real parcel exists. A solver-only beach pays no allocation.
    this.cellStamp = this.cellDrag = this.cellMobility = null
    this.cellEpoch = 0
    this.live = []
    this.spare = []
    this.serial = 0
  }

  reset() {
    this.live.length = 0
    this.credit.fill(0)
    this.serial = 0
  }

  // A breaking fold supplies newly entrained air. An advancing lip can
  // also sweep existing bubbles together. A static white patch or a dry
  // cliff cannot replenish itself. Accumulate fractional parcels so a weak
  // source supplies fewer parcels of the same size.
  feed(pool, i, rise, closing, fold, added, dt, opposition = 0) {
    const { model, w, dx, bounds, solid } = pool
    const { depth, c, u, v } = model
    const d = depth[i]
    if (d < 0.003 || d > 0.19 || rise <= 0.008 || pool.weight[i] <= 0) return
    const air = max(c[i], pool.drift?.film[i] ?? 0)
    if (air < 0.018) return
    const wall = solid[i - 1] || solid[i + 1] || solid[i - w] || solid[i + w]
    const packed = pool.drift?.lip[i] ?? 0
    const squeeze = smooth(0.25, 3.1, closing)
    const swept = min(rise, 0.45) * dt * max(packed, wall ? squeeze : 0) * air
    const fresh = added * min(d, 0.075) * max(fold, wall ? squeeze : 0)
    const volume = (0.58 * swept + 0.46 * fresh) * dx * dx * (1 - smooth(0.09, 0.19, d))
    if (!volume) return
    let remaining = this.credit[i] + volume
    // A wall redirects only incident motion. A pair of opposing sheets
    // can also eject foam even when the mean flow is nearly stationary.
    const a = i + Math.sign(u[i]), b = i + w * Math.sign(v[i])
    const surface = model.bed[i] + d
    const hitX = wall && solid[a] && model.bed[a] > surface ? u[i] : 0
    const hitZ = wall && solid[b] && model.bed[b] > surface ? v[i] : 0
    const energy = max(fold * opposition, squeeze * (hitX * hitX + hitZ * hitZ))
    const spray = 0.38 * smooth(0.16, 0.86, energy) * smooth(0.08, 0.42, rise)
    while (remaining >= packet && this.live.length < bankCapacity) {
      remaining -= packet
      const key = ++this.serial * 3
      const x = bounds.left + ((i % w) + sample(key)) * dx
      const z = bounds.south + (Math.floor(i / w) + sample(key + 1)) * dx
      const p = this.spare.pop() ?? parcel()
      p.x = x
      p.z = z
      p.u = u[i]
      p.v = v[i]
      p.age = 0
      p.height = 0
      p.bendX = p.bendZ = 0
      p.seed = sample(key + 2)
      p.liquid = packet * (0.28 - 0.15 * air)
      p.air = packet - p.liquid
      // Divert part of this same bank into flight, never duplicate it.
      p.up = 0
      p.y = null
      if (!solid[i] && sample(key ^ 0x51633e2d) < spray) {
        const speed = min(1.58, sqrt(energy))
        const angle = 2 * Math.PI * sample(key ^ 0x71df9b21)
        const spread = speed * (0.18 + 0.48 * p.seed)
        p.u += spread * Math.cos(angle) - hitX
        p.v += spread * Math.sin(angle) - hitZ
        p.up = sqrt(speed * speed - spread * spread)
        p.y = surface
      }
      this.live.push(p)
    }
    this.credit[i] = remaining % packet
  }

  // Visit a pair once. Cubic radial weights integrate to one on the
  // surface, so each neighbour contributes volume / area to local height.
  // Exchange equal and opposite impulses between the moving parcels.
  join(p, q, dt) {
    const x = q.x - p.x,
      z = q.z - p.z
    const d2 = x * x + z * z
    if (d2 >= reach * reach || d2 < 1e-12) return
    const d = sqrt(d2)
    const weight = 1 - d2 / (reach * reach)
    const w = weight * weight * weight
    p.height += kernel * w * q.volume
    q.height += kernel * w * p.volume
    // Differentiate the same kernel to reconstruct the whole bank's
    // slope. Opposing neighbours cancel across the top of a ridge.
    const gradient = (6 * kernel * weight * weight) / (reach * reach)
    p.slopeX += gradient * x * q.volume
    p.slopeZ += gradient * z * q.volume
    q.slopeX -= gradient * x * p.volume
    q.slopeZ -= gradient * z * p.volume
    // Fit extension along the line of centres. Translation and rigid
    // rotation contribute nothing. Soften near-coincident samples.
    const rate = w * ((q.u - p.u) * x + (q.v - p.v) * z) / (d2 + 0.012 ** 2)
    const normal = rate * (x * x - z * z) / d2, shear = rate * 2 * x * z / d2
    p.normal += normal
    q.normal += normal
    p.shear += shear
    q.shear += shear
    p.support += w
    q.support += w
    // Crowded bubbles resist overlap. Wet films hold neighbours
    // together until the local strain takes them out of contact.
    const wet = min(p.liquid / p.volume, q.liquid / q.volume)
    const force = w * (min(0, d - 0.029) * 155 + min(0.014, max(0, d - 0.029)) * wet * 520)
    const mass = (p.volume * q.volume) / (p.volume + q.volume)
    const fx = mass * ((force * x) / d + 5 * w * (q.u - p.u))
    const fz = mass * ((force * z) / d + 5 * w * (q.v - p.v))
    p.ax += fx / p.volume
    p.az += fz / p.volume
    q.ax -= fx / q.volume
    q.az -= fz / q.volume
    // Gravity drains the upper film along its neighbours. Limit the
    // transfer by both the donor's liquid and the receiver's pore space.
    const head = p.level - q.level
    const flow = (dt * w * gravity * head * packet) / reach
    const transfer = clamp(
      flow,
      -min(q.liquid, max(0, 0.4 * packet - p.liquid)),
      min(p.liquid, max(0, 0.4 * packet - q.liquid)),
    )
    p.liquid -= transfer
    q.liquid += transfer
    // Taller neighbours occlude diffuse sky on their side of the mound.
    const slope = clamp(head / d, -1, 1)
    p.shade += w * max(0, -slope)
    q.shade += w * max(0, slope)
  }

  advance(pool, dt) {
    const { live, pitch, head, credit } = this
    const { model, bounds, dx, solid, weight, w } = pool
    const { bed, depth, u, v } = model
    const drain = Math.exp(-dt * 1.2)
    const relax = Math.exp(-dt / 0.11)
    for (let i = 0; i < credit.length; i++)
      if (credit[i]) credit[i] = depth[i] > 0.003 ? credit[i] * 0.8 : 0
    if (!live.length) return
    if (!this.cellStamp) {
      this.cellStamp = new Uint32Array(credit.length)
      this.cellDrag = new Float64Array(credit.length)
      this.cellMobility = new Float64Array(credit.length)
    }
    const freeDrag = 1 - Math.exp(-dt * 15)
    let epoch = (this.cellEpoch + 1) >>> 0
    if (!epoch) {
      this.cellStamp.fill(0)
      epoch = 1
    }
    this.cellEpoch = epoch
    const { cellStamp, cellDrag, cellMobility } = this
    const pairs = live.length <= bankCapacity ? this.pairs : null
    head.fill(-1)
    let count = 0
    for (const p of live) {
      let i
      if (p.y !== null) {
        // Follow the ballistic arc until the moving surface catches it.
        // An exposed rock or drained bed ends the flight.
        p.x += dt * p.u
        p.z += dt * p.v
        p.y += dt * (p.up - 0.5 * gravity * dt)
        p.up -= dt * gravity
        i = pool.index(p.x, p.z)
        if (i < 0 || weight[i] <= 0 || (solid[i] && depth[i] < 0.001 && p.y <= bed[i])) {
          this.spare.push(p)
          continue
        }
        if (p.y > bed[i] + depth[i]) {
          p.age += dt
          if (pairs) pairs.ids[2 * parcelStride * count + 32] = -1
          live[count++] = p
          continue
        }
        p.y = null
        p.up = 0
      } else i = pool.index(p.x, p.z)
      if (i < 0 || weight[i] <= 0 || depth[i] < 0.001 || depth[i] > 0.25) {
        this.spare.push(p)
        continue
      }
      p.age += dt
      // Thin films drain vertically to the underlying water. Air loss
      // accelerates as walls dry, on deep submergence and in strong shear.
      const wet = p.liquid / (p.air + p.liquid)
      const loss =
        0.33 +
        1.85 * (1 - smooth(0.018, 0.12, wet)) +
        9 * smooth(0.09, 0.21, depth[i]) +
        0.48 * pool.shear[i]
      p.air *= Math.exp(-dt * loss)
      p.liquid *= drain
      if (p.air < packet * 0.045) {
        this.spare.push(p)
        continue
      }
      p.volume = p.air + p.liquid
      p.level = bed[i] + depth[i] + (p.height ?? 0)
      p.height = kernel * p.volume
      p.cell = i
      const bin =
        1 +
        Math.floor((p.x - bounds.left) / reach) +
        pitch * (1 + Math.floor((p.z - bounds.south) / reach))
      if (pairs) {
        const { data, ids } = pairs
        const k = count * parcelStride
        data[k] = p.x
        data[k + 1] = p.z
        data[k + 2] = p.u
        data[k + 3] = p.v
        data[k + 4] = p.volume
        data[k + 5] = p.liquid
        data[k + 6] = p.level
        data[k + 7] = p.height
        ids[2 * k + 32] = i
        ids[2 * k + 33] = bin
        live[count++] = p
        continue
      }
      p.normal = p.shear = p.support = 0
      p.slopeX = p.slopeZ = p.shade = p.ax = p.az = 0
      for (let row = bin - pitch; row <= bin + pitch; row += pitch)
        for (let k = row - 1; k <= row + 1; k++)
          for (let j = head[k]; j >= 0; j = live[j].next) {
            const q = live[j]
            // Diagonally touching water cells can straddle a rock corner.
            if (
              Math.abs(i - q.cell) > 1 &&
              Math.abs(i - q.cell) !== w &&
              (solid[i + (q.x > p.x ? 1 : -1)] || solid[i + (q.z > p.z ? w : -w)])
            )
              continue
            this.join(p, q, dt)
          }
      p.next = head[bin]
      head[bin] = count
      live[count++] = p
    }
    live.length = count
    if (pairs && count) pairs.run(count, dt)
    for (let id = 0; id < count; id++) {
      const p = live[id]
      if (p.y !== null) continue
      if (pairs) {
        const { data, ids } = pairs
        const k = id * parcelStride
        p.liquid = data[k + 5]
        p.height = data[k + 7]
        p.normal = data[k + 8]
        p.shear = data[k + 9]
        p.support = data[k + 10]
        p.slopeX = data[k + 11]
        p.slopeZ = data[k + 12]
        p.ax = data[k + 13]
        p.az = data[k + 14]
        p.shade = data[k + 15]
        p.next = ids[2 * k + 33]
      }
      const i = p.cell
      // Film tension rounds a bank after its neighbours stop separating.
      const gain = 0.11 * (1 - relax) / (1 + p.support)
      const bx = relax * p.bendX + gain * p.normal
      const bz = relax * p.bendZ + gain * p.shear
      const scale = 0.19 / Math.sqrt(max(0.19 ** 2, bx * bx + bz * bz))
      p.bendX = bx * scale
      p.bendZ = bz * scale
      // The bed and solved water do not change during a bank step.
      // All parcels occupying this cell share its hydraulic drag and
      // mobility; keep double precision and recompute every step.
      if (cellStamp[i] !== epoch) {
        const tip = pool.drift?.peaks[i] ?? 0
        const grip = smooth(0, 0.01, tip - depth[i])
        cellDrag[i] = grip ? 1 - Math.exp(-dt * (15 + 22 * grip)) : freeDrag
        cellMobility[i] = (1 - 0.82 * grip) * smooth(0.001, 0.011, depth[i])
        cellStamp[i] = epoch
      }
      const drag = cellDrag[i], mobility = cellMobility[i]
      p.u += (mobility * u[i] - p.u) * drag + p.ax * dt
      p.v += (mobility * v[i] - p.v) * drag + p.az * dt
      // Move tangentially along an exposed wall. A flooded shelf lets the
      // stack overtop it. Never jump a dry barrier during a strong surge.
      const step = min(dt, (0.88 * dx) / max(0.001, Math.abs(p.u), Math.abs(p.v)))
      const x = p.x + step * p.u,
        z = p.z + step * p.v
      const a = pool.index(x, p.z)
      if (a >= 0 && depth[a] > 0.001 && weight[a] > 0) p.x = x
      else p.u = 0
      const b = pool.index(p.x, z)
      if (b >= 0 && depth[b] > 0.001 && weight[b] > 0) p.z = z
      else p.v = 0
    }
  }
}
