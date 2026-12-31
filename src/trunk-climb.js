import { Quaternion, Vector3 } from 'three'
import { clamp, smooth, land } from './coast.js'
import { nearby } from './collisions.js'
import { standingHeight, onFootprint, trackRock, supportHeight } from './rock-floor.js'
import { walkingSurface } from './trail-stones.js'
import { trunkAt } from './trunk-path.js'

const { sin, cos, hypot, atan2 } = Math
const up = new Vector3(0, 1, 0)
const hop = 0.68
const sideStep = Math.PI / 8
const loadTime = 0.13, driveTime = 0.19, toeOff = loadTime + driveTime
const kickSpeed = 3.2, kickRise = 2.4
const dip = 0.093, draw = 0.027
const mix = (a, b, t) => a + (b - a) * t
const pulse = (t) => 16 * t * t * (1 - t) * (1 - t)

function plant(sole, i, heading, origin) {
  const side = i % 2 ? 1 : -1
  return sole.set(side * 0.123, -0.849, 0.036 * side - 0.045)
    .applyAxisAngle(up, heading).add(origin)
}

// Measure each stride along the wood. Even when the stem bends over the
// beach, the hands and ankles can sample *different* sections of the bend.
function path(stem, aim) {
  const { rings } = stem
  const lengths = [0]
  for (let i = 1; i < rings.length; i++) {
    const a = rings[i - 1], b = rings[i]
    lengths.push(lengths.at(-1) + hypot(b.x - a.x, b.y - a.y, b.z - a.z))
  }
  const length = lengths.at(-1)
  const a = {}, b = {}, centre = {}, tangent = new Vector3()
  const yaw = new Quaternion()
  const frame = new Quaternion()
  function sample(d, out) {
    let i = 1
    while (i < lengths.length - 1 && lengths[i] < d) i++
    const t = clamp((d - lengths[i - 1]) / (lengths[i] - lengths[i - 1]))
    out.y = mix(rings[i - 1].y, rings[i].y, t)
    trunkAt(stem, out.y, out)
  }
  function section(d, orbit = 0) {
    sample(d - 0.35, a)
    sample(d + 0.35, b)
    tangent.set(b.x - a.x, b.y - a.y, b.z - a.z).normalize()
    frame.setFromUnitVectors(up, tangent).multiply(yaw.setFromAxisAngle(up, aim + orbit))
    sample(d, centre)
    return centre.r
  }
  // Bark rings are horizontal. Project a radial offset in the normal
  // plane back onto the ellipse cut by that plane through the trunk.
  function place(out, angle, gap) {
    out.set(sin(angle), 0, cos(angle)).applyQuaternion(frame)
    const dy = out.y / tangent.y
    const scale = hypot(out.x - dy * tangent.x, out.z - dy * tangent.z)
    out.multiplyScalar(centre.r / scale + gap)
    out.y += centre.y
    out.x += centre.x
    out.z += centre.z
  }
  return { length, frame, section, place, centre, tangent }
}

function clear(p, stem, pos, floor, pad = 0.18) {
  if (land(pos.x, pos.z) > floor + 0.28) return false
  for (const o of nearby(p.colliders, pos.x, pos.z)) {
    if (o.stem === stem || o.top <= floor || o.bottom > floor + 1.68) continue
    if (!onFootprint(o, pos.x, pos.z, pad)) continue
    if (!o.shape || o.shape.height(pos.x, pos.z) > floor + 0.14) return false
  }
  return true
}

