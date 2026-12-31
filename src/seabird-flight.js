import { CatmullRomCurve3, Vector3 } from 'three'
import { clamp, rng, smooth } from './coast.js'
import { isNight } from './day.js'
import { angle, heading, distance } from './grackle-flight.js'
import { offshoreWind } from './sea-wind.js'

const { abs, atan2, cos, hypot, max, min, PI, sin } = Math
const mix = (a, b, u) => a + (b - a) * u
const tau = 2 * PI

// Fly between drifting columns of lift. An inshore opportunity is more
// likely on a breezy afternoon. The next climb is always well offshore.
function seekLift(b, t, hour, wind, rand) {
  const afternoon = smooth(8, 14, hour) * smooth(18, 16, hour)
  b.inshore = !b.inshore && !isNight(hour) && rand() < (0.35 + 0.48 * afternoon) * wind.x
  b.cx = b.inshore ? 85 * (rand() - 0.5) : (b.x < 0 ? 1 : -1) * (65 + 88 * rand())
  b.cz = b.inshore ? -45 - 22 * rand() : -159 - 89 * rand()
  b.radius = 10 + 5 * rand()
  b.turn = rand() < 0.5 ? -1 : 1
  b.until = 0
  b.beatAt = t + 4 + 9 * rand()
}

function soar(b, t, dt, hour, wind, rand) {
  b.cx += dt * 0.75 * wind.y
  const dx = b.cx - b.x, dz = b.cz - b.z
  const d = hypot(dx, dz)
  b.lift += (smooth(3 * b.radius, 1.3 * b.radius, d) - b.lift) * (1.2 * dt)
  const lift = b.lift
  if (!b.until && d < 2 * b.radius && lift > 0.95) b.until = t + 15 + 19 * rand()
  // At the desired radius the heading is tangent to the circle. Bank
  // into each turn before changing heading and slow down inside the lift.
  const target = atan2(dx, dz) - b.turn * atan2(b.radius, d - b.radius)
  const error = angle(b.yaw, target)
  const speed = 9.2 + 1.2 * (wind.x - 1) - 2.9 * lift
  const rate = clamp(1.8 * error + b.turn * lift * speed / b.radius, -0.8, 0.8)
  const command = clamp(-atan2(rate * speed, 9.81), -0.51, 0.51)
  b.steer += (command - b.steer) * (10 * dt)
  b.bank += (b.steer - b.bank) * (3.8 * dt)
  b.yaw -= dt * 9.81 * Math.tan(b.bank) / speed
  b.x += dt * (speed * sin(b.yaw) + 0.75 * wind.y)
  b.z += dt * speed * cos(b.yaw)
  const beat = t - b.beatAt
  b.flap = smooth(0, 0.42, beat) * smooth(1.93, 1.32, beat) * (1 - lift)
  const rise = mix(-0.62 + 1.25 * b.flap, 1.2 * wind.x, lift) + (45 - b.y) * 0.027
  b.pitch += (atan2(-rise, speed) - b.pitch) * (2.4 * dt)
  b.y -= dt * speed * Math.tan(b.pitch)
  b.open = clamp(0.995 - 0.22 * abs(b.bank) - 0.04 * sin(1.18 * t))
  b.phase = tau * (2.68 * t + 0.08 * sin(t))
  b.look = 0.22 * sin(0.92 * t) - 0.8 * b.steer
  b.nod = 0.12 + 0.14 * sin(0.56 * t) + 0.19 * lift
  b.blink = smooth(0.993, 1, cos(1.27 * t))
  b.state = lift > 0.9 ? 'climb' : b.flap > 0.2 ? 'flap' : 'glide'
  if (b.until && t >= b.until) seekLift(b, t, hour, wind, rand)
}

