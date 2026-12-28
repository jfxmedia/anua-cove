// Small surface patches ride the current with the surface foam. They supply
// visible streaks and clear gaps on top of the conserved tracer, without
// simulating or transferring any additional water.
import { clamp, rng, smooth } from './coast.js'
import { burialRate, wallGrip } from './foam-drift.js'

const shelteredDrain = 0.88
const minimumAging = 0.52

// Remaining liquid in the surface films, relative to their initial thickness.
// This is a property of the optical tracers. Exchanging it must never move
// water or air in the basin. The area of a node is proportional to r².
function connectFilm(p, q, length, reach, dt) {
  const a = p.radius ** 2 * (p.wash ?? 1)
  const b = q.radius ** 2 * (q.wash ?? 1)
  const stretch = Math.max(1, length / p.rest)
  // Capillary levelling between adjacent films, biased downhill along
  // the actual surface. Limit exchange to available liquid and room.
  const head = clamp((p.level - q.level) / 0.025, -1, 1)
  const flow = (p.liquid - q.liquid + head) * Math.min(1, 5 * dt / stretch)
  const transfer = clamp(
    flow * a * b / (a + b),
    -Math.min(b * q.liquid, a * (1 - p.liquid)),
    Math.min(a * p.liquid, b * (1 - q.liquid)),
  )
  p.liquid -= transfer / a
  q.liquid += transfer / b
  // Extension spreads the same liquid over a longer wall. The thinnest
  // end controls failure. A later compression cannot recreate the link.
  // New water can cover one knot while the neighbours still carry
  // bubbles. Only the surviving surface film can support a bridge.
  const visible = p.wash ? Math.min(p.coherence, q.coherence) : 1
  const neck = Math.min(p.liquid, q.liquid) * Math.min(p.packed, q.packed) * visible / stretch
  // Withdraw the footprint towards its own knot as the neck empties
  // or approaches its tensile limit. Compression can't refill a tear.
  p.bridge = Math.min(p.bridge ?? 1, smooth(0.11, 0.38, neck), 1 - smooth(p.rest, reach, length))
  if (!p.bridge) p.prev = null
}

// A short lifted web can turn around a wet shoulder without crossing
// the dry/solid cell in the opposite corner of its bounding rectangle.
// Visit the actual segment's nearest-centre cells in crossing order.
// With reach capped at 1.8 cells this visits at most five cells on the
// path and at most seven including both sides of exact corners.
function wetLinkCell(solid, depth, c, i, start, end) {
  return !solid[i] && depth[i] >= 0.0025 && (i === start || i === end || c[i] >= 0.004)
}

function wetLink(pool, x0, z0, x1, z1, w) {
  const { depth, c } = pool.model
  const { solid } = pool
  let x = Math.round(x0), z = Math.round(z0)
  const endX = Math.round(x1), endZ = Math.round(z1)
  const sx = Math.sign(x1 - x0), sz = Math.sign(z1 - z0)
  const dx = Math.abs(x1 - x0), dz = Math.abs(z1 - z0)
  const start = z * w + x, end = endZ * w + endX
  if (!wetLinkCell(solid, depth, c, start, start, end)) return false
  while (x !== endX || z !== endZ) {
    // Compare crossing times by cross multiplication. Use the same
    // half-cell boundaries as Math.round in the advection path.
    const tx = x === endX ? Infinity : Math.abs(x + 0.5 * sx - x0) * dz
    const tz = z === endZ ? Infinity : Math.abs(z + 0.5 * sz - z0) * dx
    if (tx < tz - 1e-10) x += sx
    else if (tz < tx - 1e-10) z += sz
    else {
      if (!wetLinkCell(solid, depth, c, z * w + x + sx, start, end) ||
        !wetLinkCell(solid, depth, c, (z + sz) * w + x, start, end)) return false
      x += sx
      z += sz
    }
    if (!wetLinkCell(solid, depth, c, z * w + x, start, end)) return false
  }
  return true
}

// The survey stores the crossing on one axis, but flow can return
// obliquely across it. Project onto the local wet-side normal. At a flat
// contact the survey is the only direction we have. Do not let the depth
// inside a rock deflect the normal.
function wetNormal(pool, i, w, dx, dz) {
  const { depth: h } = pool.model
  const { solid } = pool
  const x = (solid[i + 1] ? h[i] : h[i + 1]) - (solid[i - 1] ? h[i] : h[i - 1])
  const z = (solid[i + w] ? h[i] : h[i + w]) - (solid[i - w] ? h[i] : h[i - w])
  const length = Math.sqrt(x * x + z * z)
  return length < 0.001 ? [dx, dz] : [x / length, z / length]
}

// Drifting patches, collision foam and lifted strands share one hot
// loop. Allocate their common layout once, including the optional
// fields first used when a strand stretches or a visible cap forms.
function marker(x, z, life, radius, prev, linked) {
  return {
    x, z, life, radius, prev,
    age: 0, spent: 0, air: undefined, strength: 0, packed: 1, sx: 0, sz: 0,
    liquid: linked ? 1 : undefined, bridge: 1,
    rest: prev ? Math.max(0.32, Math.hypot(x - prev.x, z - prev.z)) : 0,
    wash: undefined, dx: 0, dz: 0, coherence: 1,
    offsetX: undefined, offsetZ: undefined, cap: undefined, intact: 1,
    level: 0, seed: 0, cosX: 0, sinX: 0, cosZ: 0, sinZ: 0,
    bendX: 0, bendZ: 0, peelWork: 0, normalX: 0, normalZ: 0,
    capX: 0, capZ: 0, gapX: 0, gapZ: 0, contact: null, thinning: 0,
    strand: false, wall: false, grip: 0, vx: 0, vz: 0,
  }
}