function route(p, stem, base, aim) {
  const wood = path(stem, aim)
  const pelvis = new Vector3()
  // Set the first loaded crouch above the takeoff, even when hopping
  // onto the underside of a palm that leans toward the player.
  let start = base + 1.22 - stem.bottom
  for (let i = 0; i < 4; i++) {
    wood.section(start)
    wood.place(pelvis, 0, 0.268)
    start += base + 1.22 - pelvis.y
  }
  const launch = new Vector3(p.x, base + 0.92, p.z)
  wood.section(start)
  wood.place(pelvis, 0, 0.268)
  if (launch.distanceTo(pelvis) > 0.89) return
  const test = new Vector3()
  for (let i = 1; i < 5; i++) {
    test.lerpVectors(launch, pelvis, i / 5)
    if (!clear(p, stem, test, base)) return
  }
  // A branch on the approach side can be skirted on the way up.
  // Only the crown or fork limits the whole circumference.
  if (!clear(p, stem, pelvis, pelvis.y - 0.67)) return
  const end = wood.length - 1.03
  if (end - start < 0.28) return
  const steps = Math.ceil((end - start) / 0.36)
  const period = 1.46 + 0.18 * smooth(0.15, 0.3, wood.section(start))
  return {
    kind: 'trunk', stem, wood, base, start, steps, stride: (end - start) / steps,
    period, duration: hop + steps * period, time: 0, age: 0, orbit: 0, lifting: 0, circling: 0,
    walkBlend: 0.105, atTop: false, startY: p.y, heading: p.heading, aim,
    launch, home: launch.clone(), support: p.support, pelvis,
    body: [0, 0.92], tilt: new Quaternion(), inverse: new Quaternion(),
    eye: new Vector3(), yaw: new Quaternion(),
    limbs: Array.from({ length: 4 }, (_, i) => ({
      target: new Vector3(),
      sole: i < 2 ? null : plant(new Vector3(), i, p.heading, launch),
    })),
  }
}

export function catchTrunk(p) {
  const base = standingHeight(p)
  let best = Infinity, chosen
  // Only the planted base is an invitation. Stems higher up, rosettes,
  // and branches projecting over a path must leave ordinary jumps alone.
  for (const o of p.colliders) {
    const stem = o.stem
    if (!stem || o.bottom !== undefined || stem.top - base < 2.7) continue
    // Boulders bury some roots. Above one, measure the exposed shaft
    // from the actual tread, which can be metres along the bend.
    if (!p.support && !onFootprint(o, p.x, p.z, 0.62)) continue
    if (base < stem.bottom - 0.48) continue
    const bark = trunkAt(stem, base + 1.16)
    const dx = p.x - bark.x, dz = p.z - bark.z
    const aim = atan2(dx, dz)
    const facing = cos(aim - p.yaw)
    const gap = hypot(dx, dz) - bark.r
    const score = gap + 0.4 * (1 - facing)
    if (gap > 0.72 || facing < 0.48 || score >= best) continue
    const r = route(p, stem, base, aim)
    if (r) {
      best = score
      chosen = r
    }
  }
  if (!chosen) return false
  p.climb = chosen
  p.plants = [null, null]
  p.landing = p.lift = p.vy = p.pushTime = p.launchSpeed = 0
  sample(p, chosen)
  return true
}

// Plant both feet before the push, including when pushing out of a
// shimmy. Aim away from this section of bark, independent of the camera.
export function pushTrunk(p) {
  const r = p.climb
  if (r.time < hop || r.push || r.hang) return false
  const bark = trunkAt(r.stem, r.pelvis.y)
  const normal = new Vector3(p.x - bark.x, 0, p.z - bark.z).normalize()
  // Check the drive and the first part of flight. After that the regular
  // airborne contact solver handles the descent onto terrain or water.
  const probe = new Vector3()
  for (let i = 1; i <= 8; i++) {
    const d = i * 0.12
    probe.copy(r.pelvis).addScaledVector(normal, d)
    const feet = probe.y - 0.92 + Math.min(0.39, d * kickRise / kickSpeed)
    if (!clear(p, r.stem, probe, feet, 0.255) || walkingSurface(probe.x, probe.z) > feet) {
      r.pushBlocked = true
      return false
    }
  }
  // Predict each hip at toe-off. Replant under the bent knee while the
  // arms carry the load, leaving a little flex in the 87 cm leg at release.
  const hip = new Vector3()
  const gather = r.limbs.slice(2).map((foot, i) => {
    const s = i ? 1 : -1
    hip.set(s * 0.111, kickRise * driveTime * 0.5 - dip, 0).applyAxisAngle(up, p.heading)
    hip.add(r.pelvis).addScaledVector(normal, kickSpeed * driveTime * 0.5 - draw)
    let shift = 0
    for (let j = 0; j < 3; j++) {
      r.wood.section(foot.level + shift, r.orbit + foot.turn)
      r.wood.place(probe, s * foot.angle, 0.082)
      shift = clamp(shift + 1.4 * (hip.distanceTo(probe) - 0.815), -0.12, 0.34)
    }
    return shift
  })
  r.pushBlocked = r.noFooting = false
  r.push = { age: 0, normal, gather }
  p.jumps++
  return true
}

