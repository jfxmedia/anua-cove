// Small surface patches ride the current with the surface foam. They supply
// visible streaks and clear gaps on top of the conserved tracer, without
// simulating or transferring any additional water.
import { clamp, rng, smooth } from './coast.js'

// A 1.05-cell strand can straddle two integer boundaries for a single
// tick. Test the intervening water before deciding the strand has torn.
function wetLink(pool, x0, z0, x1, z1, w) {
  const { depth, c } = pool.model
  const left = Math.min(x0, x1)
  const right = Math.max(x0, x1)
  const top = Math.max(z0, z1)
  for (let z = Math.min(z0, z1); z <= top; z++) {
    for (let x = left; x <= right; x++) {
      const i = z * w + x
      if (pool.solid[i] || depth[i] < 0.0025 || c[i] < 0.004) return false
    }
  }
  return true
}

export class FoamTrails {
  constructor(w, h, dx, compact) {
    this.w = w
    this.h = h
    this.paintedRows = h
    this.dx = dx
    this.limit = compact ? 1350 : 2360
    this.live = []
    this.reset()
  }
  reset() {
    this.live.length = 0
    this.film?.begin()
    this.random = rng(571922)
    this.fizz = rng(74835)
    this.emitted = 0
  }
  // Subdivide the actual crossing into knots at the local solver scale.
  // A coarse survey must not leave isolated dots a quarter metre apart.
  pickup(pool, cell, up, step, width, peak) {
    const { model, weight, solid, permeability } = pool
    const { depth, c, u, v } = model
    const i = cell.poolIndex
    if (i < 0 || weight[i] < 1 || solid[i] || depth[i] < 0.0025 || c[i] < 0.012) return 0
    const dx = (cell.x - up.x) / step,
      dz = (cell.z - up.z) / step
    const speed = dx * u[i] + dz * v[i]
    if (speed <= 0 || this.live.length >= this.limit) return 0
    // A shallow, fast current pulls more loose. Compacted tracks retain
    // a film while water in the more permeable sand drains away.
    const pull = speed / Math.sqrt(9.81 * depth[i])
    const mobile = smooth(0.045, 0.24, pull) * (0.84 - 0.48 * permeability[i])
    const share = mobile * smooth(0.012, 0.055, c[i])
    if (share < 0.16) return 0
    const count = Math.ceil(step / this.dx)
    const spacing = step / count
    const reach = step * peak
    const { left, south } = pool.bounds
    // Integral of the atlas kernel (1 - r²)² is pi/3. Keep a small
    // footprint resolvable, reducing its opacity by the missing area.
    const area = (9 * spacing * width * share) / (this.dx * this.dx)
    const radius = clamp(Math.sqrt((3 * area) / Math.PI), 1.42, 2.32)
    const wash = Math.min(1, (3 * area) / (Math.PI * radius * radius))
    let lifted = 0
    for (let k = 0; k < count && this.live.length < this.limit; k++) {
      const side = (k + 0.5) * spacing - 0.5 * step
      const startX = cell.x - dz * side
      const startZ = cell.z + dx * side
      const x = (startX - left) / this.dx - 0.5
      const z = (startZ - south) / this.dx - 0.5
      if (x < 2 || x >= this.w - 2 || z < 2 || z >= this.h - 2) continue
      const at = Math.round(x) + Math.round(z) * this.w
      if (solid[at] || weight[at] < 1 || depth[at] < 0.0025 || c[at] < 0.012) continue
      if (dx * u[at] + dz * v[at] <= 0) continue
      // Carry the bubble coordinates from the high mark on the sand.
      // The marker itself starts on the surviving, wet side of the lip.
      const sourceX = startX - dx * reach
      const sourceZ = startZ - dz * reach
      const offsetX = -dx * reach + 0.008 * Math.sin(11 * sourceX + 9 * sourceZ)
      const offsetZ = -dz * reach + 0.008 * Math.sin(-7 * sourceX + 13 * sourceZ)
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
      this.live.push({
        x, z, dx, dz, wash, radius, prev, rest, offsetX, offsetZ,
        age: 0,
        life: 0.88 + smooth(0.012, 0.085, c[at]),
        sx: 0.47 * (dz * dz - dx * dx),
        sz: 0,
        packed: 1,
        strength: 0,
      })
      lifted++
      this.emitted++
    }
    return (lifted / count) * share * Math.min(1, (Math.PI * radius * radius) / (3 * area))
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
      const drop = {
        x,
        z,
        age: 0,
        life: 0.39 + 0.58 * fizz() + 0.8 * mixing,
        radius: 0.84 + hit.power * fizz(),
        sx: 0.26 * (hit.nz ** 2 - hit.nx ** 2),
        sz: -0.52 * hit.nx * hit.nz,
        packed: 1,
        strength: 0,
        prev,
        rest: prev ? Math.max(0.32, Math.hypot(x - prev.x, z - prev.z)) : 0,
      }
      live.push(drop)
      if (mixing > 0.1) prev = drop
      this.emitted++
    }
  }
  // Coordinates measured in solver cells. Ignore velocities inside walls.
  drift(field, x, z) {
    const i = (x | 0) + (z | 0) * this.w,
      j = i + this.w
    const r = x - (x | 0),
      s = z - (z | 0)
    return (
      (field[i] * (1 - r) + field[i + 1] * r) * (1 - s) + (field[j] * (1 - r) + field[j + 1] * r) * s
    )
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
    let kept = 0
    for (const drop of live) {
      const { x, z } = drop
      drop.strength = 0
      drop.age += dt
      if (drop.age >= drop.life) continue
      const cell = Math.round(x) + Math.round(z) * w
      const k = slip ? step * (1 + slip[cell]) : step
      const a = x + 0.5 * k * this.drift(u, x, z)
      const b = z + 0.5 * k * this.drift(v, x, z)
      if (a < 1 || a >= w - 2 || b < 1 || b >= h - 2) continue
      let xx = x + k * this.drift(u, a, b)
      let zz = z + k * this.drift(v, a, b)
      // A fresh raft folds over the slower sheet. Catch returning strands
      // at a live compression, leaving their along-crest motion intact.
      const young = roller && !drop.wash && drop.age < 0.36 ? 1 - smooth(0.12, 0.36, drop.age) : 0
      if (roller && roller.air[cell]) {
        const rx = step * roller.u[cell],
          rz = step * roller.v[cell]
        const follow = roller.follow(cell)
        const opposed = (x - xx) * rx + (z - zz) * rz
        if (opposed > 0 && young < 1 && pool.front[cell] > 0) {
          const travel = Math.sqrt(rx * rx + rz * rz)
          const caught = (1 - young) * follow * smooth(0.03, 0.4, pool.front[cell])
          const back = opposed / travel
          xx += rx * ((caught * back) / travel)
          zz += rz * ((caught * back) / travel)
          // Retire the optical patch as the lip crosses its radius (three
          // atlas texels per solver cell). The water retains its tracer.
          const radius = (drop.radius ?? 1) / 3
          drop.coherence = (drop.coherence ?? 1) * Math.exp((-caught * (travel + back)) / radius)
          if (drop.coherence < 0.01) continue
        }
        xx += follow * young * (x + rx - xx)
        zz += follow * young * (z + rz - zz)
      }
      if (drop.wash) {
        // The retreating contact sweeps floating bubbles off the bed.
        // Interpolate toward the next deeper cell, bounded by the local
        // shallow-water wave speed. Never pull a patch through a wall.
        const d = this.drift(depth, xx, zz)
        if (d < 0.008 && (xx - x) * drop.dx + (zz - z) * drop.dz > 0) {
          const down = cell + drop.dx + drop.dz * w
          if (!pool.solid[down] && pool.weight[down] === 1 && depth[down] > d) {
            const shift = Math.min((0.008 - d) / (depth[down] - d), step * Math.sqrt(9.81 * depth[down]))
            xx += shift * drop.dx
            zz += shift * drop.dz
          }
        }
      }
      if (xx < 1 || xx >= w - 2 || zz < 1 || zz >= h - 2) continue
      const i = Math.round(xx) + Math.round(zz) * w
      const film = young ? Math.max(c[i], roller.air[i] * young) : c[i]
      if (depth[i] < 0.0025 || film < (drop.wash ? 0.004 : 0.015) || (roller && pool.solid[i])) continue
      if (drop.wash) {
        drop.offsetX += (x - xx) * this.dx
        drop.offsetZ += (z - zz) * this.dx
      }
      drop.x = xx
      drop.z = zz
      // Sample the velocity gradient inside the wet sheet. A dry cell
      // or a wall has no surface velocity to compare with this patch.
      const l = depth[i - 1] > 0.0025 && !pool.solid?.[i - 1] ? i - 1 : i
      const r = depth[i + 1] > 0.0025 && !pool.solid?.[i + 1] ? i + 1 : i
      const s = depth[i - w] > 0.0025 && !pool.solid?.[i - w] ? i - w : i
      const t = depth[i + w] > 0.0025 && !pool.solid?.[i + w] ? i + w : i
      const ux = u[r] - u[l],
        vz = v[t] - v[s]
      const vx = v[r] - v[l],
        uz = u[t] - u[s]
      // The ellipse stores cos(2 theta), sin(2 theta) times stretch.
      // Rotate by twice the local spin using a length-preserving midpoint
      // step, then apply strain. A rigid eddy turns an existing strand.
      const spin = 0.25 * k * (vx - uz)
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
      const cover = drop.wash
        ? drop.wash * smooth(0.004, 0.023, film) * smooth(0, 0.1, drop.age)
        : clamp(film * 1.7) * clamp(drop.age * 13)
      drop.strength = (drop.coherence ?? 1) * cover * clamp((drop.life - drop.age) * 2.5)
      // Each predecessor has already moved or retired in this pass.
      // Tear permanently on extension, depletion or a dry/solid corner.
      const prev = drop.prev
      if (prev) {
        const px = Math.round(prev.x)
        const pz = Math.round(prev.z)
        const a = Math.round(xx) + pz * w
        const b = px + Math.round(zz) * w
        const length = Math.hypot(xx - prev.x, zz - prev.z)
        if (!prev.strength || length > Math.min(1.8, 3 * drop.rest)) drop.prev = null
        else if (drop.wash) {
          if (!wetLink(pool, px, pz, Math.round(xx), Math.round(zz), w)) drop.prev = null
        } else if (
          Math.abs(Math.round(xx) - px) > 1 ||
          Math.abs(Math.round(zz) - pz) > 1 ||
          pool.solid[a] ||
          pool.solid[b] ||
          Math.min(depth[a], depth[b]) < 0.0025 ||
          Math.min(c[a], c[b]) < 0.015
        ) drop.prev = null
      }
      live[kept++] = drop
    }
    live.length = kept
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
      const a = random() * Math.PI * 2,
        dx = Math.cos(a),
        dz = Math.sin(a)
      for (let j = -1; j < 2; j++) {
        const xx = x + dx * j * 0.55 + (random() - 0.5) * 0.59,
          zz = z + dz * j * 0.55 + (random() - 0.5) * 0.59
        if (depth[Math.round(xx) + w * Math.round(zz)] < 0.004) continue
        live.push({
          x: xx,
          z: zz,
          life: 0.82 + random() * 2.48,
          age: 0,
          sx: 0,
          sz: 0,
          radius: 0.8 + random() * 1.56,
          packed: 1,
          strength: 0,
        })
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
      let x = 3 * p.x + 1,
        z = 3 * p.z + 1 + this.h
      // Invert the stretch at constant area. A draining patch can
      // lengthen into a thin thread without manufacturing new coverage.
      let { sx = 0, sz = 0, radius, strength } = p
      const carried = film && p.wash
      if (carried) film.orient(p)
      let alongX = 0, alongZ = 0
      // Redistribute this patch along its actual advected segment. The
      // ellipse has axes L and radius²/L, so stretching creates no air.
      if (p.prev) {
        const dx = 1.5 * (p.prev.x - p.x)
        const dz = 1.5 * (p.prev.z - p.z)
        const d2 = dx * dx + dz * dz
        const length = Math.sqrt(d2) + 1
        if (length > radius && d2 > 0.01) {
          x += dx
          z += dz
          if (carried) {
            alongX = dx / (2 * d2)
            alongZ = dz / (2 * d2)
          }
          const area = radius * radius
          // Filter sub-texel widths without gaining opacity.
          const width = Math.max(0.85, area / length)
          const strain = (length - width) / ((length + width) * d2)
          sx = strain * (dx * dx - dz * dz)
          sz = strain * 2 * dx * dz
          strength = Math.min(strength, p.prev.strength) * (area / (length * width))
          radius = Math.sqrt(length * width)
        }
      }
      const stretch = Math.sqrt(sx * sx + sz * sz)
      const scale = 1 / Math.sqrt(1 - stretch * stretch)
      const r = radius * (1 + stretch) * scale
      const inv = scale / radius
      // Drain at different rates as each raft ages. Store fresh coverage
      // and two outward slope components premultiplied by coverage so
      // bilinear filtering into clear water cannot introduce a dark rim.
      const fresh = (p.packed ?? 1) * clamp(1 - p.age / (0.2 + 0.45 * p.life)) ** 2
      for (let b = Math.ceil(z - r); b <= z + r; b++) {
        for (let a = Math.ceil(x - r); a <= x + r; a++) {
          const dx = ((1 - sx) * (a - x) - sz * (b - z)) * inv
          const dz = ((1 + sx) * (b - z) - sz * (a - x)) * inv
          const f = 1 - dx * dx - dz * dz
          if (f <= 0) continue
          const pixel = b * pitch + a
          const j = 4 * pixel
          const add = Math.round((255 - bytes[j]) * strength * f * f)
          if (!add) continue
          if (carried) {
            const blend = alongX || alongZ ? clamp(0.5 + (a - x) * alongX + (b - z) * alongZ) : 0
            film.deposit(a, b - this.h, add, p, blend)
          }
          end = Math.max(end, pixel + 1)
          bytes[j] += add
          bytes[j + 1] += Math.round(add * fresh)
          bytes[j + 2] += Math.round(add * (0.5 + 0.5 * dx))
          bytes[j + 3] += Math.round(add * (0.5 + 0.5 * dz))
        }
      }
    }
    // The height/flow rows always change. Empty rows beyond the last
    // visible foam texel don't need to travel to the shared texture.
    this.paintedRows = Math.min(4 * this.h, Math.ceil(end / pitch))
    film?.finish()
  }
}