// Each resolved dome represents a pocket of gas, separate from the
// footprint carrying the wet film. Test close neighbours in the same
// wet solver cell so a rock or a dry corner cannot join two pockets.
function mergeCaps(p, q) {
  const a = p.cap ** 3, b = q.cap ** 3
  const share = b / (a + b)
  // Keep the gas centroid in cell coordinates. The water and the two
  // film knots continue on their original trajectories.
  const x = q.x + q.capX - p.x - p.capX
  const z = q.z + q.capZ - p.z - p.capZ
  p.capX += share * x
  p.capZ += share * z
  // The new cap starts broad along the vanished wall's normal.
  const shape = 0.72 * share * (1 - share) / Math.max(1e-6, x * x + z * z)
  p.bendX = shape * (x * x - z * z)
  p.bendZ = shape * 2 * x * z
  p.cap = Math.cbrt(a + b)
  q.cap = 0
  q.intact = 0
  p.contact = q.contact = null
  p.thinning = q.thinning = 0
}

// Relax the cap independently of the much longer strip supporting it.
// The inertial capillary time sqrt(rho r³ / sigma) sets the size scaling.
// The multiplier approximates damping by the neighbouring wet films.
function bendCap(p, dt, spin, normal, shear) {
  const tau = 2.4 * Math.sqrt(1025 * p.cap ** 3 / 0.073)
  const hold = Math.exp(-dt / tau)
  const turn = hold / (1 + spin * spin)
  const c = turn * (1 - spin * spin), s = turn * 2 * spin
  const gain = tau * (1 - hold) / dt
  const x = c * p.bendX - s * p.bendZ + gain * normal
  const z = s * p.bendX + c * p.bendZ + gain * shear
  const limit = 0.23 / Math.sqrt(Math.max(0.23 ** 2, x * x + z * z))
  p.bendX = x * limit
  p.bendZ = z * limit
}