// Keep the coastal legs outside the surveyed reefs and the moored boat.
// Each crossing joins the sawn cap on a horizontal tangent. Arc length
// gives a speed in metres/second independent of the waypoint spacing.
function crossing(from, to, side, random, wind, continuing = false, detour = 0) {
  const reach = 0.85 + 0.41 * random() + detour
  const point = (x, z) => new Vector3(x * side, 0, z)
  const path = new CatmullRomCurve3([
    new Vector3(from.x, 0, from.z), new Vector3(from.x + 3 * side, 0, from.z - 0.44),
    point(13, -24), point(24, -42), point(81, -56),
    point(136 * reach, -116), point(108 * reach, -186 * reach),
    point(14 * reach, -218 * reach), point(-46, -158), point(-21, -102),
    point(42, -77), point(47, -54), point(24, -42), point(13, -24),
    new Vector3(to.x + 3 * side, 0, to.z - 0.44), new Vector3(to.x, 0, to.z),
  ])
  // Include every knot in the length table. The long detour otherwise
  // produces a one-tick speed spike where it rejoins a short span.
  path.arcLengthDivisions = (path.points.length - 1) * 64
  const length = path.getLength(), speed = 10.2 + 0.72 * wind.x + random()
  const accel = continuing ? 0 : 1.52, brake = 2.14
  const duration = length / speed + 0.5 * (accel + brake)
  return { path, length, speed, duration, from, to, side, accel, brake,
    start: 0, bypass: false, passing: continuing, offset: tau * random() }
}

function closing(player, p, d = distance(player, p)) {
  const velocity = ((p.x - player.x) * (player.vx || 0) +
    (p.z - player.z) * (player.vz || 0)) / max(0.01, d)
  return d < 5.7 + 1.3 * clamp(velocity, 0, 3.5)
}

