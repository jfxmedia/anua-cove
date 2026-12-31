import { land as terrain, clamp, smooth } from './coast.js'
import { insideBody } from './cascade-contact.js'
import { sprayHitsRock } from './falls-rock.js'
import { falls } from './jungle-creek.js'

function dragRate(radius) {
  return .28 + .0021 / radius
}

// Integrate linear air resistance from the immutable launch sample.
// The small beads lose their sideways speed first. The same solution
// supplies the drawn streak, the crossing point and the returning impulse.
export function flightAt(d, age, out) {
  const drag = dragRate(d.r)
  const travel = -Math.expm1(-drag * age) / drag
  const fade = 1 - drag * travel
  out.x = d.x + d.vx * travel
  out.z = d.z + d.vz * travel
  out.y = d.y + d.vy * travel - 9.81 * (age - travel) / drag
  out.vx = d.vx * fade
  out.vz = d.vz * fade
  out.vy = d.vy * fade - 9.81 * travel
}

// Keep ownership until contact, even when a bead is too small for the
// visible point buffer. A landing cannot launch a second stone splash.
export function poolReturns(swash, wavelets, emit, deposit) {
  const { creek } = swash
  const drops = [], sample = {}
  let time, strike
  function begin(t, impact) {
    time = t
    strike = impact
  }
  function launch(d) {
    d.pool = true
    d.lastX = d.x
    d.lastY = d.y
    d.lastZ = d.z
    drops.push(d)
    emit(d)
  }
  function blocked(x, y, z, d) {
    return sprayHitsRock(x, y, z, d?.lastX, d?.lastY, d?.lastZ) ||
      creek.cascade.obstacles.some(b => insideBody(b, x, y, z))
  }
  function land(x, z, vx, vy, vz, volume, sheet = false) {
    if (!(vy < 0 && volume > 0) || !creek.inPool(x, z)) return
    const y = creek.level(x, z, falls.y)
    if (blocked(x, y, z)) return
    const normal = -vy
    const impulse = normal * volume
    const rough = sheet ? .48 : .82
    const trapped = smooth(.52, 2.2, normal) * rough
    strike(x, z, impulse, rough, trapped, volume * vx, volume * vz)
    // Only resolved impacts need a second, short capillary wave. Send
    // the air through the existing plunge bubbles, never the spray fan.
    const power = Math.min(.32, Math.sqrt(impulse) * 145)
    if (power < .045) return
    wavelets.disturb(x, z, power, true)
    if (trapped > 0) creek.cascade.strikes.push({
      i: creek.cascade.tick, t: time, stage: 2, secondary: true, returning: true,
      x, y, z, vx, vy, vz, volume, rough,
    })
  }
  function step(d) {
    // An exact birth tick can differ by an ulp between the 180 Hz
    // emitter and the 60 Hz receiver.
    if (d.t - time > 1e-7 || time - d.t > 2) return false
    const age = Math.max(0, time - d.t)
    flightAt(d, age, sample)
    const { x, y, z, vy } = sample
    const level = creek.level(x, z, falls.y)
    const floor = creek.inPool(x, z) ? -Infinity : terrain(x, z)
    const gap = y - Math.max(level, floor)
    if (vy >= 0 || gap > 0) {
      d.age = age
      d.clearance = gap
      if (blocked(x, y, z, d)) return false
      d.lastX = x
      d.lastY = y
      d.lastZ = z
      return true
    }
    // Solve the first descending crossing within this tick. Even at
    // 60 Hz the endpoint can be several centimetres past the wet edge.
    let start = d.age ?? 0
    let before = d.clearance ?? d.y - creek.level(d.x, d.z, falls.y)
    if (before <= 0 && d.vy > 0) {
      const drag = dragRate(d.r)
      start = Math.log1p(drag * d.vy / 9.81) / drag
      flightAt(d, start, sample)
      before = sample.y - creek.level(sample.x, sample.z, falls.y)
    }
    const u = clamp(before / Math.max(1e-8, before - gap))
    flightAt(d, start + u * (age - start), sample)
    const a = sample.x, b = sample.z
    if (blocked(a, sample.y, b, d)) return false
    if (creek.inPool(a, b)) land(a, b, sample.vx, sample.vy, sample.vz, d.volume)
    else if (terrain(a, b) > creek.level(a, b, falls.y)) deposit(a, b, d.r, time)
    return false
  }
  function advance() {
    let n = 0
    for (const d of drops) {
      if (step(d)) drops[n++] = d
      else d.landed = true
    }
    drops.length = n
  }
  function reset() {
    for (const d of drops) d.landed = true
    drops.length = 0
  }
  return { wake: wavelets.wake, level: creek.level, launch, land, begin, advance, reset }
}