function release(p, r, remaining) {
  p.kickStem = r.stem
  p.climb = p.support = p.departed = null
  p.airborne = true
  p.jumpSource = r.support
  p.missedGrips.clear()
  p.vx = r.push.normal.x * kickSpeed
  p.vz = r.push.normal.z * kickSpeed
  // The first free part of a substep can be a fraction of a frame.
  const rise = remaining * (kickRise - 4.905 * remaining)
  p.x += p.vx * remaining
  p.z += p.vz * remaining
  p.y += rise
  p.lift = r.pelvis.y + rise - 0.92 - standingHeight(p)
  p.launchSpeed = kickRise
  p.vy = kickRise - remaining * 9.81
  p.pushTime = toeOff
  p.approach = 0
  p.lead = p.step % 2 ? -1 : 1
  p.gaitDistance = p.step * 0.75 + 0.35
}

// Crouch, spring up, close the arms first, then absorb the load with
// both feet pinching the bark. Each subsequent stroke starts compressed.
function sample(p, r) {
  const { wood, pelvis, launch, time, stride, orbit, push } = r
  const cycle = clamp((time - hop) / r.period, 0, r.steps)
  const step = Math.min(r.steps - 1, Math.floor(cycle))
  const t = cycle - step
  const lead = step % 2 ? -1 : 1
  const seat = r.start + step * stride
  const load = smooth(0, 0.145, time)
  const spring = smooth(0.145, 0.465, time)
  const close = smooth(0.085, 0.425, time)
  const drive = smooth(0.085, 0.61, t)
  const tuck = pulse(clamp((t - 0.53) / 0.47))
  const shift = lead * pulse(t)
  const around = orbit / sideStep
  const index = Math.floor(around), phase = around - index
  const balance = sin(2 * Math.PI * phase) * close
  // Keep some travel through the foot recovery so reversing the stick
  // anywhere in the stroke moves the body immediately.
  const rise = stride * mix(t, drive, 0.58)
  wood.section(seat + rise, orbit)
  wood.place(pelvis, 0.064 * shift - 0.018 * balance, 0.268 - 0.034 * pulse(drive) + 0.042 * tuck)
  pelvis.x = mix(launch.x, pelvis.x, close)
  pelvis.z = mix(launch.z, pelvis.z, close)
  pelvis.y = mix(launch.y - 0.117 * load, pelvis.y, spring) +
    0.063 * pulse(clamp((time - 0.24) / 0.41))
  const age = push?.age ?? 0
  const crouch = smooth(0, loadTime, age)
  const extend = clamp((age - loadTime) / driveTime)
  const upright = smooth(0.111, toeOff, age)
  if (push) {
    // Integral of smoothstep velocity. At toe-off both derivatives
    // match the velocity handed to the ballistic solver.
    const impulse = driveTime * extend ** 3 * (1 - 0.5 * extend)
    pelvis.addScaledVector(push.normal, kickSpeed * impulse - draw * crouch)
    pelvis.y += kickRise * impulse - dip * crouch
  }
  const turn = atan2(sin(r.aim - r.heading), cos(r.aim - r.heading))
  p.heading = r.heading + turn * smooth(0, 0.29, time) + orbit
  r.inverse.setFromAxisAngle(up, -r.aim - orbit).multiply(wood.frame)
  r.tilt.identity().slerp(r.inverse, close * (1 - upright))
  r.yaw.setFromAxisAngle(up, p.heading)
  r.inverse.multiplyQuaternions(r.yaw, r.tilt)
  // Follow the trunk's incline at eye level, with a small peek past the
  // right shoulder. Leave orbit input independent of the loaded grips.
  const peek = close * (1 - smooth(0.03, toeOff, age))
  r.eye.set(0.123 * peek, 0.7 - peek * (0.042 + 0.036 * tuck), 0).applyQuaternion(r.inverse)
  r.inverse.invert()
  r.body[1] = pelvis.y - r.base
  r.lean = 0.138 + 0.085 * tuck - 0.056 * pulse(drive) + 0.009 * sin(2.56 * r.age)
  r.twist = 0.104 * shift + 0.074 * balance
  r.bank = 0.059 * lead * (pulse(drive) - tuck) - 0.046 * balance
  r.look = 0.19 + 0.12 * pulse(drive) - 0.13 * tuck
  if (push) {
    r.lean = mix(r.lean - 0.045 * crouch, -0.087, upright)
    r.twist *= 1 - upright
    r.bank *= 1 - upright
    r.look = mix(r.look, -0.13, crouch)
  }
  p.x = pelvis.x
  p.z = pelvis.z
  p.y = pelvis.y + r.eye.y + (1 - load) * (r.startY - launch.y - 0.7)
  for (let i = 0; i < 4; i++) {
    const limb = r.limbs[i], s = i % 2 ? 1 : -1
    const arm = i < 2, late = s === lead ? 0 : 1
    const shift = late * (arm ? 0.18 : 0.043)
    const reach = arm ? smooth(0.151 + shift, 0.488 + shift, t) : smooth(0.628 + shift, 0.933 + shift, t)
    // The leading hand and opposite foot move first. Measure from the
    // signed angle so a reversal retraces the same planted contacts.
    const first = (s > 0) === arm
    const across = smooth(first ? 0 : 0.51, first ? 0.49 : 1, phase)
    const planted = (index + across) * sideStep
    const gather = push && !arm ? push.gather[i - 2] : 0
    const open = Math.max(pulse(reach) * r.lifting, pulse(across) * r.circling,
      smooth(0.015, 0.21, Math.abs(gather)) * pulse(crouch) * 0.56)
    const level = seat + (arm ? 0.538 + s * 0.034 : -0.329 + s * 0.014) + stride * reach + gather * crouch
    const girth = wood.section(level, planted)
    // Broad stems need a shorter wrap. On narrow stems the wrists pass
    // the centre line and the fingers curl around the far side.
    const angle = arm ? 1.78 - 0.71 * smooth(0.16, 0.35, girth) : 0.95 - 0.13 * smooth(0.2, 0.4, girth)
    wood.place(limb.target, s * angle, (arm ? 0.039 : 0.082) + open * (arm ? 0.067 : 0.091))
    if (!arm) {
      limb.level = level
      limb.pin = smooth(0.177 + late * 0.018, 0.51 + late * 0.018, time)
      limb.target.lerp(limb.sole, 1 - limb.pin)
    }
    limb.target.sub(pelvis).applyQuaternion(r.inverse)
    limb.open = open
    limb.angle = angle
    limb.turn = planted - orbit
    if (push && arm) {
      // Let the hands unroll around the outside before the heels leave.
      const free = smooth(0.115 + late * 0.018, 0.30 + late * 0.018, age)
      const v = limb.target
      v.set(mix(v.x, s * 0.48, free) + s * 0.065 * pulse(free),
        mix(v.y, 0.41, free), mix(v.z, -0.36, free))
      limb.open = mix(open, 0.94, free)
      limb.angle = mix(angle, 1.3, free)
    } else if (push) {
      limb.open += 0.37 * smooth(0.255, toeOff, age)
    }
    limb.weight = arm
      ? smooth(0.019 + late * 0.039, 0.392 + late * 0.039, time)
      : smooth(0, 0.09, time)
  }
}

