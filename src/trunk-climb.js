import { Quaternion, Vector3 } from 'three'
import { clamp, smooth, land } from './coast.js'
import { nearby } from './collisions.js'
import { standingHeight, onFootprint } from './rock-floor.js'
import { trunkAt } from './trunk-path.js'

const { sin, cos, hypot, atan2 } = Math
const up = new Vector3(0, 1, 0)
const hop = 0.68
const mix = (a, b, t) => a + (b - a) * t
const pulse = (t) => 16 * t * t * (1 - t) * (1 - t)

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
  const yaw = new Quaternion().setFromAxisAngle(up, aim)
  const frame = new Quaternion()
  function sample(d, out) {
    let i = 1
    while (i < lengths.length - 1 && lengths[i] < d) i++
    const t = clamp((d - lengths[i - 1]) / (lengths[i] - lengths[i - 1]))
    out.y = mix(rings[i - 1].y, rings[i].y, t)
    trunkAt(stem, out.y, out)
  }
  function section(d) {
    sample(d - 0.35, a)
    sample(d + 0.35, b)
    tangent.set(b.x - a.x, b.y - a.y, b.z - a.z).normalize()
    frame.setFromUnitVectors(up, tangent).multiply(yaw)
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
  // Stop below the fronds or an earlier obstruction. Finish on a full
  // four-point grip instead of truncating a stroke with the feet loose.
  let end = wood.length - 1.03
  for (let d = start; d <= end + 0.1; d += 0.16) {
    wood.section(d)
    wood.place(test, 0, 0.27)
    if (!clear(p, stem, test, test.y - 0.67)) {
      end = d - 0.19
      break
    }
  }
  if (end - start < 0.28) return
  const steps = Math.ceil((end - start) / 0.36)
  const period = 1.46 + 0.18 * smooth(0.15, 0.3, wood.section(start))
  return {
    kind: 'trunk', stem, wood, base, start, steps, stride: (end - start) / steps,
    period, duration: hop + steps * period, time: 0, age: 0, rate: 1, direction: 1,
    walkBlend: 0.105, atTop: false, startY: p.y, heading: p.heading, aim,
    launch, pelvis, body: [0, 0.92], tilt: new Quaternion(), inverse: new Quaternion(),
    eye: new Vector3(), yaw: new Quaternion(),
    limbs: Array.from({ length: 4 }, (_, i) => {
      const s = i % 2 ? 1 : -1
      const sole = new Vector3(s * 0.123, -0.849, 0.036 * s - 0.045)
      sole.applyAxisAngle(up, p.heading).add(launch)
      return { target: new Vector3(), sole }
    }),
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
  p.autoGrip = null
  p.plants = [null, null]
  p.landing = p.lift = p.vy = p.pushTime = p.launchSpeed = 0
  sample(p, chosen)
  return true
}

export function turnTrunk(r) {
  if (r.age < 0.36) return false
  r.direction *= -1
  return true
}

// Crouch, spring up, close the arms first, then absorb the load with
// both feet pinching the bark. Each subsequent stroke starts compressed.
function sample(p, r) {
  const { wood, pelvis, launch, time, stride } = r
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
  const breath = sin(2.56 * r.age) * 0.005 * close
  const rise = stride * drive - 0.024 * pulse(clamp(t / 0.22)) + 0.019 * tuck
  wood.section(seat + rise + breath)
  wood.place(pelvis, 0.064 * shift, 0.268 - 0.034 * pulse(drive) + 0.042 * tuck)
  pelvis.x = mix(launch.x, pelvis.x, close)
  pelvis.z = mix(launch.z, pelvis.z, close)
  pelvis.y = mix(launch.y - 0.117 * load, pelvis.y, spring) +
    0.063 * pulse(clamp((time - 0.24) / 0.41))
  const turn = atan2(sin(r.aim - r.heading), cos(r.aim - r.heading))
  p.heading = r.heading + turn * smooth(0, 0.29, time)
  r.inverse.setFromAxisAngle(up, -r.aim).multiply(wood.frame)
  r.tilt.identity().slerp(r.inverse, close)
  r.yaw.setFromAxisAngle(up, p.heading)
  r.inverse.multiplyQuaternions(r.yaw, r.tilt)
  // Follow the trunk's incline at eye level, with a small peek past the
  // right shoulder. Leave orbit input independent of the loaded grips.
  r.eye.set(0.123 * close, 0.7 - close * (0.042 + 0.036 * tuck), 0).applyQuaternion(r.inverse)
  r.inverse.invert()
  r.body[1] = pelvis.y - r.base
  r.lean = 0.138 + 0.085 * tuck - 0.056 * pulse(drive)
  r.twist = 0.104 * shift
  r.bank = 0.059 * lead * (pulse(drive) - tuck)
  r.look = 0.19 + 0.12 * pulse(drive) - 0.13 * tuck
  p.x = pelvis.x
  p.z = pelvis.z
  p.y = pelvis.y + r.eye.y + (1 - load) * (r.startY - launch.y - 0.7)
  for (let i = 0; i < 4; i++) {
    const limb = r.limbs[i], s = i % 2 ? 1 : -1
    const arm = i < 2, late = s === lead ? 0 : 1
    const shift = late * (arm ? 0.18 : 0.043)
    const reach = arm ? smooth(0.151 + shift, 0.488 + shift, t) : smooth(0.628 + shift, 0.933 + shift, t)
    const open = pulse(reach)
    const level = seat + (arm ? 0.538 + s * 0.034 : -0.329 + s * 0.014) + stride * reach
    const girth = wood.section(level)
    // Broad stems need a shorter wrap. On narrow stems the wrists pass
    // the centre line and the fingers curl around the far side.
    const angle = arm ? 1.78 - 0.63 * smooth(0.16, 0.35, girth) : 0.95 - 0.13 * smooth(0.2, 0.4, girth)
    wood.place(limb.target, s * angle, (arm ? 0.039 : 0.082) + open * (arm ? 0.067 : 0.091))
    if (!arm) {
      limb.pin = smooth(0.177 + late * 0.018, 0.51 + late * 0.018, time)
      limb.target.lerp(limb.sole, 1 - limb.pin)
    }
    limb.target.sub(pelvis).applyQuaternion(r.inverse)
    limb.open = open
    limb.angle = angle
    limb.weight = arm
      ? smooth(0.019 + late * 0.039, 0.392 + late * 0.039, time)
      : smooth(0, 0.09, time)
  }
}

export function advanceTrunk(p, dt, forward, level) {
  const r = p.climb
  r.age += dt
  // A held key must not undo a button press. Accept the next direction
  // change even if the stick crossed neutral between simulation steps.
  if (Math.abs(forward) < 0.14) r.stick = 0
  if (Math.abs(forward) > 0.32 && r.stick !== Math.sign(forward)) {
    r.stick = Math.sign(forward)
    r.direction = r.stick
  }
  const speed = r.direction < 0 ? -1.32 : 1
  r.rate += clamp(speed - r.rate, -dt * 10, dt * 10)
  const x = p.x, z = p.z
  r.time = clamp(r.time + dt * r.rate, 0, r.duration)
  r.atTop = r.time === r.duration
  sample(p, r)
  p.distance += hypot(p.x - x, p.z - z)
  p.vx = p.vz = 0
  p.waterY = level
  p.depth = Math.max(0, level - r.base - Math.max(0, r.body[1] - 0.92))
  p.stride *= Math.exp(-14 * dt)
  p.running *= Math.exp(-14 * dt)
  p.swimBlend *= Math.exp(-17 * dt)
  if (r.time === 0 && r.rate < 0) {
    p.climb = null
    p.gaitDistance = p.step * 0.75 + 0.35
    p.stride = p.running = 0
    p.landedAgo = 1
  }
}