// One pelican and one frigatebird. Choices use the same fixed clock as
// the other birds. No camera input and no relocation on leaving the beach.
export function seabirdFlight(posts, water, showcase = true) {
  const caps = posts.filter(p => !p.broken)
  const b = { species: 'pelican', wet: 0 }
  const frigate = { species: 'frigatebird', wet: 0, air: 1 }
  const wind = {}, lead = new Vector3(), trail = new Vector3(), p = new Vector3()
  let trip, rand, thermalRand, depart, landed, nextLook, startle, last, side, waryUntil, opening

  function reset(firstVisit = showcase) {
    opening = firstVisit
    startle = trip = last = null
    waryUntil = 0
    Object.assign(b, { phase: 0, blink: 0, look: 0, nod: 0, preen: 0, gape: 0, bank: 0,
      stretch: 0, alert: 0,
      pitch: 0, air: 1, glide: 1, open: 1, crouch: 0, site: null, state: 'approach',
      events: { landings: 0, departures: 0, alarms: 0, passes: 0 } })
  }

  function departFrom(site, t, passing, alarm = false) {
    // Trade sides after each trip, even after a refused landing. The
    // incoming and outgoing legs can meet without stopping on the post.
    // Give the whole jetty a wide berth after a flush or repeated
    // refusals. A single missed approach can still lead to a short lap.
    const detour = alarm || (passing && t < waryUntil) ? 1.2 + rand()
      : passing ? 0 : 0.12 + 0.51 * rand()
    if (alarm || passing) waryUntil = t + 100
    trip = crossing(site, site === caps[0] ? caps[1] : caps[0], side, rand, wind, passing, detour)
    trip.start = t + (passing ? 0 : 0.44)
    if (!passing) b.events.departures++
  }

  function perch(t, dt, player, night) {
    const age = t - landed
    const d = distance(player, b.site)
    const alarm = closing(player, b.site, d) || (startle && distance(startle, b.site) < 9)
    if (alarm || (!night && t >= depart)) {
      if (alarm) b.events.alarms++
      departFrom(b.site, t, false, alarm)
      trip.prep = { preen: b.preen, look: b.look, nod: b.nod, open: b.open,
        stretch: b.stretch, gape: b.gape, crouch: b.crouch, alert: b.alert }
      b.blink = 0
      b.state = 'launch'
      return
    }
    const near = !night && d < 10.5
    b.alert += ((near ? 1 : 0) - b.alert) * dt * (near ? 7 : 1.3)
    if (near) {
      b.targetLook = clamp(angle(b.yaw, heading(b, player)), -1.26, 1.26)
      b.targetNod = -0.15
      nextLook = t + 1.6
    } else if (night) {
      b.targetLook = -0.28
      b.targetNod = 0.39
      nextLook = t
    } else if (t >= nextLook) {
      b.targetLook = (rand() - 0.5) * 2.32
      b.targetNod = -0.12 + rand() * 0.47
      nextLook = t + 0.8 + rand() * 3.4
    }
    const groom = age - b.groomAt, stretch = age - b.stretchAt
    const calm = night ? 0 : (1 - b.alert) * smooth(0, 1.4, depart - t)
    const preen = calm * smooth(0, 1.05, groom) * smooth(4.7, 3.25, groom)
    b.preen = max(b.preen - 2.1 * dt, preen)
    // Lift the bill almost vertically. The mandible follows the initial
    // neck extension and closes before the bill comes back down.
    const lift = calm * smooth(0, 0.85, stretch) * smooth(2.48, 1.45, stretch)
    b.stretch = max(b.stretch - 2.1 * dt, lift)
    b.gape = b.stretch * smooth(0.36, 0.94, stretch) * smooth(1.91, 1.19, stretch)
    b.look += (b.targetLook - b.look) * min(1, 4.6 * dt)
    b.nod += (b.targetNod - b.nod) * min(1, 3.9 * dt)
    b.blink = night ? 1 : smooth(0.995, 1, cos(1.83 * t))
    b.open = 0.58 * smooth(0.54, 0, age)
    b.crouch = 0.76 * sin(PI * clamp(age / 0.41))
    b.state = night ? 'rest' : near ? 'watch' : b.preen > 0 ? 'preen'
      : b.stretch > 0 ? 'stretch' : 'perch'
  }

  function flight(t, dt, player, hour) {
    const f = trip, elapsed = t - f.start
    const { accel, brake, speed, length, to, from, path, duration } = f
    let left = duration - elapsed
    if (elapsed < 0) {
      const prep = smooth(-0.44, 0, elapsed)
      const hold = 1 - prep
      b.preen = f.prep.preen * hold
      b.stretch = f.prep.stretch * hold
      b.gape = f.prep.gape * hold
      b.alert = f.prep.alert * hold
      b.look = f.prep.look * hold
      b.nod = f.prep.nod * hold
      b.open = mix(f.prep.open, 1, smooth(-0.31, 0, elapsed))
      b.crouch = mix(f.prep.crouch, 0.92, sin(PI * prep)) * smooth(1, 0.55, prep)
      if (b.open < 0.01) b.phase = 0
      return
    }
    b.site = null
    const start = elapsed < accel ? elapsed ** 2 / (2 * accel) : elapsed - accel / 2
    const range = length - speed * start
    // Choose the fly-through before committing to a flare. A swimmer
    // arriving during the flare can still flush the bird on touchdown.
    if (!f.bypass && range < 39 && range >= 22 &&
        (closing(player, to) || (startle && distance(startle, to) < 9))) {
      f.bypass = true
      b.events.passes++
    }
    if (f.bypass) left -= brake * 0.5
    const slow = f.bypass ? 0 : max(0, brake - left) ** 2 / (2 * brake)
    const s = clamp(speed * (start - slow), 0, length)
    const rem = length - s
    path.getPointAt(s / length, p)
    path.getPointAt(min(1, (s + 2.5) / length), lead)
    path.getPointAt(max(0, (s - 2.5) / length), trail)
    b.x = p.x
    b.z = p.z
    const tangent = heading(trail, lead)
    const capYaw = (s < rem ? f.side : -f.side) * PI / 2
    b.yaw = tangent + angle(tangent, capYaw) * smooth(6, 0, min(s, rem))
    const flare = f.bypass ? 0 : smooth(brake, 0, left)
    const launch = f.passing ? 0 : smooth(1.82, 0, elapsed)
    const takeoff = f.passing ? 1 : smooth(0, 0.47, elapsed)
    b.air = takeoff * (f.bypass ? 1 : smooth(0, 0.53, left))
    const curvature = angle(heading(trail, p), heading(p, lead)) / 2.5
    const velocity = speed * min(1, accel ? elapsed / accel : 1, f.bypass ? 1 : max(0, left) / brake)
    const bank = clamp(-atan2(velocity ** 2 * curvature, 9.81), -0.51, 0.51)
    b.bank += (bank * smooth(0, 6, min(s, rem)) - b.bank) * min(1, dt * 5.7)
    const offshore = smooth(30, 98, min(s, rem))
    const pulse = sin(1.41 * t + f.offset + 0.5 * sin(0.27 * t))
    const rowing = max(launch, flare, smooth(0.16, 0.74, pulse) * offshore)
    b.glide = 1 - rowing
    b.open = 1 - 0.42 * smooth(0.25, 0, left) * (f.bypass ? 0 : 1)
    b.phase += dt * tau * (3.12 + 0.74 * launch) * rowing
    b.pitch = (-0.28 * launch - 0.34 * flare) * b.air + 0.063 * sin(0.47 * t) * offshore
    // Follow the actual incoming face, biased toward the water ahead.
    // Preserve clearance under a lowered primary during a bank or beat.
    const sea = offshore === 1 ? 0 : max(water.level(p.x, p.z, t), water.level(lead.x, lead.z, t))
    const skim = 0.62 + max(-0.08, sea) + 0.7 * abs(b.bank) + 0.32 * rowing
    const cruise = mix(skim, 4.6 + 1.64 * sin(0.22 * t + f.offset) + wind.x, offshore)
    const out = f.passing ? 3.7 : from.top + 0.78 * smooth(0, 0.83, elapsed)
    const arrival = f.bypass ? 3.7 : to.top + 0.59 * smooth(0, 0.91, left)
    b.y = mix(mix(cruise, out, smooth(19, 0, s)), arrival, smooth(22, 0, rem))
    b.crouch = b.preen = b.blink = 0
    b.stretch = b.gape = b.alert = 0
    b.look = 0.16 * sin(1.75 * t) * b.air
    b.nod = 0.23 * b.glide * b.air
    b.state = f.bypass && rem < 39 ? 'pass' : left < 6 ? 'approach'
      : launch > 0 ? 'launch' : b.glide > 0.75 ? 'glide' : 'flap'
    if (left > 0) return
    side = -f.side
    if (f.bypass) {
      departFrom(to, t, true)
      return
    }
    trip = null
    b.events.landings++
    b.state = 'perch'
    b.x = to.x
    b.y = to.top
    b.z = to.z
    b.site = to
    b.air = b.bank = b.pitch = 0
    landed = nextLook = t
    // Roost studies found more loafing around midday and higher activity
    // early and late. Only the shape of that pattern is used here.
    const midday = smooth(7, 12, hour) * smooth(18, 13, hour)
    depart = t + 13 + 2 * midday + rand() * (14 + 4 * midday)
    b.groomAt = 3 + 7 * rand()
    b.stretchAt = rand() < 0.56 ? b.groomAt + 5.6 : Infinity
  }

  function step(t, player, hour = 12) {
    const tick = 1 / 60
    if (last !== null && (t < last - 1e-7 || t - last > 1)) reset()
    if (last === null) {
      const seed = Math.floor(t / 120)
      rand = rng(408719 + seed)
      offshoreWind(t, wind)
      thermalRand = rng(250784 + seed)
      Object.assign(frigate, { x: 92, y: 44, z: -121,
        yaw: -1.96, pitch: 0, bank: 0, steer: 0, lift: 0, inshore: true })
      seekLift(frigate, t, hour, wind, thermalRand)
      side = -1
      trip = crossing(caps[1], caps[0], side, rand, wind)
      trip.start = t + (opening ? 11.5 : trip.duration * (0.54 + 0.24 * rand())) - trip.duration
      last = t - tick
    }
    const night = isNight(hour)
    if (last + tick > t + 1e-7) return false
    while (last + tick <= t + 1e-7) {
      last += tick
      offshoreWind(last, wind)
      soar(frigate, last, tick, hour, wind, thermalRand)
      if (trip) flight(last, tick, player, hour)
      else perch(last, tick, player, night)
      startle = null
    }
    return true
  }
  function disturb(x, z, power) {
    if (power >= 1) startle = { x, z }
  }
  reset()
  return { birds: [b, frigate], step, disturb, reset }
}