// Step off on the current side. A buried root can be several metres
// below a ledge, so only release onto a surface within a leg's reach.
function dismount(p, r) {
  const { home, launch, pelvis, stem, orbit } = r
  const facing = r.aim + orbit
  if (cos(orbit) > 0.998) {
    launch.copy(home)
    r.landing = r.support
  } else {
    let found = false
    for (let d = 0.1; d <= 0.71; d += 0.05) {
      const x = pelvis.x + sin(facing) * d, z = pelvis.z + cos(facing) * d
      let floor = walkingSurface(x, z), support = null
      const list = nearby(p.colliders, x, z)
      for (const o of list) {
        if (!o.shape || o.bottom > pelvis.y + 0.84) continue
        const y = o.shape.height(x, z)
        if (y > floor) {
          floor = y
          support = o
        }
      }
      if (floor > pelvis.y - 0.68 || floor < pelvis.y - 1.65) continue
      if (list.some(o => !o.shape && (o.bottom ?? -Infinity) <= floor + 1.76 && onFootprint(o, x, z))) continue
      launch.set(x, floor + 0.92, z)
      if (!clear(p, stem, launch, floor)) continue
      r.landing = support
      found = true
      break
    }
    if (!found) return false
  }
  for (let i = 2; i < 4; i++) plant(r.limbs[i].sole, i, facing, launch)
  r.heading = r.aim
  r.startY = launch.y + 0.7
  return true
}

