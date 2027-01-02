import { stepLength, projectedStep, footLead, footWidth, terrainGait, caution } from './gait.js'
import {
  standingHeight,
  WAIST_HEIGHT,
  trackRock,
  lowApproach,
  stepHeight,
  contactOffset,
  onFootprint,
} from './rock-floor.js'
import { startClimb, advanceClimb, catchRock, autoClimb } from './climb.js'
import { catchTrunk, advanceTrunk, treeJump, pushTrunk } from './trunk-climb.js'
import { tryVault, advanceVault } from './vault.js'
import { landingZ } from './jump-pose.js'
import { nearby } from './collisions.js'
import { aimCascadeStone, stepCascadeStone } from './cascade-stone.js'
import { sinkStone, stoneContact, tumble } from './thrown-rock.js'
import { resetSwimming, dive, propulsion, flotation, buoyancy } from './swimming.js'
import { land, cove, clamp } from './coast.js'
import { tide } from './surf.js'
import { readCurrent, pushWater } from './body-current.js'
const { sin, cos, hypot, exp } = Math
const radius = 0.255
export const RUN_SPEED = 3.86
// Solve a disc against oriented ellipses in the obstacle's local frame.
// The extended axes provide a conservative walking radius around the scans.
export function resolve(p, colliders, pad = radius, floor) {
  let approach = false
  // On a step the eye eases towards the new support over several frames.
  // Headroom must already clear the standing body, even on a level tread.
  const crown =
    floor !== undefined && !p.swimming && !p.airborne ? Math.max(p.y + 0.14, floor + 1.76) : p.y + 0.14
  for (let iter = 0; iter < 3; iter++) {
    let candidates = nearby(colliders, p.x, p.z, pad)
    for (let i = 0; i < candidates.length; i++) {
      const o = candidates[i]
      // Leave the broad walking footprint along the measured push-off
      // arc. Restore it before the player can steer back into the trunk.
      if (p.kickStem && o.stem === p.kickStem && p.launchSpeed - p.vy < 3.4) continue
      // Only the released stem's broad envelope is replaced for the
      // short, measured high-side fall. Other colliders remain solid.
      if (p.airborne && p.hangSlide && p.hangSlide.stem === o.stem) continue
      // Large ellipses overlap even where the scanned ledges are clear.
      // Resolve actual neighbouring surfaces in trackRock while elevated.
      if (o.shape && (p.support || p.departed || (p.airborne && p.launchSpeed > 0))) continue
      // The eye rises with the jump. Ground-level obstacles have no
      // lower limit, but upper trunk sections can pass overhead.
      if (o.bottom > crown) continue
      const dx = p.x - o.x,
        dz = p.z - o.z
      if (Math.max(Math.abs(dx), Math.abs(dz)) > Math.max(o.rx, o.rz) + pad) continue
      const c = cos(o.a),
        s = sin(o.a)
      let x = dx * c - dz * s,
        z = dx * s + dz * c
      // Short palm rosettes need only ankle clearance.
      const clearance = Math.min(pad, o.clearance ?? pad)
      const k = hypot(x / (o.rx + clearance), z / (o.rz + clearance))
      if (k >= 1) continue
      // The whole cascade shares one bounding box. Its open recesses
      // and the shelves inside it need the triangle tests in trackRock.
      if (o.shape && floor !== undefined && (o.cascade || lowApproach(p, o, floor))) {
        approach = true
        continue
      }
      if (floor !== undefined && (o.shape || o.top <= floor + WAIST_HEIGHT)) p.blockedRock = o
      if (k < 0.0001) {
        x = o.rx + clearance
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
  return approach
}

// Commit to the last part of the swing in physics. A modest change of
// speed near a lip must not move the predicted foot to another tread just
// before landing. A turn or a large change in reach reopens the choice.
function nextPlant(p, remaining, floor) {
  const side = p.step % 2 ? 1 : -1
  const shift = side * footWidth(p)
  const lead = footLead(p) + Math.max(0, remaining) * projectedStep(p)
  const c = cos(p.heading),
    s = sin(p.heading)
  const x = p.x + shift * c - lead * s,
    z = p.z - lead * c - shift * s
  const aim = p.footAim
  if (
    aim &&
    aim.side === side &&
    Math.abs(aim.heading - p.heading) < 0.17 &&
    hypot(x - aim.rawX, z - aim.rawZ) < 0.14
  )
    return aim
  if (remaining > 0 && !nearby(p.colliders, x, z).some((o) => o.shape && onFootprint(o, x, z, 0.3)))
    return null
  const offset = contactOffset(p, x, z, s, c, floor)
  return { x: x - s * offset, z: z - c * offset, rawX: x, rawZ: z, heading: p.heading, side }
}

export class Walker {
  constructor(colliders, impact, footfall = () => {}, surface = tide, basinAt, throwSeed = 0) {
    this.throwSeed = throwSeed
    this.basinAt = basinAt
    this.surface = surface
    this.footfall = footfall
    this.third = false
    this.colliders = colliders
    this.impact = impact
    this.reset()
  }
  reset() {
    this.pebble = this.lodgedStone = this.sunkStone = null
    this.relocate([...cove.start, -0.027, -0.146])
  }
  // Start with both feet on the new ground. Thrown stones stay in the
  // world, even if the player leaves mid-throw or returns to the falls.
  relocate([x, z, yaw, pitch]) {
    resetSwimming(this)
    Object.assign(this, {
      x,
      z,
      y: land(x, z) + 1.62,
      yaw,
      pitch,
      heading: yaw,
      pivot: 0,
      turnRate: 0,
      cutIntent: 0,
      turnRemaining: 0,
      steering: false,
      airborne: false,
      launchIn: 0,
      pushTime: 0,
      launchSpeed: 0,
      landingSpeed: 0,
      climb: null,
      treeClearance: 0,
      hangSlide: null,
      kickStem: null,
      autoGrip: null,
      crossProbe: null,
      blockedRock: null,
      support: null,
      departed: null,
      jumpSource: null,
      missedGrips: new Set(),
      supportY: 0,
      grade: 0,
      stepUp: 0,
      stepDown: 0,
      eyeOffset: 0,
      approach: 0,
      lead: -1,
      lift: 0,
      vy: 0,
      landing: 0,
      landedAgo: 1,
      jumps: 0,
      waterLandings: 0,
      strideMetres: 0,
      gaitDistance: 0.35,
      plants: [null, null],
      footAim: null,
      stride: 0,
      running: 0,
      throwTime: 1,
      vx: 0,
      vz: 0,
      distance: 0,
      step: 0,
      wetSteps: 0,
      splashes: 0,
      depth: 0,
    })
  }
  plant(x, z, heading, side, time, load) {
    // Retain the substep point that made the print, sound and ripple. The
    // renderer can miss a physics step without moving a planted foot.
    this.plants[side < 0 ? 0 : 1] = { x, z, heading }
    const contact = stepHeight(this, x, z)
    this.footfall(x, z, heading, side, time, load, contact > land(x, z))
    return contact
  }
  strike(x, z, heading, side, time, load) {
    const contact = this.plant(x, z, heading, side, time, load)
    const depth = this.surface(x, z, time) - contact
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
  jump(time) {
    if (this.climb?.stem) return treeJump(this)
    if (this.swimming) return dive(this, time)
    if (this.climb || this.launchIn > 0 || this.airborne || this.landedAgo < 0.16) return false
    this.autoGrip = this.footAim = null
    if (this.throwTime > 0.38 && (catchTrunk(this) || startClimb(this))) return true
    // Take a short countermovement before leaving the ground. A runner
    // pushes off the current support leg and drives the free knee ahead.
    this.approach = clamp(hypot(this.vx, this.vz) / 2.8)
    this.lead = this.approach > 0.23 && this.gaitDistance % 1.5 >= 0.75 ? 1 : -1
    this.pushTime =
      (0.146 - 0.092 * Math.min(1, this.approach * 1.22)) * (1 - 0.31 * Math.min(this.depth, 1))
    this.launchIn = this.pushTime
    this.jumpSource = this.support
    this.missedGrips.clear()
    this.jumps++
    return true
  }
  drop() {
    if (this.climb?.stem) return pushTrunk(this)
    if (this.climb || this.pebble || this.diving || (this.swimming && this.y < this.waterY + 0.06))
      return
    const speed = 3.58 * Math.max(0.16, cos(this.pitch))
    const dx = -sin(this.yaw),
      dz = -cos(this.yaw)
    this.throwTime = 0
    this.lodgedStone = null
    this.sunkStone = null
    this.pebble = {
      x: this.x + dx * 0.32 - dz * 0.25,
      z: this.z + dz * 0.32 + dx * 0.25,
      y: this.y - (this.swimming ? -0.085 : 0.22),
      vx: dx * speed,
      vz: dz * speed,
      vy: 0.69 + sin(this.pitch) * 2.51,
    }
    aimCascadeStone(this, this.pebble, dx, dz)
    // Advance only for accepted throws. Resetting the player keeps this sequence.
    this.throwSeed = (this.throwSeed + 0x9e3779b9) >>> 0
    tumble(this.pebble, this.throwSeed)
  }
  move(input, dt, time) {
    if (!(dt > 0)) return
    // Substeps keep the foot and the projectile out of thin colliders on slow frames.
    const n = Math.max(1, Math.ceil(dt * 90))
    for (let i = 0; i < n; i++) this.stepWorld(input, dt / n, time - dt + ((i + 1) * dt) / n)
  }
  stepWorld({ forward, side, fast }, dt, time) {
    let x0 = this.x,
      z0 = this.z,
      eta = this.surface(x0, z0, time)
    const c = cos(this.yaw),
      s = sin(this.yaw)
    this.steering = hypot(forward, side) > 0.05
    if (this.climb) {
      const route = this.climb
      // The last supported step may end between physics ticks. Only a
      // confirmed forward runout can use the rest as ordinary movement;
      // do not skip the final plant on a stopped or reversing climb.
      const runout =
        route.kind === 'mantle' &&
        route.runout &&
        !route.reverse &&
        forward > 0.05 &&
        Math.abs(side) <= 0.15 &&
        cos(this.yaw - route.aim) > 0.97
      const climbing = runout ? Math.min(dt, Math.max(0, route.duration - route.time)) : dt
      const remaining = dt - climbing
      this.currentX = this.currentZ = 0
      terrainGait(this, 0, 0, 0, 0, climbing)
      this.throwTime += climbing
      if (route.stem) advanceTrunk(this, climbing, forward, side, eta)
      else if (route.kind === 'vault') advanceVault(this, climbing, eta, time)
      else advanceClimb(this, climbing, forward, eta)
      this.projectile(climbing, time - remaining)
      if (remaining <= 1e-8 || this.climb) return
      // Resolve the spare fraction against the actual terrain below,
      // exactly as a normal stride. Rebase the movement, floor, water
      // and event clocks to the supported landing, without recursion.
      dt = remaining
      x0 = this.x
      z0 = this.z
      eta = this.surface(x0, z0, time)
    }
    const start = standingHeight(this)
    this.depth = Math.max(0, eta - start)
    flotation(this, dt, time, eta)
    // Restore the ordinary collision path for steering, flotation or
    // a new ground contact. The slide is not a movement input.
    if (this.hangSlide && (!this.airborne || this.steering || this.lift < 0.22)) {
      this.hangSlide = null
      this.treeClearance = this.steering ? 0.36 : 0.2
    }
    const basin = readCurrent(this, dt, time)
    if (this.swimming) {
      this.kickStem = null
      this.footAim = null
      this.launchIn = 0
      this.jumpSource = null
      propulsion(this, forward, side, fast, dt, time)
    } else {
      // Brake into a cut. Keep steering responsive, but do not accelerate
      // to a full sprint backwards while the hips still face the old way.
      const turnLoad = this.airborne ? 0 : this.pivot
      // Build the last bit of speed as the stance changes to a run.
      const run = RUN_SPEED - 0.32 * (1 - this.running)
      const speed = (fast ? run : 2.32) * (1 - 0.49 * turnLoad)
      const factor =
          (speed * (1 - (this.airborne ? 0 : 0.28 * caution(this)))) /
          (1 + clamp(this.depth - this.lift) * 0.96) /
          Math.max(1, hypot(forward, side)),
        // Coasting off any support retains horizontal momentum through the
        // gap. Keep some steering, without a mid-air stop on key release.
        drag = this.kickStem ? (this.steering ? 0.82 : 0.18) : this.airborne ? (forward || side ? 3.8 : 0.38) : 14,
        blend = 1 - exp(-drag * dt)
      let dx = c * side - s * forward, dz = -s * side - c * forward
      if (this.kickStem) {
        // The climbing thumb can still be held up at release. Keep the
        // launch impulse and allow air steering across or away from it.
        const outX = sin(this.heading), outZ = cos(this.heading)
        const inward = Math.min(0, dx * outX + dz * outZ)
        dx -= inward * outX
        dz -= inward * outZ
      }
      this.vx += (dx * factor - this.vx) * blend
      this.vz += (dz * factor - this.vz) * blend
      if (!this.airborne && !this.launchIn && tryVault(this, forward, side, fast)) {
        advanceVault(this, dt, eta, time)
        this.throwTime += dt
        this.projectile(dt, time)
        return
      }
    }
    this.x += this.vx * dt
    this.z += this.vz * dt
    const slide = this.hangSlide
    const drift = slide ? Math.min(1.2 * dt, slide.remaining) : 0
    if (drift > 0) {
      this.x += slide.x * drift
      this.z += slide.z * drift
      slide.remaining -= drift
    }
    const targetX = this.x, targetZ = this.z
    this.blockedRock = null
    const approach = resolve(this, this.colliders, radius, start)
    // Never use the special correction to slip past another obstacle.
    // If that obstacle changed the planned slide, stay at the previous
    // reachable point, just as in the ordinary wedge solver.
    if (slide && hypot(this.x - targetX, this.z - targetZ) > 0.001) {
      this.x = x0
      this.z = z0
    }
    // Two solid footprints can form a wedge. If solving one obstacle
    // pushes us through its neighbour, stay at the last reachable point.
    const correction = hypot(this.x - x0, this.z - z0)
    if (correction > Math.max(0.016, 1.65 * dt * hypot(this.vx, this.vz))) {
      // A loaded grip can start inside the trunk's padded walking volume.
      // Ease out of that initial overlap, not through a neighbouring solid.
      const fraction = slide ? Math.min(1, drift / correction) : this.treeClearance > 0 ? 1.2 * dt / correction : 0
      this.x = x0 + (this.x - x0) * fraction
      this.z = z0 + (this.z - z0) * fraction
      this.treeClearance = Math.max(0, this.treeClearance - dt)
    } else this.treeClearance = 0
    const leaping = this.airborne && this.launchSpeed > 0
    if (leaping && !this.kickStem && this.throwTime > 0.38 && forward >= 0 && catchRock(this, start + this.lift)) {
      this.throwTime += dt
      this.projectile(dt, time)
      return
    }
    if (approach || this.support || this.departed || leaping) trackRock(this, x0, z0, start, dt)
    if (autoClimb(this, forward, side, x0, z0, dt)) {
      this.throwTime += dt
      this.projectile(dt, time)
      return
    }
    const travelled = hypot(this.x - x0, this.z - z0)
    const moving = travelled / dt
    if (basin && moving <= 5.8) pushWater(this, basin, (this.x - x0) / dt, (this.z - z0) / dt, dt)
    this.throwTime += dt
    // A current can carry a swimmer sideways or backwards. Steer the
    // torso with the stroke, not the resulting drift over the seabed.
    let direction = this.heading
    if (this.swimming) {
      if (this.steering) direction = this.yaw + Math.atan2(-side, forward)
    } else if (moving > 0.06 && !this.kickStem) direction = Math.atan2(x0 - this.x, z0 - this.z)
    const target = this.throwTime < 0.38 ? this.yaw : direction
    const arc = target - this.heading
    let delta = Math.atan2(sin(arc), cos(arc))
    // At speed, the supporting foot changes before the next plant is
    // recorded. Choose the side of the incoming shoe in late recovery.
    const phase = this.gaitDistance % 1.5
    const incoming = this.running > 0.55 && phase % 0.75 > 0.47
    const cutSide = Math.sign(this.cutIntent) || ((phase < 0.75) !== incoming ? 1 : -1)
    // At a dead reversal either arc is valid. Open toward the trailing
    // leg so the planted foot stays outside instead of crossing the shin.
    if (!this.swimming && this.throwTime >= 0.38 && Math.abs(delta) > Math.PI - 0.04)
      delta = cutSide * Math.abs(delta)
    // During braking the feet are still moving the old way. Let the
    // gaze pick up the requested exit before the velocity crosses zero.
    // Resolve an ambiguous backstep on the same support as the hip turn.
    const grounded = !this.swimming && !this.airborne && !this.launchIn && this.throwTime >= 0.38
    this.cutIntent = 0
    if (grounded && this.steering && this.stride > 0.4 && !this.blockedRock && !this.autoGrip) {
      const yaw = this.yaw - this.heading
      const x = sin(yaw), z = cos(yaw)
      const angle = Math.atan2(forward * x - side * z, forward * z + side * x)
      if (Math.abs(angle) > 1.2)
        this.cutIntent = Math.abs(angle) > Math.PI - 0.04
          ? cutSide * Math.abs(angle) : angle
    }
    // Begin the pivot as momentum drains instead of waiting for the
    // velocity vector to flip. Feet still track actual displacement.
    if (this.running > 0.45 && Math.abs(this.cutIntent) > 2.75 && Math.abs(delta) < 0.45 && moving > 0.06)
      delta = this.cutIntent
    const rotation = delta * (1 - exp(-dt * (this.throwTime < 0.38 ? 26 : 15)))
    // Keep control response immediate while the pelvis turns through the
    // reversal. Otherwise the first frame alone can rotate a knee 80°.
    const limit = (this.swimming ? 5.4 : 10) * dt
    let yawStep = clamp(rotation, -limit, limit)
    // Accelerate the facing, not the stick or the translation. Never
    // coast beyond the target if the player interrupts a cut.
    if (grounded) {
      const rate = Math.max(0, Math.sign(yawStep) * this.turnRate) + 165 * dt
      yawStep = clamp(yawStep, -rate * dt, rate * dt)
    }
    this.turnRate = grounded ? yawStep / dt : 0
    this.heading += yawStep
    this.turnRemaining = delta - yawStep
    const pivot = this.swimming ? 0 : clamp((Math.abs(yawStep) / dt - 2) / 7)
    this.pivot += (pivot - this.pivot) * (1 - exp(-dt * (pivot > this.pivot ? 24 : 9)))
    this.stride += (clamp(moving * 1.34) - this.stride) * (1 - exp(-dt * 14))
    this.running += (clamp((moving - 2.35) / 1.08) - this.running) * (1 - exp(-dt * 10))
    this.distance += travelled
    const floor = standingHeight(this)
    terrainGait(this, floor, floor - start, this.x - x0, this.z - z0, dt)
    if (this.swimming) buoyancy(this, floor, travelled, forward, dt, time)
    else {
      const lastLift = this.lift
      this.landedAgo += dt
      // Integrate only the free part of the substep containing toe-off.
      // Keep the takeoff impulse and the water contact at that same point.
      const airDt = dt - this.launchIn
      if (this.launchIn > 0) {
        this.launchIn = Math.max(0, this.launchIn - dt)
        if (this.launchIn === 0) {
          this.launchSpeed = this.vy = 3.32 / (1 + 0.76 * this.depth)
          this.airborne = true
          if (this.depth > 0.015) this.impact(x0, z0, time - airDt, 0.47)
        }
      }
      // Integrate the soles in world space, so a downhill leap lasts longer.
      // Only grounded travel advances the footfall sequence.
      if (this.airborne) {
        this.lift += (start - floor) * (airDt / dt) + airDt * (this.vy - 4.905 * airDt)
        this.vy -= airDt * 9.81
        if (this.lift <= 0 && airDt > 0) {
          this.lift = 0
          this.airborne = false
          this.hangRelease = false
          if (this.hangSlide) this.treeClearance = 0.2
          this.hangSlide = null
          this.kickStem = null
          this.jumpSource = null
          this.landingSpeed = -this.vy
          this.vy = 0
          this.landedAgo = 0
          // Give the first running swing room to unfold. Restarting
          // halfway through it snapped the knee up just after impact.
          if (this.launchSpeed > 0 && this.approach > 0.23 && (this.step % 2 ? -1 : 1) !== this.lead)
            this.step++
          this.gaitDistance = this.step * 0.75 + 0.35 - 0.26 * clamp(moving / 2.55)
          for (const side of [-1, 1]) {
            const dx = side * 0.123,
              dz = landingZ(this, side)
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
      } else if (this.launchIn === 0) {
        this.strideMetres += travelled
        // Start from mid-stance, so the first step only needs half a stride.
        if (!this.steering && this.stride < 0.12 && moving < 0.08)
          this.gaitDistance = this.step * 0.75 + 0.35
        else this.gaitDistance += (0.75 * travelled) / stepLength(this)
      }
      // Fast absorption followed by slower extension out of the landing.
      const u = this.landedAgo / 0.072
      const rise = clamp((0.16 - this.landedAgo) / 0.088)
      this.landing = u < 1 ? u * (1.5 - 0.5 * u * u) : rise * rise * (3 - 2 * rise)
      const remaining = this.step + 1 - this.gaitDistance / 0.75
      this.footAim =
        remaining <= 0 || (remaining < 0.3 && moving > 0.1 && !this.airborne && !this.launchIn)
          ? nextPlant(this, remaining, floor)
          : null
      if (remaining <= 0) {
        const { x, z, heading, side } = this.footAim
        this.footAim = null
        this.step++
        this.strike(x, z, heading, side, time, 1 + 0.14 * this.running)
      }
      const bob = this.airborne
        ? 0
        : 0.023 * -cos(this.gaitDistance * 8.37758 - 1.82 * this.running) * this.stride
      // Crossing a cliff edge changes the floor reference in a single step.
      // Keep the eye on the same world-space arc as the body.
      if (lastLift || this.airborne) this.y += floor - start + this.lift - lastLift
      const dip = this.launchIn > 0 ? 0.064 * sin((Math.PI * this.launchIn) / this.pushTime) : 0
      this.y +=
        (floor + this.eyeOffset + this.lift + 1.62 + bob - dip - this.landing * 0.1 - this.y) *
        (1 - exp(-14 * dt))
    }
    this.projectile(dt, time)
  }
  projectile(dt, time) {
    if (this.sunkStone && !this.sunkStone.resting) {
      sinkStone(this.sunkStone, dt, time, this)
      return
    }
    const b = this.pebble
    if (!b) return
    let bounce
    if (b.radius) {
      const { x, z, vx, vz } = b
      this.lodgedStone = stepCascadeStone(b, dt, this.colliders)
      if (this.lodgedStone) {
        this.pebble = null
        return
      }
      if (vx !== b.vx) {
        // A low shot can reach water and strike the chute within one step.
        // Finish the reflected leg from the face and retain the incoming leg.
        const lag = dt - b.bounceTime
        bounce = { vx, vz, lag }
        b.x = x + vx * b.bounceTime + b.vx * lag
        b.z = z + vz * b.bounceTime + b.vz * lag
      }
    } else {
      b.x += b.vx * dt
      b.z += b.vz * dt
      b.y += (b.vy - 4.905 * dt) * dt
      b.vy -= 9.81 * dt
    }
    b.angleX += b.spin * dt
    const hit = stoneContact(b, dt, time, this.surface, this.basinAt, bounce)
    if (hit) {
      this.pebble = null
      if (!hit.dry) {
        this.sunkStone = b
        this.impact(hit.x, hit.z, hit.t, 1.23, hit.body)
        this.splashes++
        sinkStone(b, time - hit.t, time, this)
      }
      return
    }
    if (
      nearby(this.colliders, b.x, b.z).some(
        (o) => b.radius && o.creek && o.shape
          ? o.shape.height(b.x, b.z) > b.y - b.radius
          : o.top > b.y && !(o.bottom > b.y) && hypot(o.x - b.x, o.z - b.z) < Math.min(o.rx, o.rz),
      )
    )
      this.pebble = null
  }
}