export class FoamTrails {
  constructor(w, h, dx, compact) {
    this.w = w
    this.h = h
    this.paintedRows = h
    this.dx = dx
    this.limit = compact ? 1350 : 2360
    this.enabled = true
    this.peeling = new Float32Array(w * h)
    this.head = new Int32Array(w * h)
    this.nextCap = new Int32Array(this.limit)
    this.live = []
    this.reset()
  }
  reset() {
    this.live.length = 0
    this.peeling.fill(0)
    this.scatter = rng(55229)
    this.film?.begin()
    this.random = rng(571922)
    this.fizz = rng(74835)
    this.emitted = 0
  }
  // Across unsolved time the old lip is gone and we have no current
  // or exposure samples. Apply only the sheltered film losses. The
  // first resolved step updates the surviving links and their opacity.
  skip(dt) {
    this.peeling.fill(0)
    let kept = 0
    for (const p of this.live) {
      p.spent = (p.spent ?? p.age) + dt * minimumAging
      p.age += dt
      if (p.spent >= p.life) {
        p.strength = 0
        continue
      }
      if (p.liquid !== undefined) p.liquid /= 1 + dt * shelteredDrain * p.liquid
      this.live[kept++] = p
    }
    this.live.length = kept
  }
  // Accumulate the newly stretched fraction of a cell. Sample the
  // separating current, favouring the faster outlet at a rock corner.
  // These knots share the transported film's lifetime and rupture rules.
  peel(pool, i, fresh, pin, pullX, pullZ) {
    const { w, h, live, scatter } = this
    const x = i % w, z = Math.floor(i / w)
    if (x < 3 || x >= w - 3 || z < 3 || z >= h - 3 || live.length + 4 > this.limit) return
    const { solid, model, drift, weight } = pool
    const { depth, u, v } = model
    const contact = pullX + pullZ > 0
    const amount = this.peeling[i] + fresh * (contact ? 1 : 0.045)
    // A loose seam needs more supply than a narrow root at a wall.
    const packet = 0.003 + 0.049 * smooth(0.024, 0.19, drift.lip[i])
    this.peeling[i] = amount % packet
    if (amount < packet) return
    const axis = contact ? scatter() * (pullX + pullZ) < pullX : Math.abs(u[i]) > Math.abs(v[i])
    const dx = axis ? Math.sign(u[i]) : 0, dz = axis ? 0 : Math.sign(v[i])
    const j = i + dx + dz * w
    if (solid[j] || weight[j] <= 0 || depth[j] <= depth[i] || depth[j] > 0.17) return
    const side = 0.52 * (scatter() - 0.5)
    const rootX = 0.34 * (solid[i + 1] - solid[i - 1]) - dz * side
    const rootZ = 0.34 * (solid[i + w] - solid[i - w]) + dx * side
    // A resolved corner points away from both faces. On a sub-cell
    // stone only the measured outlet gives a direction of release.
    const nx = solid[i - 1] - solid[i + 1], nz = solid[i - w] - solid[i + w]
    const length = Math.hypot(nx, nz)
    const width = 0.38 + 0.58 * smooth(0.05, 0.55, drift.lip[i])
    const life = 0.75 + 1.25 * width
    let prev = null
    for (let k = 0; k < 4; k++) {
      const t = k / 3
      const along = t * (0.78 + 0.25 * scatter())
      const px = x + (1 - t) * clamp(rootX, -0.44, 0.44) + dx * along - dz * side * t
      const pz = z + (1 - t) * clamp(rootZ, -0.44, 0.44) + dz * along + dx * side * t
      const p = marker(px, pz, life, 1.1 - 0.32 * t, prev, true)
      p.strand = true
      p.wall = !!(solid[i - 1] || solid[i + 1] || solid[i - w] || solid[i + w])
      p.grip = pin * (1 - t) ** 2
      p.normalX = length ? nx / length : dx
      p.normalZ = length ? nz / length : dz
      p.wash = width * (1 - 0.36 * t)
      p.dx = dx
      p.dz = dz
      live.push(p)
      this.emitted++
      prev = p
    }
  }
  // Subdivide the actual crossing into knots at the local solver scale.
  // A coarse survey must not leave isolated dots a quarter metre apart.
  pickup(pool, cell, up, step, width, peak, rimAir = 0, reach = 0) {
    if (!this.enabled) return 0
    const { model, weight, solid, permeability } = pool
    const { depth, c, u, v } = model
    const i = cell.poolIndex
    if (i < 0 || weight[i] <= 0 || solid[i] || depth[i] < 0.0025 || c[i] < 0.004) return 0
    const dx = (cell.x - up.x) / step,
      dz = (cell.z - up.z) / step
    const [nx, nz] = wetNormal(pool, i, this.w, dx, dz)
    // Split a slanted crossing when its ends differ in distance to
    // the waterline by more than one atlas texel. Each half can then
    // follow its own current. The two share one strip's original area.
    const oblique = step * Math.abs(nx * dz - nz * dx) > this.dx / 3
    const count = Math.max(oblique ? 2 : 1, Math.ceil(step / this.dx))
    const spacing = step / count
    // Stay within the last wet cell, half a strip behind the moving edge.
    const shift = Math.max(0, Math.min(0.45 * this.dx, step * reach - 0.5 * width))
    const travel = step * peak - shift
    const { left, south } = pool.bounds
    // Integral of the atlas kernel (1 - r²)² is pi/3. Return only
    // the fraction actually lifted, including clipped footprints.
    const strip = (9 * spacing * width) / (this.dx * this.dx)
    if (!strip) return 0
    let lifted = 0
    for (let k = 0; k < count && this.live.length < this.limit; k++) {
      const side = (k + 0.5) * spacing - 0.5 * step
      const startX = cell.x - dz * side - dx * shift
      const startZ = cell.z + dx * side - dz * shift
      const x = (startX - left) / this.dx - 0.5
      const z = (startZ - south) / this.dx - 0.5
      if (x < 2 || x >= this.w - 2 || z < 2 || z >= this.h - 2) continue
      const at = Math.round(x) + Math.round(z) * this.w
      if (solid[at] || weight[at] <= 0 || depth[at] < 0.0025 || c[at] < 0.004) continue
      // Flow can stall against a stone while both shoulders still
      // drain. Use each knot's outlet and leave the balance on sand.
      let ax = nx, az = nz
      if (at !== i) [ax, az] = wetNormal(pool, at, this.w, dx, dz)
      const speed = ax * u[at] + az * v[at]
      const pull = speed / Math.sqrt(9.81 * depth[at])
      const mobile = smooth(0.045, 0.24, pull) * (0.84 - 0.48 * permeability[at])
      const share = mobile * smooth(0.004, 0.035, Math.max(rimAir, c[at]))
      if (share < 0.06) continue
      const area = strip * share
      const radius = clamp(Math.sqrt((3 * area) / Math.PI), 1.42, 2.32)
      const wash = Math.min(1, (3 * area) / (Math.PI * radius * radius))
      // Carry the bubble coordinates from the high mark on the sand.
      // The marker itself starts on the surviving, wet side of the lip.
      const sourceX = startX - dx * travel
      const sourceZ = startZ - dz * travel
      const offsetX = -dx * travel + 0.008 * Math.sin(11 * sourceX + 9 * sourceZ)
      const offsetZ = -dz * travel + 0.008 * Math.sin(-7 * sourceX + 13 * sourceZ)
      let prev = null
      let rest = 1.35
      for (let j = this.live.length - 1; j >= 0; j--) {
        const q = this.live[j]
        if (!q.wash || q.age > 0.34 || q.dx !== dx || q.dz !== dz) continue
        const cross = Math.abs((q.x - x) * dz - (q.z - z) * dx)
        if (cross < 0.4) continue
        const length = Math.hypot(q.x - x, q.z - z)
        if (length < rest) {
          rest = length
          prev = q
        }
      }
      // Initial reserve at unit loss rate. A wet web can outlast it.
      const life = 1.3 + 1.25 * smooth(0.012, 0.085, Math.max(rimAir, c[at]))
      const drop = marker(x, z, life, radius, prev, true)
      drop.dx = dx
      drop.dz = dz
      drop.wash = wash
      drop.rest = rest
      drop.offsetX = offsetX
      drop.offsetZ = offsetZ
      drop.sx = 0.47 * (dz * dz - dx * dx)
      this.live.push(drop)
      lifted += Math.PI * radius * radius * wash / 3
      this.emitted++
    }
    return lifted / (strip * count)
  }
  // Start a broken strand along the actual collision line. Ordinary
  // tracer transport takes over as the airborne part lands. Keep this
  // stream of random samples independent of the background rafts.
  strike(pool, hit) {
    const { depth, c } = pool.model
    const { w, h, dx, live, fizz } = this
    const a = (hit.x - pool.bounds.left) / dx - 0.5
    const b = (hit.z - pool.bounds.south) / dx - 0.5
    // Only air mixed between two opposed sheets can bind a strand.
    // Keep the markers independent so the flow can pull them apart.
    const mixing = pool.roller
      ? hit.power * smooth(0.008, 0.07, Math.max(0, hit.incoming) * Math.max(0, hit.returning))
      : 0
    let prev = null
    for (let k = -2; k <= 2 && live.length < this.limit; k++) {
      const side = (k + 0.6 * fizz() - 0.3) * 0.62
      const x = a - side * hit.nz + 0.36 * (fizz() - 0.5)
      const z = b + side * hit.nx + 0.36 * (fizz() - 0.5)
      if (x < 2 || x >= w - 2 || z < 2 || z >= h - 2) {
        prev = null
        continue
      }
      const i = Math.round(x) + w * Math.round(z)
      if (depth[i] <= 0.005 || c[i] < 0.04 || (pool.roller && pool.solid[i])) {
        prev = null
        continue
      }
      const life = 0.39 + 0.58 * fizz() + 0.8 * mixing
      const drop = marker(x, z, life, 0.84 + hit.power * fizz(), prev, mixing > 0.1)
      drop.sx = 0.26 * (hit.nz ** 2 - hit.nx ** 2)
      drop.sz = -0.52 * hit.nx * hit.nz
      live.push(drop)
      if (mixing > 0.1) prev = drop
      this.emitted++
    }
  }
  // Coordinates measured in solver cells. Ignore velocities inside walls.
  drift(field, x, z, solid, cell) {
    const i = (x | 0) + (z | 0) * this.w,
      j = i + this.w
    const r = x - (x | 0),
      s = z - (z | 0)
    // Preserve the flow along a face. Rock samples may be motionless
    // or carry water above the stone, neither belongs to this strand.
    if (solid && (solid[i] || solid[i + 1] || solid[j] || solid[j + 1])) {
      // Opposite wet corners separated by two rocks cannot exchange flow.
      if ((solid[i] && solid[j + 1]) || (solid[i + 1] && solid[j])) return field[cell]
      const a = solid[i] ? 0 : (1 - r) * (1 - s)
      const b = solid[i + 1] ? 0 : r * (1 - s)
      const c = solid[j] ? 0 : (1 - r) * s
      const d = solid[j + 1] ? 0 : r * s
      const sum = a + b + c + d
      return sum ? (field[i] * a + field[i + 1] * b + field[j] * c + field[j + 1] * d) / sum : 0
    }
    return (
      (field[i] * (1 - r) + field[i + 1] * r) * (1 - s) + (field[j] * (1 - r) + field[j + 1] * r) * s
    )
  }
  // One shared wall per candidate. Integrate thinning only while the
  // same two domes touch. A thicker film resists contact pressure.
  contacts(dt, pool) {
    const { head, nextCap, live, w, dx } = this
    head.fill(-1)
    const relax = Math.exp(-8 * dt)
    const maxCap = 0.014
    let maxOffset = 0
    for (let j = 0; j < live.length; j++) {
      const p = live[j]
      p.gapX = p.gapZ = 0
      if (!p.cap || p.strength < 0.025) {
        p.contact = null
        p.thinning = 0
        continue
      }
      // Relax the merged centre back onto the moving raft.
      p.capX *= relax
      p.capZ *= relax
      const x = p.x + p.capX, z = p.z + p.capZ
      const i = Math.round(p.x) + Math.round(p.z) * w
      let other = null, compression = 0
      // Bin by the raft, which does not move during this pass. A merged
      // cap's centre can move, including after its raft was already binned.
      const reach = (p.cap + maxCap) / dx + maxOffset
      const xmin = Math.max(0, Math.round(x - reach)), xmax = Math.min(w - 1, Math.round(x + reach))
      const zmin = Math.max(0, Math.round(z - reach)), zmax = Math.min(this.h - 1, Math.round(z + reach))
      for (let rz = zmin; rz <= zmax; rz++) for (let rx = xmin; rx <= xmax; rx++) {
        for (let k = head[rz * w + rx]; k >= 0; k = nextCap[k]) {
          const q = live[k]
          if (!q.cap) continue
          const qx = q.x + q.capX, qz = q.z + q.capZ
          const a = (qx - x) * dx, b = (qz - z) * dx
          const gap = p.level - q.level
          const squeeze = 1 - (a * a + b * b + gap * gap) / (p.cap + q.cap) ** 2
          if (squeeze <= compression || p.cap ** 3 + q.cap ** 3 > maxCap ** 3) continue
          // Contact is shorter than one cell. At a diagonal don't open a
          // shared wall across a dry or rocky corner, even if the caps overlap.
          const ax = Math.round(x), az = Math.round(z), bx = Math.round(qx), bz = Math.round(qz)
          const ai = az * w + ax, bi = bz * w + bx
          if (pool.solid[ai] || pool.solid[bi] ||
            Math.min(pool.model.depth[ai], pool.model.depth[bi]) < 0.0025) continue
          if (ax !== bx && az !== bz) {
            const l = az * w + bx, r = bz * w + ax
            if (pool.solid[l] || pool.solid[r] ||
              Math.min(pool.model.depth[l], pool.model.depth[r]) < 0.0025) continue
          }
          compression = squeeze
          other = q
        }
      }
      if (p.contact !== other) p.thinning = 0
      p.contact = other
      if (other) {
        const wet = Math.min(p.liquid * p.packed, other.liquid * other.packed)
        p.thinning += dt * (2 + 10 * compression) / (0.4 + wet)
        if (p.thinning >= 1) {
          if (p.cap >= other.cap) mergeCaps(p, other)
          else {
            mergeCaps(other, p)
            maxOffset = Math.max(maxOffset, Math.abs(other.capX), Math.abs(other.capZ))
          }
        }
      }
      maxOffset = Math.max(maxOffset, Math.abs(p.capX), Math.abs(p.capZ))
      nextCap[j] = head[i]
      head[i] = j
    }
  }
  advance(pool, dt) {
    const { live, w, h, random } = this
    const { u, v, c, depth, n } = pool.model
    const step = dt / this.dx
    const slip = pool.drift?.slip
    const roller = pool.roller
    const relax = Math.exp(-dt / 0.32)
    // Compression at the waterline leaves a narrow strip. A returning
    // film retains that aspect for longer than a turbulent impact.
    const relaxStrip = Math.exp(-dt / 1.12)
    const damping = Math.exp(-dt * 12)
    const drain = Math.exp(-dt * 4)
    for (let i = 0; i < n; i++)
      if (this.peeling[i])
        this.peeling[i] = depth[i] > 0.0025 && pool.drift?.lip[i] ? this.peeling[i] * drain : 0
    let kept = 0
    for (const drop of live) {
      const { x, z } = drop
      drop.strength = 0
      drop.age += dt
      if (drop.life <= 0) continue
      const col = Math.round(x), row = Math.round(z)
      const cell = col + row * w
      const k = slip ? step * (1 + slip[cell]) : step
      const a = x + 0.5 * k * this.drift(u, x, z, pool.solid, cell)
      const b = z + 0.5 * k * this.drift(v, x, z, pool.solid, cell)
      if (a < 1 || a >= w - 2 || b < 1 || b >= h - 2) continue
      let xx = x + k * this.drift(u, a, b, pool.solid, cell)
      let zz = z + k * this.drift(v, a, b, pool.solid, cell)
      if (drop.strand) {
        // A pinned root can slide along a wall. Only outward drag and
        // tension from the next knot spend its remaining adhesion.
        const nx = drop.normalX, nz = drop.normalZ
        const mx = xx - x + dt * drop.vx, mz = zz - z + dt * drop.vz
        const outward = Math.max(0, mx * nx + mz * nz)
        if (drop.grip) {
          // Cap adhesion by the remaining exposed face. A steady depth
          // must not multiply the same partial release on every tick.
          if (drop.wall) drop.grip = Math.min(drop.grip, wallGrip(pool.solid, depth, cell, w))
          const support = smooth(0.012, 0.14, pool.drift.lip[cell]) * drop.liquid
          const speed = outward / step
          // Accumulate excess pulling distance in cells. A brief tug
          // can subside before release. A detached root cannot re-pin.
          drop.peelWork = drop.peelWork * Math.exp(-dt * 2) +
            outward * smooth(0.09, 0.56, speed)
          const release = smooth(0.08, 0.2 + 0.86 * support, drop.peelWork)
          drop.grip = Math.min(drop.grip, (1 - release) * smooth(0, 0.26, support))
        }
        const drag = 0.48 * drop.grip
        xx = x + mx * (1 - drag) - 0.52 * drop.grip * outward * nx
        zz = z + mz * (1 - drag) - 0.52 * drop.grip * outward * nz
        drop.vx *= damping
        drop.vz *= damping
      }
      // A fresh raft folds over the slower sheet. Catch returning strands
      // at a live compression, leaving their along-crest motion intact.
      const young = roller && !drop.wash && drop.age < 0.36 ? 1 - smooth(0.12, 0.36, drop.age) : 0
      if (roller && roller.air[cell]) {
        const rx = step * roller.u[cell],
          rz = step * roller.v[cell]
        const follow = roller.follow(cell)
        const opposed = (x - xx) * rx + (z - zz) * rz
        if (young < 1 && pool.front[cell] > 0.03 && (opposed > 0 || drop.wash)) {
          const travel = Math.sqrt(rx * rx + rz * rz)
          const back = travel ? opposed / travel : 0
          const caught = (1 - young) * follow * smooth(0.03, 0.4, pool.front[cell])
          // Cancel only opposing motion. A slower strand can already
          // be going shoreward when the next lip overtakes it.
          if (back > 0) {
            xx += rx * ((caught * back) / travel)
            zz += rz * ((caught * back) / travel)
          }
          let crossing = back > 0 ? 1 : 0
          if (drop.wash && pool.dt && travel + back > 0) {
            const rise = (depth[cell] + pool.model.bed[cell] - pool.model.head[cell]) / pool.dt
            // A fresh group can ride its own front. Reuse the raft's
            // transition to independent motion for same-direction capture.
            const old = smooth(0.12, 0.36, drop.age)
            crossing = Math.max(smooth(0, 0.09, back / step), old * smooth(0.06, 0.3, rise))
          }
          // Only the distance swept relative to this knot covers its
          // pattern. Leave the sheltered end and water tracer alone.
          if (crossing) {
            const radius = (drop.radius ?? 1) / 3
            drop.coherence = (drop.coherence ?? 1) * Math.exp(-caught * crossing * (travel + back) / radius)
            if (drop.coherence < 0.01) continue
          }
        }
        xx += follow * young * (x + rx - xx)
        zz += follow * young * (z + rz - zz)
      }
      if (drop.wash) {
        // The retreating contact sweeps floating bubbles off the bed.
        // Interpolate toward the next deeper cell, bounded by the local
        // shallow-water wave speed. Never pull a patch through a wall.
        const d = this.drift(depth, xx, zz)
        if (d < 0.008) {
          const [nx, nz] = wetNormal(pool, cell, w, drop.dx, drop.dz)
          const back = (xx - x) * nx + (zz - z) * nz
          const ax = Math.abs(nx) > Math.abs(nz) ? Math.sign(nx) : 0
          const az = ax ? 0 : Math.sign(nz)
          const down = cell + ax + az * w
          if (back > 0 && !pool.solid[down] && pool.weight[down] > 0 && depth[down] > d) {
            const shift = Math.min((0.008 - d) / (depth[down] - d), step * Math.sqrt(9.81 * depth[down]))
            xx += shift * ax
            zz += shift * az
          }
        }
      }
      if (xx < 1 || xx >= w - 2 || zz < 1 || zz >= h - 2) continue
      let nextCol = Math.round(xx), nextRow = Math.round(zz)
      let i = nextCol + nextRow * w
      // A centre crossing the last wet face used to erase the whole
      // patch. Keep the tangential step where possible. Only the part
      // swept into the bank loses coherence over the patch radius.
      let blocked = depth[i] < 0.0025 || pool.solid?.[i]
      if (!blocked && nextCol !== col && nextRow !== row) {
        // A wet diagonal can lie behind a rock. Compare times to the
        // two faces without dividing. At an exact corner require both.
        const mx = xx - x, mz = zz - z
        const tx = Math.abs((col + 0.5 * Math.sign(mx) - x) * mz)
        const tz = Math.abs((row + 0.5 * Math.sign(mz) - z) * mx)
        const a = nextCol + row * w, b = col + nextRow * w
        blocked = (tx <= tz && (depth[a] < 0.0025 || pool.solid?.[a])) ||
          (tz <= tx && (depth[b] < 0.0025 || pool.solid?.[b]))
      }
      if (i !== cell && blocked) {
        const across = nextCol + row * w
        const along = col + nextRow * w
        const slideX = depth[across] >= 0.0025 && !pool.solid?.[across]
        const slideZ = depth[along] >= 0.0025 && !pool.solid?.[along]
        const moveX = xx - x, moveZ = zz - z
        if (slideX && (!slideZ || Math.abs(moveX) > Math.abs(moveZ))) zz = z
        else if (slideZ) xx = x
        else {
          xx = x
          zz = z
        }
        const lost = Math.hypot(moveX - (xx - x), moveZ - (zz - z))
        drop.coherence = (drop.coherence ?? 1) * Math.exp(-3 * lost / (drop.radius ?? 1))
        if (drop.coherence < 0.01) continue
        nextCol = Math.round(xx)
        nextRow = Math.round(zz)
        i = nextCol + nextRow * w
      }
      const film = young ? Math.max(c[i], roller.air[i] * young) : c[i]
      if (depth[i] < 0.0025 || pool.solid?.[i]) continue
      // Once separated, the same patch cannot brighten every time it
      // crosses a fresh pocket of tracer. Let its last entrained bubbles
      // drain across a clear cell instead of cutting at a cell boundary.
      if (!drop.wash) {
        const air = Math.min(1, film * 1.7)
        const previous = drop.air ?? air
        const target = drop.age > 0.12 ? Math.min(air, previous) : air
        drop.air = target + Math.max(0, previous - target) * damping
        if (drop.air < 0.002) continue
      }
      // Submerge only the part overtaken by the next bore. Use this
      // solver step's rise, not the last displayed surface or a timer.
      if (drop.strand && depth[i] > 0.12 && pool.dt) {
        const rise = (depth[i] + pool.model.bed[i] - pool.model.head[i]) / pool.dt
        drop.coherence *= Math.exp(-dt * burialRate(depth[i], rise))
        if (drop.coherence < 0.01) continue
      }
      const exposed = 1 - smooth(0.003, 0.046, depth[i])
      const loss = 0.7 + 1.9 * (pool.permeability?.[i] ?? 0)
      if (drop.liquid !== undefined) {
        // The same world-space warp as bubbleUV at birth. Pickups already
        // have their own displaced origin on the stationary wet sand.
        if (drop.offsetX === undefined) {
          const wx = pool.bounds.left + (x + 0.5) * this.dx
          const wz = pool.bounds.south + (z + 0.5) * this.dx
          drop.offsetX = 0.008 * Math.sin(11 * wx + 9 * wz)
          drop.offsetZ = 0.008 * Math.sin(-7 * wx + 13 * wz)
        }
        if (drop.cap === undefined) {
          // Seed once in material space. Adjacent pickups can share the
          // same air concentration, lifetime and kernel radius.
          const a = pool.bounds.left + (x + 0.5) * this.dx + drop.offsetX
          const b = pool.bounds.south + (z + 0.5) * this.dx + drop.offsetZ
          const hash = Math.sin(a * 124.12 + b * 311.7 + drop.life) * 43758.5453
          drop.seed = hash - Math.floor(hash)
          drop.cap = 0.0027 * (1.25 + 2.55 * drop.seed ** 2)
        }
        drop.offsetX += (x - xx) * this.dx
        drop.offsetZ += (z - zz) * this.dx
        drop.level = (pool.model.bed?.[i] ?? 0) + depth[i]
        // Drain fastest on exposed, permeable sand. Integrate dh/dt =
        // -k h² exactly so a nearly empty film loses liquid more slowly.
        const rate = shelteredDrain + exposed * loss * (drop.wash ? 0.48 : 1)
        drop.liquid /= 1 + dt * rate * drop.liquid
      }
      drop.x = xx
      drop.z = zz
      // Sample the velocity gradient inside the wet sheet. A dry cell
      // or a wall has no surface velocity to compare with this patch.
      const l = depth[i - 1] > 0.0025 && !pool.solid?.[i - 1] ? i - 1 : i
      const r = depth[i + 1] > 0.0025 && !pool.solid?.[i + 1] ? i + 1 : i
      const s = depth[i - w] > 0.0025 && !pool.solid?.[i - w] ? i - w : i
      const t = depth[i + w] > 0.0025 && !pool.solid?.[i + w] ? i + w : i
      // A one-sided difference spans one cell instead of two. Keep the
      // same strain and rotation for a linear flow along either shoulder.
      const gx = l === i || r === i ? 2 : 1
      const gz = s === i || t === i ? 2 : 1
      const ux = gx * (u[r] - u[l]),
        vz = gz * (v[t] - v[s])
      const vx = gx * (v[r] - v[l]),
        uz = gz * (u[t] - u[s])
      // The ellipse stores cos(2 theta), sin(2 theta) times stretch.
      // Rotate by twice the local spin using a length-preserving midpoint
      // step, then apply strain. A rigid eddy turns an existing strand.
      const spin = 0.25 * k * (vx - uz)
      if (drop.cap && dt > 0) bendCap(drop, dt, spin, 0.25 * k * (ux - vz), 0.25 * k * (vx + uz))
      const scale = (drop.wash ? relaxStrip : relax) / (1 + spin * spin)
      const cos = scale * (1 - spin * spin),
        sin = scale * 2 * spin
      const sx = cos * drop.sx - sin * drop.sz + 0.25 * k * (ux - vz)
      const sz = sin * drop.sx + cos * drop.sz + 0.25 * k * (vx + uz)
      // d log(area)/dt = div(u). Spreading transfers packed coverage
      // to the porous web. Recompression cannot mend burst films.
      // The water solver already accounts for the loss of actual air.
      if (ux + vz > 0) drop.packed = (drop.packed ?? 1) * Math.exp(-0.5 * k * (ux + vz))
      // Thin swash pulls the surviving rafts into longer threads.
      // Keep the area fixed and the footprint inside the atlas gutter.
      const stretch = pool.porous ? 0.56 - 0.2 * smooth(0.03, 0.12, depth[i]) : 0.36
      const limit = stretch / Math.max(stretch, Math.sqrt(sx * sx + sz * sz))
      drop.sx = sx * limit
      drop.sz = sz * limit
      // The strand was subtracted from the stranded strip once. Let
      // its own liquid drain over clear water without reloading it
      // from each new cell or losing it at a tracer threshold.
      // Integrate loss of visibility along the trajectory. Thin,
      // stretched tips run out before their sheltered, wet roots.
      // A positive minimum rate also bounds residency in still water.
      const support = (drop.packed ?? 1) * (drop.wash ? drop.liquid : drop.air)
      const rate = minimumAging + 0.62 * (1 - support) + 0.32 * exposed * loss
      drop.spent = (drop.spent ?? drop.age - dt) + dt * rate
      const remaining = 1 - smooth(0.4, 1, drop.spent / drop.life)
      if (!remaining) continue
      // The same liquid reserve that holds the stretched neck together
      // sets the remaining opacity. Stranded sand pickups stay separate.
      const reserve = drop.strand ? drop.liquid * drop.packed : drop.liquid
      const cover = drop.wash
        ? drop.wash * smooth(0.11, 0.45, reserve) * smooth(0, 0.1, drop.age)
        : drop.air * clamp(drop.age * 13)
      drop.strength = (drop.coherence ?? 1) * cover * remaining * smooth(0.0025, 0.007, depth[i])
      // Each predecessor has already moved or retired in this pass.
      // Tear permanently on extension, depletion or a dry/solid corner.
      const prev = drop.prev
      if (prev) {
        const px = Math.round(prev.x)
        const pz = Math.round(prev.z)
        const a = nextCol + pz * w
        const b = px + nextRow * w
        const length = Math.hypot(xx - prev.x, zz - prev.z)
        const reach = Math.min(1.8, 3 * drop.rest)
        if (!prev.strength || length > reach) drop.prev = null
        else if (drop.wash) {
          if (!wetLink(pool, prev.x, prev.z, xx, zz, w)) drop.prev = null
        } else if (
          Math.abs(nextCol - px) > 1 ||
          Math.abs(nextRow - pz) > 1 ||
          pool.solid[a] ||
          pool.solid[b] ||
          Math.min(depth[a], depth[b]) < 0.0025 ||
          Math.min(c[a], c[b]) < 0.015
        ) drop.prev = null
        if (drop.prev && drop.liquid !== undefined) connectFilm(drop, prev, length, reach, dt)
        if (drop.strand && drop.prev && length > drop.rest) {
          // Only the surviving bridge transmits tension. Free ends keep
          // their momentum without a final tug across the open gap.
          const load = Math.min(0.68, length - drop.rest)
          const pull = 62 * dt * drop.bridge * load / length
          const fx = pull * (xx - prev.x), fz = pull * (zz - prev.z)
          drop.vx -= fx
          drop.vz -= fz
          prev.vx += fx
          prev.vz += fz
        }
      }
      live[kept++] = drop
    }
    live.length = kept
    // Resolve one of the larger bubbles per connected marker. Store its
    // radius once. A broad dome needs more liquid to withstand stretching
    // than a small one near the capillary length of water (~2.7 mm).
    // Evaluate after exchange, including transfers from later neighbours.
    for (const p of live) {
      if (p.liquid === undefined || p.cap === 0) continue
      // Elongation leaves less liquid per unit wall at the tips.
      const extension = Math.sqrt(p.sx * p.sx + p.sz * p.sz)
      const reserve = p.liquid * p.packed - 0.11 * (p.cap / 0.0027) * (1 + extension)
      p.intact = Math.min(p.intact ?? 1, smooth(0, 0.14, reserve))
      if (!p.intact) p.cap = 0
    }
    if (pool.porous) {
      this.contacts(dt, pool)
      // Open both facing rims, leaving the outer arcs intact. Do this
      // after resolving all contacts so a consumed cap cannot cut a hole.
      for (const p of live) {
        const q = p.contact
        if (!q?.cap || !p.cap || p.thinning <= 0.46) continue
        const x = q.x + q.capX - p.x - p.capX
        const z = q.z + q.capZ - p.z - p.capZ
        const scale = smooth(0.46, 1, p.thinning) / Math.max(0.001, Math.hypot(x, z))
        p.gapX += x * scale
        p.gapZ += z * scale
        q.gapX -= x * scale
        q.gapZ -= z * scale
      }
    }
    // Take a random sample of turbulent wet cells. Small groups start
    // together, stretch out in shear and converge on the lee side.
    const trials = Math.ceil(n * 0.24 * dt * 60)
    for (let t = 0; t < trials && live.length < this.limit - 4; t++) {
      const i = (random() * n) | 0
      if (depth[i] < 0.012 || pool.weight[i] < 0.15 || c[i] < 0.12) continue
      if (random() > (0.012 + 0.08 * pool.shear[i]) * c[i]) continue
      const x = i % w,
        z = Math.floor(i / w)
      if (x < 2 || z < 2 || x > w - 3 || z > h - 3) continue
      // In the agitated wake, seed groups along the stretching axis of
      // the local rate of strain. Keep scattered bubbles in quiet pools.
      const linked = pool.porous && pool.shear[i] > 0.12
      let a = random() * Math.PI * 2
      if (linked) {
        const stretch = u[i + 1] - u[i - 1] - v[i + w] + v[i - w]
        const shear = v[i + 1] - v[i - 1] + u[i + w] - u[i - w]
        if (stretch * stretch + shear * shear > 0.0025) a = 0.5 * Math.atan2(shear, stretch)
      }
      const dx = Math.cos(a), dz = Math.sin(a)
      let prev = null
      for (let j = -1; j < 2; j++) {
        const xx = x + dx * j * 0.55 + (random() - 0.5) * 0.59,
          zz = z + dz * j * 0.55 + (random() - 0.5) * 0.59
        const at = Math.round(xx) + w * Math.round(zz)
        if (depth[at] < 0.004 || pool.solid?.[at]) {
          prev = null
          continue
        }
        const drop = marker(xx, zz, 0.82 + random() * 2.48, 0.8 + random() * 1.56, prev, linked)
        live.push(drop)
        if (linked) prev = drop
        this.emitted++
      }
    }
  }
  // Splat sub-cell densities into the top 3/4 of the shared pool atlas.
  // Blending in water material space keeps occlusion, shadows and relief.
  paint(bytes) {
    const film = this.film
    film?.begin()
    const pitch = 3 * this.w
    let end = pitch * this.h
    bytes.fill(0, 4 * end)
    for (const p of this.live) {
      if (!p.strength) continue
      const carried = film && p.offsetX !== undefined
      if (carried) film.orient(p)
      // Split one knot's area between the thinning span and its free
      // end. At rupture the endpoint is already riding its own path.
      const span = p.prev ? Math.min(p.bridge ?? 1, p.prev.strength / p.strength) : 0
      if (span) end = this.stamp(bytes, end, p, p.prev, span, carried)
      if (span < 1) end = this.stamp(bytes, end, p, null, 1 - span, carried)
    }
    // The height/flow rows always change. Empty rows beyond the last
    // visible foam texel don't need to travel to the shared texture.
    this.paintedRows = Math.min(4 * this.h, Math.ceil(end / pitch))
    film?.finish()
  }
  stamp(bytes, end, p, prev, share, carried) {
    const pitch = 3 * this.w
    const film = this.film
    let x = 3 * p.x + 1,
      z = 3 * p.z + 1 + this.h
    // Invert the stretch at constant area. A draining patch can
    // lengthen into a thin thread without manufacturing new coverage.
    const { sx = 0, sz = 0 } = p
    let radius = p.radius, strength = p.strength * share
    const stretch = Math.sqrt(sx * sx + sz * sz)
    const scale = 1 / Math.sqrt(1 - stretch * stretch)
    let alongX = 0, alongZ = 0, tailX = 0, tailZ = 0, shift = 0
    // Sweep a rounded kernel between neighbours. For (1-r²)² the
    // two caps integrate to pi*w²/3 and the strip to 16*w*L/15.
    // Solve for width at fixed area. Inset by half a texel at each end
    // to leave room for the neighbouring junction under filtering.
    if (prev) {
      const dx = 1.5 * (prev.x - p.x)
      const dz = 1.5 * (prev.z - p.z)
      const length = Math.sqrt(dx * dx + dz * dz)
      shift = smooth(0, 0.5, length)
      x += dx * shift
      z += dz * shift
      if (length > 0.5) {
        // Measure and project in the same area-preserving coordinates
        // as the caps. A cross-current stretches the attached film too.
        const u = ((1 - sx) * dx - sz * dz) * scale
        const v = ((1 + sx) * dz - sz * dx) * scale
        const d2 = u * u + v * v
        const inset = 1 - 0.5 / length
        tailX = dx * inset
        tailZ = dz * inset
        alongX = ((1 - sx) * u - sz * v) * scale / d2
        alongZ = ((1 + sx) * v - sz * u) * scale / d2
        const area = radius * radius
        const strip = 16 * inset * Math.sqrt(d2) / (5 * Math.PI)
        radius = Math.max(0.85, Math.sqrt(area + strip * strip) - strip)
        strength *= area / (radius * (radius + 2 * strip))
      }
    }
    const r = radius * (1 + stretch) * scale
    const inv = scale / radius
    // Drain at different rates as each raft ages. Store fresh coverage
    // and two outward slope components premultiplied by coverage so
    // bilinear filtering into clear water cannot introduce a dark rim.
    const fresh = (p.packed ?? 1) * (p.liquid ?? 1) * clamp(1 - p.age / (0.2 + 0.45 * p.life)) ** 2
    const rx = r + Math.abs(tailX), rz = r + Math.abs(tailZ)
    const extent = Math.abs(tailX * alongX + tailZ * alongZ)
    // A stretched end can reach past the atlas gutter. Keep the
    // underlying water rows and the neighbouring patch untouched.
    const right = Math.min(pitch - 1, x + rx), top = Math.min(4 * this.h - 1, z + rz)
    const left = Math.max(0, Math.ceil(x - rx))
    for (let b = Math.max(this.h, Math.ceil(z - rz)); b <= top; b++) {
      for (let a = left; a <= right; a++) {
        const along = extent ? (a - x) * alongX + (b - z) * alongZ : 0
        const t = extent ? clamp(along / extent, -1, 1) : 0
        const u = a - x - tailX * t, v = b - z - tailZ * t
        const dx = ((1 - sx) * u - sz * v) * inv
        const dz = ((1 + sx) * v - sz * u) * inv
        const f = 1 - dx * dx - dz * dz
        if (f <= 0) continue
        const pixel = b * pitch + a
        const j = 4 * pixel
        const add = Math.round((255 - bytes[j]) * strength * f * f)
        if (!add) continue
        if (carried) {
          const blend = extent ? clamp(0.5 + 0.5 * along) : 0.5 * shift
          film.deposit(a, b - this.h, add * p.liquid, p, blend)
        }
        end = Math.max(end, pixel + 1)
        bytes[j] += add
        bytes[j + 1] += Math.round(add * fresh)
        bytes[j + 2] += Math.round(add * (0.5 + 0.5 * dx))
        bytes[j + 3] += Math.round(add * (0.5 + 0.5 * dz))
      }
    }
    return end
  }
}