// In the rare high-side drop nearly along a steep stem's centreline,
// the broad walking ellipse can drive the falling pelvis through the
// lower bark. Choose a short glancing slide off that line, rather than
// delaying release or launching sideways. Both samples are from the
// measured trunk, not its decorative canopy or oversized footprint.
function releaseSlide(p, r) {
  const high = trunkAt(r.stem, r.pelvis.y)
  const low = trunkAt(r.stem, r.pelvis.y - 1.2)
  const dx = high.x - low.x, dz = high.z - low.z
  const span = hypot(dx, dz)
  if (span < 0.4) return null
  const rx = p.x - high.x, rz = p.z - high.z
  const along = (rx * dx + rz * dz) / span
  const cross = (rx * dz - rz * dx) / span
  if (along >= 0 || along < -span || Math.abs(cross) > high.r * 0.65) return null
  const side = Math.sign(cross) || Math.sign(r.hang.turn) || 1
  // Keep part of the correction directed away from the lower rings
  // so the dropping feet do not sweep through as the pelvis turns.
  const scale = span * hypot(1, 0.6)
  const x = (side * dz + 0.6 * dx) / scale
  const z = (-side * dx + 0.6 * dz) / scale
  const remaining = Math.max(0, 0.34 - Math.abs(cross))
  const end = new Vector3(p.x + x * remaining, r.pelvis.y, p.z + z * remaining)
  if (!remaining || !clear(p, r.stem, end, r.pelvis.y - 0.92, 0.255)) return null
  return { stem: r.stem, x, z, remaining }
}

// Jump changes the support, not the climb height. Rotate around the same
// ring toward its low side using the ordinary alternating grips. A vertical
// trunk has no underside, so keep the side chosen with the stick.
export function treeJump(p) {
  const r = p.climb
  if (r.time < hop || r.push) return false
  if (!r.hang) {
    r.pushBlocked = false
    const { wood, orbit } = r
    const station = r.start + (r.time - hop) / r.period * r.stride + 0.54
    wood.section(station)
    const { x, z } = wood.tangent
    const delta = atan2(x, z) - r.aim - orbit
    const grip = { ...wood.centre }, target = new Vector3()
    let turn = hypot(x, z) > 0.09 ? atan2(sin(delta), cos(delta)) : 0
    // Test a shoulder-width arc once. If the short way is blocked by
    // another trunk, take the clear side instead of swinging through it.
    if (turn) {
      const arc = angle => {
        const count = Math.ceil(Math.abs(angle) / 0.12)
        for (let i = 1; i <= count; i++) {
          wood.section(station - 0.54, orbit + angle * i / count)
          wood.place(target, 0, 0.268)
          if (!clear(p, r.stem, target, target.y - 0.67, 0.24)) return false
        }
        return true
      }
      const around = turn - Math.sign(turn) * Math.PI * 2
      if (!arc(turn) && arc(around)) turn = around
    }
    r.hang = {
      grip, from: orbit, turn, duration: Math.abs(turn) * 0.36,
      age: 0, weight: 0, target,
    }
    r.noFooting = false
    return true
  }

  // The original launch ledge may be well behind us after an orbit.
  // Reacquire the actual stone or terrain under the current body and let
  // the usual gravity, impact and buoyancy paths take over without a hop.
  const sole = standingHeight(p)
  p.hangRelease = true
  p.hangSlide = releaseSlide(p, r)
  p.climb = p.support = p.departed = null
  p.airborne = true
  p.treeClearance = 0.36
  p.launchSpeed = p.vy = p.approach = p.eyeOffset = 0
  trackRock(p, p.x, p.z, sole, 0)
  p.lift = Math.max(0, sole - standingHeight(p))
  return true
}

