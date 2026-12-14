import { nearby } from './collisions.js'
import { resetSwimming, dive, propulsion, flotation, buoyancy } from './swimming.js'
import { land, cove, clamp } from './coast.js'
import { tide } from './surf.js'
const { sin, cos, hypot, exp } = Math
const radius = 0.255
// Solve a disc against oriented ellipses in the obstacle's local frame.
// The extended axes provide a conservative walking radius around the scans.
export function resolve(p, colliders, pad = radius) {
  for (let iter = 0; iter < 3; iter++) {
    let candidates = nearby(colliders, p.x, p.z, pad)
    for (let i = 0; i < candidates.length; i++) {
      const o = candidates[i]
      const dx = p.x - o.x,
        dz = p.z - o.z
      if (Math.max(Math.abs(dx), Math.abs(dz)) > Math.max(o.rx, o.rz) + pad) continue
      const c = cos(o.a),
        s = sin(o.a)
      let x = dx * c - dz * s,
        z = dx * s + dz * c
      const k = hypot(x / (o.rx + pad), z / (o.rz + pad))
      if (k >= 1) continue
      if (k < 0.0001) {
        x = o.rx + pad
        z = 0
      } else {
        x /= k
        z /= k
      }
      p.x = o.x + c * x + s * z
      p.z = o.z - s * x + c * z
      // Deep overlaps can eject the player across cell boundaries. Keep
      // original obstacle order for the remainder of that solver pass.
      if (candidates !== colliders && candidates !== nearby(colliders, p.x, p.z, pad)) {
        candidates = colliders
        i = colliders.indexOf(o)
      }
    }
  }
}
export class Walker {
  constructor(colliders, impact, footfall = () => {}, surface = tide) {
    this.surface = surface
    this.footfall = footfall
    this.third = false
    this.colliders = colliders
    this.impact = impact
    this.reset()
  }
  reset() {
    resetSwimming(this)
    const [x, z] = cove.start
    Object.assign(this, {
      x,
      z,
      y: land(x, z) + 1.62,
      yaw: -0.027,
      pitch: -0.146,
      heading: -0.027,
      airborne: false,
      lift: 0,
      vy: 0,
      landing: 0,
      landedAgo: 1,
      jumps: 0,
      waterLandings: 0,
      strideMetres: 0,
      gaitDistance: 0.35,
      plants: [null, null],
      stride: 0,
      running: 0,
      throwTime: 1,
      vx: 0,
      vz: 0,
      distance: 0,
      step: 0,
      pebble: null,
      wetSteps: 0,
      splashes: 0,
      depth: 0,
    })
  }
  plant(x, z, heading, side, time, load) {
    // Retain the substep point that made the print, sound and ripple. The
    // renderer can miss a physics step without moving a planted foot.
    this.plants[side < 0 ? 0 : 1] = { x, z, heading }
    this.footfall(x, z, heading, side, time, load)
  }
  jump(time) {
    if (this.swimming) return dive(this, time)
    if (this.airborne || this.landedAgo < 0.16) return false
    const depth = Math.max(0, this.surface(this.x, this.z, time) - land(this.x, this.z))
    this.vy = 3.32 / (1 + 0.76 * depth)
    this.airborne = true
    this.jumps++
    if (depth > 0.015) this.impact(this.x, this.z, time, 0.47)
    return true
  }
  drop() {
    if (this.pebble || this.diving || (this.swimming && this.y < this.waterY + 0.06)) return
    const speed = 3.58 * Math.max(0.16, cos(this.pitch))
    const dx = -sin(this.yaw),
      dz = -cos(this.yaw)
    this.throwTime = 0
    this.pebble = {
      x: this.x + dx * 0.32 - dz * 0.25,
      z: this.z + dz * 0.32 + dx * 0.25,
      y: this.y - (this.swimming ? -0.085 : 0.22),
      vx: dx * speed,
      vz: dz * speed,
      vy: 0.69 + sin(this.pitch) * 2.51,
    }
  }
  move(input, dt, time) {
    if (!(dt > 0)) return
    // Substeps keep the foot and the projectile out of thin colliders on slow frames.
    const n = Math.max(1, Math.ceil(dt * 90))
    for (let i = 0; i < n; i++) this.stepWorld(input, dt / n, time - dt + ((i + 1) * dt) / n)
  }
  stepWorld({ forward, side, fast }, dt, time) {
    const x0 = this.x,
      z0 = this.z,
      c = cos(this.yaw),
      s = sin(this.yaw)
    const eta = this.surface(x0, z0, time)
    this.depth = Math.max(0, eta - land(x0, z0))
    flotation(this, dt, time, eta)
    if (this.swimming) propulsion(this, forward, side, fast, dt, time)
    else {
      const factor =
          (fast ? 3.54 : 2.32) /
          (1 + Math.min(1, this.depth) * 0.96) /
          Math.max(1, hypot(forward, side)),
        blend = 1 - exp(-14 * dt)
      this.vx += ((c * side - s * forward) * factor - this.vx) * blend
      this.vz += ((-s * side - c * forward) * factor - this.vz) * blend
    }
    this.x += this.vx * dt
    this.z += this.vz * dt
    resolve(this, this.colliders)
    const travelled = hypot(this.x - x0, this.z - z0)
    const moving = travelled / dt
    this.throwTime += dt
    const direction =
      moving > (this.swimming ? 0.19 : 0.06) && (!this.swimming || this.effort > 0.1)
        ? Math.atan2(x0 - this.x, z0 - this.z)
        : this.heading
    const target = this.throwTime < 0.38 ? this.yaw : direction
    const arc = target - this.heading
    this.heading += Math.atan2(sin(arc), cos(arc)) * (1 - exp(-dt * (this.throwTime < 0.38 ? 26 : 15)))
    this.stride += (clamp(moving * 1.34) - this.stride) * (1 - exp(-dt * 14))
    this.running += (clamp((moving - 2.35) / 1.08) - this.running) * (1 - exp(-dt * 10))
    this.distance += travelled
    const floor = land(this.x, this.z)
    if (this.swimming) buoyancy(this, floor, travelled, forward, dt, time)
    else {
      const lastLift = this.lift
      this.landedAgo += dt
      // Integrate the soles in world space, so a downhill leap lasts longer.
      // Only grounded travel advances the footfall sequence.
      if (this.airborne) {
        this.lift = land(x0, z0) + this.lift + dt * (this.vy - 4.905 * dt) - floor
        this.vy -= dt * 9.81
        if (this.lift <= 0) {
          this.lift = 0
          this.airborne = false
          this.vy = 0
          this.landedAgo = 0
          this.gaitDistance = this.step * 0.75 + 0.35
          for (const side of [-1, 1]) {
            const dx = side * 0.11,
              dz = side * 0.069
            this.plant(
              this.x + dx * cos(this.heading) + dz * sin(this.heading),
              this.z - dx * sin(this.heading) + dz * cos(this.heading),
              this.heading,
              side,
              time,
              1.36,
            )
          }
          if (this.surface(this.x, this.z, time) > floor + 0.012) {
            this.impact(this.x, this.z, time, 1.46)
            this.waterLandings++
          }
        }
      } else {
        this.strideMetres += travelled
        // Start from mid-stance, so the first step only needs half a stride.
        if (this.stride < 0.025 && moving < 0.025) this.gaitDistance = this.step * 0.75 + 0.35
        else this.gaitDistance += travelled
      }
      const u = this.landedAgo / 0.23
      this.landing = u < 1 ? Math.sin(Math.PI * u) ** 2 : 0
      const next = Math.floor(this.gaitDistance / 0.75)
      if (next > this.step) {
        this.step = next
        const shift = next % 2 ? -0.09 : 0.09,
          hc = cos(this.heading),
          hs = sin(this.heading)
        const x = this.x + shift * hc - 0.385 * hs,
          z = this.z - 0.385 * hc - shift * hs
        this.plant(x, z, this.heading, Math.sign(shift), time, 1 + 0.14 * this.running)
        const depth = this.surface(x, z, time) - land(x, z)
        if (depth > 0.009) {
          this.impact(x, z, time, 0.58, {
            kind: 'foot',
            vx: this.vx,
            vz: this.vz,
            depth,
          })
          this.wetSteps++
        }
      }
      const bob = this.airborne ? 0 : 0.023 * sin(this.strideMetres * 8.37758) * Math.min(1, moving)
      this.y += this.lift - lastLift
      this.y += (floor + this.lift + 1.62 + bob - this.landing * 0.1 - this.y) * (1 - exp(-14 * dt))
    }
    const b = this.pebble
    if (!b) return
    b.x += b.vx * dt
    b.z += b.vz * dt
    b.vy -= 9.81 * dt
    b.y += b.vy * dt
    const bed = land(b.x, b.z),
      water = this.surface(b.x, b.z, time)
    if (b.y <= Math.max(water, bed)) {
      if (water > bed) {
        this.impact(b.x, b.z, time, 1.23, {
          kind: 'stone',
          vx: b.vx,
          vy: b.vy,
          vz: b.vz,
          depth: water - bed,
        })
        this.splashes++
      }
      this.pebble = null
      return
    }
    if (
      nearby(this.colliders, b.x, b.z).some(
        (o) => o.top > b.y && hypot(o.x - b.x, o.z - b.z) < Math.min(o.rx, o.rz),
      )
    )
      this.pebble = null
  }
}
