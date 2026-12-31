import { Quaternion, Vector3 } from 'three'
import { clamp, smooth, land } from './coast.js'
import { nearby } from './collisions.js'
import { standingHeight, onFootprint } from './rock-floor.js'
import { walkingSurface } from './trail-stones.js'
import { trunkAt } from './trunk-path.js'

const { sin, cos, hypot, atan2 } = Math
const up = new Vector3(0, 1, 0)
const hop = 0.68
const sideStep = Math.PI / 8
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
  return { length, frame, section, place }
}

function clear(p, stem, pos, floor) {
  if (land(pos.x, pos.z) > floor + 0.28) return false
  for (const o of nearby(p.colliders, pos.x, pos.z)) {
    if (o.stem === stem || o.top <= floor || o.bottom > floor + 1.68) continue
    if (!onFootprint(o, pos.x, pos.z, 0.18)) continue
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

// Crouch, spring up, close the arms first, then absorb the load with
// both feet pinching the bark. Each subsequent stroke starts compressed.
function sample(p, r) {
  const { wood, pelvis, launch, time, stride, orbit } = r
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
  const turn = atan2(sin(r.aim - r.heading), cos(r.aim - r.heading))
  p.heading = r.heading + turn * smooth(0, 0.29, time) + orbit
  r.inverse.setFromAxisAngle(up, -r.aim - orbit).multiply(wood.frame)
  r.tilt.identity().slerp(r.inverse, close)
  r.yaw.setFromAxisAngle(up, p.heading)
  r.inverse.multiplyQuaternions(r.yaw, r.tilt)
  // Follow the trunk's incline at eye level, with a small peek past the
  // right shoulder. Leave orbit input independent of the loaded grips.
  r.eye.set(0.123 * close, 0.7 - close * (0.042 + 0.036 * tuck), 0).applyQuaternion(r.inverse)
  r.inverse.invert()
  r.body[1] = pelvis.y - r.base
  r.lean = 0.138 + 0.085 * tuck - 0.056 * pulse(drive) + 0.009 * sin(2.56 * r.age)
  r.twist = 0.104 * shift + 0.074 * balance
  r.bank = 0.059 * lead * (pulse(drive) - tuck) - 0.046 * balance
  r.look = 0.19 + 0.12 * pulse(drive) - 0.13 * tuck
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
    const open = Math.max(pulse(reach) * r.lifting, pulse(across) * r.circling)
    const level = seat + (arm ? 0.538 + s * 0.034 : -0.329 + s * 0.014) + stride * reach
    const girth = wood.section(level, planted)
    // Broad stems need a shorter wrap. On narrow stems the wrists pass
    // the centre line and the fingers curl around the far side.
    const angle = arm ? 1.78 - 0.71 * smooth(0.16, 0.35, girth) : 0.95 - 0.13 * smooth(0.2, 0.4, girth)
    wood.place(limb.target, s * angle, (arm ? 0.039 : 0.082) + open * (arm ? 0.067 : 0.091))
    if (!arm) {
      limb.pin = smooth(0.177 + late * 0.018, 0.51 + late * 0.018, time)
      limb.target.lerp(limb.sole, 1 - limb.pin)
    }
    limb.target.sub(pelvis).applyQuaternion(r.inverse)
    limb.open = open
    limb.angle = angle
    limb.turn = planted - orbit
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
  if (dt > mounting) {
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
    !clear(p, r.stem, r.pelvis, r.pelvis.y - 0.67)) {
    r.time = Math.max(hop, time)
    r.orbit = orbit
    sample(p, r)
  }
  p.yaw += r.orbit - orbit
  r.atTop = r.time === r.duration
  p.distance += hypot(p.x - x, p.z - z)
  p.vx = p.vz = 0
  p.waterY = level
  p.depth = Math.max(0, level - r.base - Math.max(0, r.body[1] - 0.92))
  p.stride *= Math.exp(-14 * dt)
  p.running *= Math.exp(-14 * dt)
  p.swimBlend *= Math.exp(-17 * dt)
  if (r.time === 0) {
    p.support = r.landing
    p.supportY = r.launch.y - 0.92
    p.departed = null
    p.climb = null
    p.gaitDistance = p.step * 0.75 + 0.35
    p.stride = p.running = 0
    p.landedAgo = 1
  }
}