function suspend(p, r) {
  const { hang, pelvis, limbs } = r
  const { grip, target } = hang
  const t = hang.age - hang.duration
  if (t <= 0) return
  const w = hang.weight = smooth(0, 0.38, t)
  const angle = Math.asin(Math.min(0.88, 0.155 / (grip.r + 0.035)))
  const reach = grip.r + 0.28
  const x = grip.x + sin(p.heading) * reach, z = grip.z + cos(p.heading) * reach
  // Keep the legs clear at the very first grip, just above the ground.
  hang.floor ??= supportHeight(p, x, z, pelvis.y - 0.67)
  const y = Math.max(hang.floor + 0.96, grip.y - 0.94)
  pelvis.lerp(target.set(x, y, z), w)
  r.tilt.slerp(r.inverse.identity(), w)
  r.eye.lerp(target.set(0, 0.7, 0), w)
  r.body[1] = pelvis.y - r.base
  p.x = pelvis.x
  p.z = pelvis.z
  p.y = pelvis.y + r.eye.y
  r.lean = mix(r.lean, 0.064, w)
  r.twist *= 1 - w
  r.bank *= 1 - w
  r.look = mix(r.look, 0.32, w)
  // Settle both wrists onto one pair of fixed bark contacts. Below
  // those contacts the legs trail freely instead of gripping the tree.
  const swing = 0.103 * sin(6 * t) * Math.exp(-1.35 * t) + 0.019 * sin(2.4 * t)
  for (let i = 0; i < 4; i++) {
    const l = limbs[i], s = i % 2 ? 1 : -1
    if (i < 2) {
      target.set(s * sin(angle) * (grip.r + 0.035), grip.y - y, cos(angle) * (grip.r + 0.035) - reach)
      l.angle = mix(l.angle, angle, w)
    } else {
      l.pin *= 1 - w
      target.set(s * 0.125, -0.838 + s * 0.013, 0.12 + swing + s * 0.036)
    }
    l.open *= 1 - w
    l.turn *= 1 - w
    l.target.lerp(target, w)
  }
}

function axis(input) {
  return Math.sign(input) * clamp((Math.abs(input) - 0.14) / 0.86)
}

export function advanceTrunk(p, dt, forward, side, level) {
  const r = p.climb
  const x = p.x, z = p.z, time = r.time, orbit = r.orbit
  // Jump supplies only the crouch, spring and initial clamp. Integrate
  // the fraction of the substep after contact using the current input.
  const mounting = clamp(hop - r.age, 0, dt)
  if (mounting > 0) r.time = Math.min(hop, r.age + dt)
  r.age += dt
  const hang = r.hang
  if (hang) {
    hang.age += dt
    if (hang.duration > 0) r.orbit = hang.from + hang.turn * smooth(0, hang.duration, hang.age)
  } else if (r.push) {
    r.push.age += dt
  } else if (dt > mounting) {
    const vertical = axis(forward), lateral = axis(side)
    const delta = (dt - mounting) / Math.max(1, hypot(vertical, lateral))
    const attached = r.time >= hop
    r.time = clamp(r.time + vertical * delta * (vertical < 0 ? 1.32 : 1), 0, r.duration)
    if (attached) {
      if (lateral || vertical > 0) r.noFooting = false
      if (r.time < hop) {
        const stepOff = time === hop && -vertical > Math.abs(lateral)
        if (stepOff && !r.noFooting) r.noFooting = !dismount(p, r)
        if (!stepOff || r.noFooting) r.time = hop
      }
      if (r.time >= hop) r.orbit += lateral * delta * 1.04
    }
  }
  // Settle the fingers and insteps back onto the bark when either
  // axis stops. The body and camera stop on the input frame itself.
  r.lifting = clamp(r.lifting + (time !== r.time ? 1 : -1) * dt * 9)
  r.circling = clamp(r.circling + (orbit !== r.orbit ? 1 : -1) * dt * 9)
  sample(p, r)
  if ((time !== r.time || orbit !== r.orbit) && r.time >= hop &&
    !clear(p, r.stem, r.pelvis, r.pelvis.y - 0.67, hang ? 0.24 : 0.18)) {
    r.time = Math.max(hop, time)
    r.orbit = orbit
    // A neighbouring tree can block the swing. Lower on this side
    // instead of forcing the character through the obstruction.
    if (hang) {
      hang.duration = hang.age
      hang.turn = orbit - hang.from
    }
    sample(p, r)
  }
  if (hang) suspend(p, r)
  p.yaw += r.orbit - orbit
  r.atTop = r.time === r.duration
  p.distance += hypot(p.x - x, p.z - z)
  p.vx = p.vz = 0
  p.waterY = level
  p.depth = Math.max(0, level - r.base - Math.max(0, r.body[1] - 0.92))
  p.stride *= Math.exp(-14 * dt)
  p.running *= Math.exp(-14 * dt)
  p.swimBlend *= Math.exp(-17 * dt)
  if (r.push?.age >= toeOff) {
    release(p, r, r.push.age - toeOff)
  } else if (r.time === 0) {
    p.support = r.landing
    p.supportY = r.launch.y - 0.92
    p.departed = null
    p.climb = null
    p.gaitDistance = p.step * 0.75 + 0.35
    p.stride = p.running = 0
    p.landedAgo = 1
  }
}
