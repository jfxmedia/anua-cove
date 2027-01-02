import { wadingLegs, partCurrent } from './rapid-body.js'
import { pullLoad, kickLoad } from './breaststroke.js'

// Sparse forces in metres on an 8 m patch. The GPU owns the evolving
// surface and tracers. CPU work here only touches the source footprints.
const { abs, hypot, sin, round, max, min } = Math
const byte = (v) => min(255, max(0, round(v)))
const sat = (v) => min(1, max(0, v))

// Integrate a radial impact over each texel. Round the water crossing
// each face once, so one cell's loss is its neighbour's gain even for
// a tiny drop between texels. In the continuum this gives (4d-1)(1-d)².
function flux(x, zz, inverse, gain) {
  const w = 1 - (x * x + zz) * inverse
  return w > 0 ? round(gain * x * w * w * w) : 0
}
// A directional dipole. Shared face fluxes cancel to the byte, so
// repeated pressure on stationary legs cannot steadily add water.
function bowFlux(x, zz, gain) {
  const w = 1 - (x * x + zz)
  return w > 0 ? round(gain * w * w * w) : 0
}
export function cavity(x, z, radius, power) {
  const xx = x * x, zz = z * z
  if (xx + zz >= (radius + 0.5) ** 2) return 0
  const inverse = 1 / (radius * radius), gain = power * 0.5
  return flux(x - 0.5, zz, inverse, gain) - flux(x + 0.5, zz, inverse, gain) +
    flux(z - 0.5, xx, inverse, gain) - flux(z + 0.5, xx, inverse, gain)
}

