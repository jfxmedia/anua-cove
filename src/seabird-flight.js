import { CatmullRomCurve3, Vector3 } from 'three'
import { clamp, rng, smooth } from './coast.js'
import { isNight } from './day.js'
import { angle, heading, distance } from './grackle-flight.js'
import { offshoreWind } from './sea-wind.js'

const { abs, atan2, cos, hypot, max, min, PI, sin } = Math
const mix = (a, b, u) => a + (b - a) * u
const tau = 2 * PI

// The lift drifts across the two headlands. Slower wind and gust cycles
// move the next pass offshore. The tail opens into turns, with short
// flapping bouts between long stretches of loaded, extended wing.
function thermal(p, t, wind) {
  const a = 0.087 * t + 0.57, drift = 0.022 * t
  p.x = 103 * sin(a) + 25 * sin(drift) + 14 * wind.y
  p.z = -114 + 96 * cos(a) - 21 * sin(1.9 * drift) + 3.8 * cos(3 * a)
  p.y = 32 + 10 * sin(0.051 * t - 1.36) + 7 * (wind.x - 1) - 6 * cos(a)
}

function soar(b, t, wind, lead, trail) {
  thermal(b, t, wind)
  thermal(lead, t + 0.44, wind)
  thermal(trail, t - 0.44, wind)
  const speed = distance(lead, trail) / 0.88
  const rate = angle(heading(trail, b), heading(b, lead)) / 0.44
  const effort = cos(0.23 * t + 0.81 * sin(0.41 * t))
  b.yaw = heading(trail, lead)
  b.pitch = atan2(trail.y - lead.y, speed * 0.88)
  b.bank = -atan2(rate * speed, 9.81) + 0.13 * wind.y
  b.flap = smooth(0.95, 0.993, effort) * clamp(1.5 - 0.64 * wind.x)
  b.open = clamp(0.995 - 0.2 * abs(b.bank) - 0.047 * sin(1.18 * t))
  b.phase = tau * (2.68 * t + 0.08 * sin(t))
  b.look = 0.38 * sin(0.92 * t) - 0.66 * b.bank
  b.nod = 0.12 + 0.14 * sin(0.56 * t)
  b.blink = smooth(0.993, 1, cos(1.27 * t))
  b.state = b.flap > 0.2 ? 'flap' : 'soar'
}

// Keep the coastal legs outside the surveyed reefs and the moored boat.
// Each crossing joins the sawn cap on a horizontal tangent. Arc length
// gives a speed in metres/second independent of the waypoint spacing.
function crossing(from, to, side, random, wind, continuing = false) {
  const reach = 0.85 + 0.41 * random()
  const point = (x, z) => new Vector3(x * side, 0, z)
  const path = new CatmullRomCurve3([
    new Vector3(from.x, 0, from.z), new Vector3(from.x + 3 * side, 0, from.z - 0.44),
    point(13, -24), point(24, -42), point(81, -56),
    point(136 * reach, -116), point(108 * reach, -186 * reach),
    point(14 * reach, -218 * reach), point(-46, -158), point(-21, -102),
    point(42, -77), point(47, -54), point(24, -42), point(13, -24),
    new Vector3(to.x + 3 * side, 0, to.z - 0.44), new Vector3(to.x, 0, to.z),
  ])
  path.arcLengthDivisions = 1024
  const length = path.getLength(), speed = 10.2 + 0.72 * wind.x + random()
  const accel = continuing ? 0 : 1.52, brake = 2.14
  const duration = length / speed + 0.5 * (accel + brake)
  return { path, length, speed, duration, from, to, side, accel, brake,
    start: 0, bypass: false, passing: continuing, offset: tau * random() }
}

function closing(player, p) {
  const d = distance(player, p)
  const velocity = ((p.x - player.x) * (player.vx || 0) +
    (p.z - player.z) * (player.vz || 0)) / max(0.01, d)
  return d < 5.7 + 1.3 * clamp(velocity, 0, 3.5)
}