export class WakeInput {
  constructor(size = 160) {
    this.n = size
    this.ppm = size / 8
    this.bytes = new Uint8Array(4 * size * size)
    this.empty = new Uint8Array(this.bytes.length).fill(128)
    for (let i = 3; i < this.empty.length; i += 4) this.empty[i] = 0
    this.pending = []
    this.returns = []
    this.eddies = []
    this.plumes = []
    this.props = new Map()
    this.reset()
  }
  reset() {
    this.x = this.z = this.dx = this.dz = 0
    this.last = this.pose = null
    this.until = -Infinity
    this.active = false
    this.returns.length = this.pending.length = this.eddies.length = this.plumes.length = 0
    this.props.clear()
    this.shed = 0
    this.side = 1
    this.bytes.set(this.empty)
    this.left = this.top = this.n
    this.right = this.bottom = 0
  }
  // A disturbance stays in world coordinates until the next 60 Hz tick.
  // A negative impulse is the upward return jet of a closing cavity.
  hit(x, z, power, drop = false) {
    if (this.pending.length < 512) this.pending.push({ x, z, power, drop })
  }
  collide(x, z, t, power, nx, nz) {
    if (!this.pose || (x - this.pose.x) ** 2 + (z - this.pose.z) ** 2 > 14) return
    // Paired, opposing pulses and a curl at either end of the contact line.
    // Keep the force local to the existing 60 Hz patch.
    for (const side of [-1, 1]) {
      this.hit(x + side * nx * 0.11, z + side * nz * 0.11, -0.21 * power)
      if (this.eddies.length < 24)
        this.eddies.push({
          x: x - side * nz * 0.17,
          z: z + side * nx * 0.17,
          vx: -side * nz * 0.23,
          vz: side * nx * 0.23,
          side,
          born: t,
          strength: 0.67 * power,
        })
    }
  }
  // Trapped air returns in diminishing pockets after a sheet folds or
  // an entry cavity closes. Only the alpha source changes, so surfacing
  // bubbles cannot inject more pressure or trigger another impact.
  aerate(x, z, t, power, dx, dz) {
    if (power < 0.2 || this.plumes.length >= 24) return
    const scale = 1 / max(1, hypot(dx, dz))
    this.plumes.push({ x, z, t, power: sat(power), dx: dx * scale, dz: dz * scale, pulse: 0 })
  }
  // Resolved bubbles return at their drifted positions. Keep the queue
  // separate so a large plume cannot displace wave or foot impulses.
  surface(x, z, radius) {
    if (this.returns.length < 24) this.returns.push({ x, z, radius })
  }
  // Register an immersed moving prop each frame. Velocity is relative
  // to the water. Repeated reports of one prop before a tick coalesce.
  moving(id, x, z, vx, vz, radius, depth, time) {
    const speed = hypot(vx, vz)
    if (speed <= 0.04 || depth < 0.006) {
      this.props.delete(id)
      return
    }
    if (!this.props.has(id) && this.props.size >= 16) return
    const r = max(0.07, min(0.55, radius))
    const prev = this.props.get(id)
    const distance =
      prev && time > prev.time && time - prev.time < 0.08
        ? prev.distance + speed * (time - prev.time)
        : 0
    this.props.set(id, {
      distance,
      x,
      z,
      fx: vx / speed,
      fz: vz / speed,
      r,
      time,
      power: sat(depth / r) * sat(speed / 1.7),
      bow: sat((speed * speed) / (19.62 * min(0.048, 0.4 * r))),
    })
  }
  follow(player, time, contactPose) {
    if (!player) return
    const { x, z, depth, lift, swimming, y, waterY, stroke, strideMetres } = player
    const previous = this.last
    const gait = player.gaitDistance ?? strideMetres ?? 0
    this.last = { x, z, time, gait, swimming }
    const dt = previous ? time - previous.time : 0
    const vx = dt > 0 ? (x - previous.x) / dt : 0
    const vz = dt > 0 ? (z - previous.z) / dt : 0
    // Measure travel after collision resolution. A held key at a wall
    // supplies no movement, but passing water still loads planted legs.
    const speed = hypot(vx, vz)
    const cut = !previous || dt <= 0 || dt > 0.32 || speed > 5.8
    const legs = wadingLegs(player, time, contactPose, cut ? null : this.pose?.legs)
    // Advect the contact with the body, but shed the wake down-current.
    const ux = vx - (player.currentX ?? 0)
    const uz = vz - (player.currentZ ?? 0)
    const slip = hypot(ux, uz)
    const depthGain = swimming ? sat((y - waterY + 0.36) / 0.46) : sat((depth - lift - 0.008) / 0.16)
    this.pose = {
      legs, dt: cut ? 0 : dt,
      x,
      z,
      vx: cut ? 0 : vx,
      vz: cut ? 0 : vz,
      time,
      ux,
      uz,
      heading: player.heading,
      stride: sat(speed / 0.65),
      strength: cut || legs ? 0 : depthGain * sat((slip - 0.06) / 1.52),
      phase: swimming ? stroke : (gait * Math.PI) / 0.75,
      // A frame can span several solver ticks. Reconstruct the actual
      // stride between poses, including short steps in deeper water.
      rate: swimming ? (player.strokeRate ?? 0) :
        cut || previous.swimming ? 0 : ((gait - previous.gait) * Math.PI) / (0.75 * dt),
      swimming,
    }
    if (cut) {
      this.until = -Infinity
      this.eddies.length = this.shed = 0
    }
  }
  step(t) {
    const p = this.pose
    const k = this.ppm
    const x = round(((p ? p.x + p.vx * (t - p.time) : 0) - 4) * k)
    const z = round(((p ? p.z + p.vz * (t - p.time) : 0) - 4) * k)
    const keep = this.active && t < this.until
    this.dx = keep ? x - this.x : this.n
    this.dz = keep ? z - this.z : this.n
    this.x = x
    this.z = z
    if (p?.strength > 0) this.until = t + 4.2
    // Only the source impulses expire each tick. The simulated wake
    // continues evolving on the GPU even when the source stays empty.
    if (this.bottom) {
      const start = this.top * this.n * 4
      this.bytes.set(this.empty.subarray(start, this.bottom * this.n * 4), start)
      this.left = this.top = this.n
      this.right = this.bottom = 0
    }
    for (const b of this.returns) {
      if (!p || abs(b.x - p.x) >= 4 || abs(b.z - p.z) >= 4) continue
      const size = sat(b.radius / 0.008)
      this.stamp(b.x, b.z, 0.054 + 0.054 * size, 0, 0, 0.64 * size * size, 0, true)
      this.until = max(this.until, t + 1.9)
    }
    this.returns.length = 0
    for (let i = this.plumes.length - 1; i >= 0; i--) {
      const a = this.plumes[i]
      const age = t - a.t
      if (!p || age > 0.56 || abs(a.x - p.x) >= 4 || abs(a.z - p.z) >= 4) {
        this.plumes.splice(i, 1)
        continue
      }
      const pulse = a.pulse
      const rise = 0.065 + pulse * (0.08 + 0.018 * pulse)
      if (age < rise) continue
      const spread = 0.065 * a.power * (pulse === 1 ? -1 : pulse === 2 ? 1.4 : 0)
      const drift = 0.48 * rise
      const radius = (0.14 + 0.19 * a.power) * (1 - 0.15 * pulse)
      this.stamp(
        a.x + drift * a.dx - spread * a.dz,
        a.z + drift * a.dz + spread * a.dx,
        radius,
        0,
        0,
        a.power * (1 - 0.18 * pulse),
        0,
        true,
      )
      this.until = max(this.until, t + 1.9)
      if (++a.pulse === 4) this.plumes.splice(i, 1)
    }
    for (const [id, body] of this.props) {
      if (t - body.time > 0.05) {
        this.props.delete(id)
        continue
      }
      if (!p || abs(body.x - p.x) > 4 + body.r || abs(body.z - p.z) > 4 + body.r) continue
      this.until = t + 4.2
      // Release circulation after the water has moved roughly one
      // diameter relative to the prop. These eddies outlive contact.
      const release = body.distance > body.r * 2.3
      if (release) body.distance %= body.r * 2.3
      for (const side of [-1, 1]) {
        if (release && this.eddies.length < 24)
          this.eddies.push({
            x: body.x - body.r * (body.fx + side * body.fz),
            z: body.z - body.r * (body.fz - side * body.fx),
            vx: -0.42 * body.fx - side * 0.14 * body.fz,
            vz: -0.42 * body.fz + side * 0.14 * body.fx,
            strength: body.power * 0.81,
            born: t,
            side,
          })
        this.stamp(
          body.x - body.fz * side * body.r * 0.7,
          body.z + body.fx * side * body.r * 0.7,
          body.r * 1.65,
          body.fx,
          body.fz,
          body.power,
          side,
          false,
          body.bow,
        )
      }
    }
    if (p?.legs && p.dt) partCurrent(this, p, t)
    else if (p?.strength > 0) {
      const px = p.x + p.vx * (t - p.time),
        pz = p.z + p.vz * (t - p.time)
      const a = 1 / hypot(p.ux, p.uz)
      const fx = p.ux * a,
        fz = p.uz * a
      const clock = p.phase + (t - p.time) * p.rate
      // A cross-current turns the pressure, never the legs or shoulders.
      const hx = p.heading == null ? fx : -sin(p.heading)
      const hz = p.heading == null ? fz : -Math.cos(p.heading)
      const phase = sin(clock) * p.stride
      const stroke = clock - Math.floor(clock)
      const pull = p.swimming ? pullLoad(stroke) : 0
      const kick = p.swimming ? kickLoad(stroke) : 0
      // During the glide only the shoulders part the water. On the
      // catch both forearms load together. The delayed kick sheds
      // a second pair of vortices behind the hips.
      for (const side of [-1, 1]) {
        const fore = p.swimming ? 0.32 + 0.14 * pull : side * phase * 0.17
        const across = side * (p.swimming ? 0.19 + 0.22 * pull : 0.118)
        this.stamp(
          px + hx * fore - hz * across,
          pz + hz * fore + hx * across,
          p.swimming ? 0.31 : 0.24,
          fx,
          fz,
          p.strength * (p.swimming ? 0.56 + 0.64 * pull : 0.88 + 0.34 * phase * side),
          side,
        )
        if (kick > 0) {
          // Heel pressure travels backwards as the knees extend.
          const heel = side * (0.14 + 0.28 * kick)
          const trail = 0.25 + 0.65 * sat((stroke - 0.56) / 0.25)
          this.stamp(
            px - hx * trail - hz * heel,
            pz - hz * trail + hx * heel,
            0.32,
            fx,
            fz,
            p.strength * kick * 0.84,
            side,
          )
        }
      }
      // Shed finite vortices into the wake. Carry a little of the
      // travel velocity outwards, then let the spin diffuse and decay.
      this.shed += (p.swimming ? 0.48 + 0.8 * pull + 1.2 * kick : 1) / (60 * a)
      if (this.shed > 0.247 && this.eddies.length < 24) {
        this.shed -= 0.247
        this.side = -this.side
        const side = this.side,
          span = side * (p.swimming ? 0.32 : 0.168)
        this.eddies.push({
          x: px - fx * 0.09 - fz * span,
          z: pz - fz * 0.09 + fx * span,
          vx: 0.12 * fx - side * 0.38 * fz,
          vz: 0.12 * fz + side * 0.38 * fx,
          side,
          born: t,
          strength:
            p.strength * (p.swimming ? 0.46 + 0.4 * pull + 0.52 * kick : 0.88 + 0.28 * side * phase),
        })
      }
    }
    for (let i = this.eddies.length - 1; i >= 0; i--) {
      const eddy = this.eddies[i],
        age = t - eddy.born
      if (age > 1.24) {
        this.eddies.splice(i, 1)
        continue
      }
      const drift = 0.72 * (1 - Math.exp(-1.66 * age))
      this.stamp(
        eddy.x + eddy.vx * drift,
        eddy.z + eddy.vz * drift,
        0.205 + 0.23 * age,
        0,
        0,
        eddy.strength * (1 - age / 1.24) ** 2,
        eddy.side,
      )
    }
    for (const { x, z, power, drop } of this.pending) {
      if (abs(x * k - this.x - this.n / 2) >= 4 * k || abs(z * k - this.z - this.n / 2) >= 4 * k)
        continue
      if (!p) continue
      this.until = max(this.until, t + (drop ? 1.9 : 4.2))
      const r = drop ? max(2.5 / k, 0.126) : 0.21 + 0.061 * abs(power)
      this.stamp(x, z, r, 0, 0, power * (drop ? 0.23 : 1), 0)
    }
    this.pending.length = 0
    this.active = t < this.until
    return this.active
  }
  stamp(x, z, radius, fx, fz, power, side, airOnly = false, bow = 0, air = 0) {
    const { n, bytes: b, ppm } = this
    const cx = x * ppm - this.x - 0.5,
      cy = z * ppm - this.z - 0.5,
      r = radius * ppm
    const impact = !airOnly && !side
    const shin = side === 'shin'
    const extent = impact || shin ? r + 0.5 : r
    const half = .5 / r, gain = shin ? (54 + 46 * bow) * power * r / 6 : 0
    const left = max(1, Math.ceil(cx - extent)),
      top = max(1, Math.ceil(cy - extent)),
      right = min(n - 1, Math.floor(cx + extent) + 1),
      bottom = min(n - 1, Math.floor(cy + extent) + 1)
    if (left >= right || top >= bottom) return
    this.left = min(this.left, left)
    this.top = min(this.top, top)
    this.right = max(this.right, right)
    this.bottom = max(this.bottom, bottom)
    for (let j = top; j < bottom; j++) {
      for (let i = left; i < right; i++) {
        const u = (i - cx) / r,
          v = (j - cy) / r
        const a = 4 * (j * n + i)
        if (impact) b[a] = byte(b[a] + cavity(i - cx, j - cy, r, 88 * power))
        if (shin) {
          b[a] = byte(b[a] + bowFlux(u - half, v * v, gain * fx) - bowFlux(u + half, v * v, gain * fx)
            + bowFlux(v - half, u * u, gain * fz) - bowFlux(v + half, u * u, gain * fz))
        }
        const d = u * u + v * v
        if (d >= 1) continue
        const w = power * (1 - d) ** 2
        if (airOnly) {
          b[a + 3] = byte(b[a + 3] + 232 * w)
        } else if (shin) {
          // Opposing pressure lobes, outward flow on the upstream face
          // and convergence behind it. Resolve both sides of each shin;
          // do not spin the whole footprint like a single vortex.
          const f = u * fx + v * fz, c = v * fx - u * fz
          const split = 320 * c * f
          const drag = 26 - 104 * c * c
          b[a + 1] = byte(b[a + 1] + (drag * fx - split * fz) * w)
          b[a + 2] = byte(b[a + 2] + (drag * fz + split * fx) * w)
          b[a + 3] = byte(b[a + 3] + air * (115 * max(0, f) + 94 * c * c) * w)
        } else if (side && fx === 0 && fz === 0) {
          b[a + 1] = byte(b[a + 1] - side * 49 * v * w)
          b[a + 2] = byte(b[a + 2] + side * 49 * u * w)
          b[a + 3] = byte(b[a + 3] + max(0, side * u) * 21 * w)
        } else if (side) {
          const f = u * fx + v * fz
          // Leading compression, trailing trough and opposite signed
          // circulation on either flank. Lift bubbles on the aft shear.
          // Keep the pressure pair balanced. The leading half of an
          // immersed prop aerates as water piles up and splits around it.
          b[a] = byte(b[a] + (53 + 45 * bow) * f * w)
          b[a + 1] = byte(b[a + 1] + (14 * fx + 38 * u - side * 115 * v) * w)
          b[a + 2] = byte(b[a + 2] + (14 * fz + 38 * v + side * 115 * u) * w)
          b[a + 3] = byte(b[a + 3] + (max(0, 14 - 48 * f) + 158 * bow * max(0, f)) * w)
        } else {
          b[a + 1] = byte(b[a + 1] + 320 * u * w)
          b[a + 2] = byte(b[a + 2] + 320 * v * w)
          b[a + 3] = byte(b[a + 3] + 222 * abs(w))
        }
      }
    }
  }
}