// One pelican and one frigatebird. Choices use the same fixed clock as
// the other birds. No camera input and no relocation on leaving the beach.
export function seabirdFlight(posts, water) {
  const caps = posts.filter(p => !p.broken)
  const b = { species: 'pelican', wet: 0 }
  const frigate = { species: 'frigatebird', wet: 0, air: 1 }
  const wind = {}, lead = new Vector3(), trail = new Vector3(), p = new Vector3()
  let trip, rand, depart, landed, nextLook, startle, last, side

  function reset() {
    startle = trip = last = null
    Object.assign(b, { phase: 0, blink: 0, look: 0, nod: 0, preen: 0, gape: 0, bank: 0,
      pitch: 0, air: 1, glide: 1, open: 1, crouch: 0, site: null, state: 'approach',
      events: { landings: 0, departures: 0, alarms: 0, passes: 0 } })
  }

  function departFrom(site, t, passing) {
    // Trade sides after each trip, even after a refused landing. The
    // incoming and outgoing legs can meet without stopping on the post.
    trip = crossing(site, site === caps[0] ? caps[1] : caps[0], side, rand, wind, passing)
    trip.start = t + (passing ? 0 : 0.44)
    if (!passing) b.events.departures++
  }

  function perch(t, dt, player, night) {
    const age = t - landed
    const alarm = closing(player, b.site) || (startle && distance(startle, b.site) < 9)
    if (alarm || (!night && t >= depart)) {
      if (alarm) b.events.alarms++
      departFrom(b.site, t, false)
      b.blink = 0
      b.state = 'launch'
      return
    }
    if (night) {
      b.targetLook = -0.28
      b.targetNod = 0.39
      nextLook = t
    } else if (t >= nextLook) {
      b.targetLook = (rand() - 0.5) * 2.32
      b.targetNod = -0.12 + rand() * 0.47
      nextLook = t + 0.8 + rand() * 3.4
    }
    const groom = age - b.groomAt
    b.preen = night ? 0 : smooth(0, 1.05, groom) * smooth(4.7, 3.25, groom) * smooth(0, 1.4, depart - t)
    b.look += (b.targetLook - b.look) * min(1, 4.6 * dt)
    b.nod += (b.targetNod - b.nod) * min(1, 3.9 * dt)
    b.blink = night ? 1 : smooth(0.995, 1, cos(1.83 * t))
    b.open = 0.58 * smooth(0.54, 0, age)
    b.crouch = 0.76 * sin(PI * clamp(age / 0.41))
    b.state = night ? 'rest' : b.preen > 0 ? 'preen' : 'perch'
  }

  function flight(t, dt, player) {
    const f = trip, elapsed = t - f.start
    const { accel, brake, speed, length, to, from, path, duration } = f
    let left = duration - elapsed
    if (elapsed < 0) {
      const prep = smooth(-0.44, 0, elapsed)
      b.preen *= 1 - prep
      b.look *= 1 - prep
      b.nod *= 1 - prep
      b.open = smooth(-0.31, 0, elapsed)
      b.crouch = sin(PI * prep) * 0.92
      b.phase = 0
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
    depart = t + 21 + rand() * 23
    b.groomAt = 5 + 9 * rand()
  }

  function step(t, player, hour) {
    const tick = 1 / 60
    if (last !== null && (t < last - 1e-7 || t - last > 1)) reset()
    if (last === null) {
      rand = rng(408719 + Math.floor(t / 120))
      offshoreWind(t, wind)
      side = -1
      trip = crossing(caps[1], caps[0], side, rand, wind)
      trip.start = t + 11.5 - trip.duration
      last = t - tick
    }
    const night = isNight(hour)
    if (last + tick > t + 1e-7) return false
    while (last + tick <= t + 1e-7) {
      last += tick
      offshoreWind(last, wind)
      if (trip) flight(last, tick, player)
      else perch(last, tick, player, night)
      startle = null
    }
    soar(frigate, last, wind, lead, trail)
    return true
  }
  function disturb(x, z, power) {
    if (power >= 1) startle = { x, z }
  }
  reset()
  return { birds: [b, frigate], step, disturb, reset }
}
