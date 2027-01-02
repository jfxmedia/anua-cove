import { CatmullRomCurve3, Vector3 } from 'three'
import { clamp, rng, smooth } from './coast.js'
import { crossesPlayer } from './bird-clearance.js'
import { isNight } from './day.js'
import { angle, heading, distance } from './grackle-flight.js'
import { offshoreWind } from './sea-wind.js'

const { abs, atan2, cos, hypot, max, min, PI, sin } = Math
const mix = (a, b, u) => a + (b - a) * u
const tau = 2 * PI

// No marine fish agents yet: model the visibility of two shifting patches
// of offshore forage statistically. Never consume the freshwater mollies or
// report a catch on the strength of a visual cue. Search on daylight passes.
function baitCue(b, t, hour, wind) {
  if (isNight(hour) || b.z > -30) return 0
  const dx = abs(b.x) - (54 + 22 * sin(0.037 * t))
  const dz = b.z + 71 + 16 * cos(0.048 * t + Math.sign(b.x))
  return smooth(34, 8, hypot(dx, dz)) * (1 - 0.44 * smooth(0.92, 1.3, wind.x)) *
    (1 - 0.32 * (b.senses?.overcast ?? 0))
}

// Fly between drifting columns of lift. An inshore opportunity is more
// likely on a breezy afternoon. The next climb is always well offshore.
function seekLift(b, t, hour, wind, rand) {
  const afternoon = smooth(8, 14, hour) * smooth(18, 16, hour)
  const interest = t < b.followUntil ? 0.32 : 0
  b.inshore = !b.inshore && !isNight(hour) && rand() < (0.35 + 0.48 * afternoon) * wind.x + interest
  b.cx = b.inshore ? 85 * (rand() - 0.5) : (b.x < 0 ? 1 : -1) * (65 + 88 * rand())
  b.cz = b.inshore ? -45 - 22 * rand() : -159 - 89 * rand()
  // Panama mixed flocks: https://repository.si.edu/handle/10088/11744
  // A recently observed pelican searching low over water is a reason
  // to favor that sector, not to chase it inland or abandon lift mid-turn.
  if (b.inshore && t < b.followUntil) {
    b.cx = mix(b.cx, clamp(b.patchX, -60, 60), 0.78)
    b.cz = mix(b.cz, clamp(b.patchZ, -90, -48), 0.78)
  }
  b.radius = 10 + 5 * rand()
  b.turn = rand() < 0.5 ? -1 : 1
  b.until = 0
  b.beatAt = t + 4 + 9 * rand()
}

function soar(b, t, dt, hour, wind, rand, pelican) {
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
  if (t >= b.scanAt) {
    b.scanAt = t + 0.24
    const reach = (95 + 85 * (b.senses?.daylight ?? 1)) * (1 - 0.36 * (b.senses?.mist ?? 0))
    if (!isNight(hour) && pelican.search > 0.32 && distance(b, pelican) < reach &&
        abs(angle(b.yaw, heading(b, pelican))) < 2.45) {
      b.patchX = pelican.x
      b.patchZ = pelican.z
      b.followUntil = t + 32
    }
  }
  if (!isNight(hour) && t < b.followUntil) {
    const bearing = angle(b.yaw, atan2(b.patchX - b.x, b.patchZ - b.z))
    b.look = mix(b.look, clamp(bearing, -0.94, 0.94), smooth(1.9, 0.8, abs(bearing)))
    b.nod += 0.18
  }
  // https://www.nature.com/articles/ncomms12468
  // Short quiet bouts only during a sustained nocturnal climb. This is a
  // proxy from Great Frigatebird EEG, not a measured Magnificent sleep rate.
  const quiet = isNight(hour) && b.lift > 0.96 && b.pitch < 0 && !b.flap && t < b.until - 1
  if (!quiet) b.quietSince = t
  b.sleep = quiet ? smooth(4, 4.6, t - b.quietSince) * smooth(8.5, 7.9, t - b.quietSince) : 0
  b.look *= 1 - b.sleep
  b.nod *= 1 - b.sleep
  b.blink = max(b.blink, b.sleep)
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
  // If the last usable piling is lost, keep flying past the jetty.
  const landmark = caps[0] ?? posts[0]
  const b = { species: 'pelican', wet: 0 }
  const frigate = { species: 'frigatebird', wet: 0, air: 1 }
  const wind = {}, lead = new Vector3(), trail = new Vector3(), p = new Vector3()
  let trip, clearance, rand, thermalRand, depart, landed, nextLook, startle, last, side, waryUntil, opening

  function reset(firstVisit = showcase) {
    opening = firstVisit
    startle = trip = last = null
    clearance = 0
    waryUntil = 0
    Object.assign(b, { y: undefined, phase: 0, blink: 0, look: 0, nod: 0, preen: 0, gape: 0, bank: 0,
      stretch: 0, alert: 0, sleep: 0, search: 0, scanAt: 0, cue: 0, baitUntil: -Infinity,
      pitch: 0, air: 1, glide: 1, open: 1, crouch: 0, site: null, state: 'approach',
      events: { landings: 0, departures: 0, alarms: 0, passes: 0 } })
  }

  // Disturbance: https://pubs.usgs.gov/publication/70031465
  // Choose among actual usable caps. Favor a fresh one, but a swimmer
  // or another bird on its approach can outweigh that preference. Test
  // again before braking: the coast may change during a long circuit.
  function chooseCap(site, player) {
    let best = -Infinity, chosen
    for (const cap of posts) {
      if (cap.broken) continue
      const room = distance(player, cap)
      const pressure = b.senses?.crowding(cap.x, cap.top, cap.z, 1.5) ?? 0
      const risk = b.senses?.risk?.(cap.x, cap.top, cap.z) ?? 0
      const merit = smooth(5, 12, room) * 2 - pressure * 3 - 1.5 * risk +
        (cap === site ? 0 : 0.48) + 0.4 * cap.top * wind.x - (closing(player, cap, room) ? 2 : 0)
      if (merit > best) { best = merit; chosen = cap }
    }
    return chosen ?? landmark
  }

  function departFrom(site, player, t, passing, alarm = false) {
    // Trade sides after each trip, even after a refused landing. The
    // incoming and outgoing legs can meet without stopping on the post.
    // Give the whole jetty a wide berth after a flush or repeated
    // refusals. A single missed approach can still lead to a short lap.
    const detour = alarm || (passing && t < waryUntil) ? 1.2 + rand()
      : passing ? 0 : 0.12 + 0.51 * rand()
    if (alarm || passing) waryUntil = t + 100
    trip = crossing(site, chooseCap(site, player), side, rand, wind, passing, detour)
    trip.start = t + (passing ? 0 : 0.44)
    if (!passing) b.events.departures++
  }

  function perch(t, dt, player, night) {
    const age = t - landed
    const d = distance(player, b.site)
    const alarm = closing(player, b.site, d) || (startle && distance(startle, b.site) < 9)
    if (alarm || b.site.broken || (!night && t >= depart)) {
      if (alarm) {
        b.events.alarms++
        b.senses?.flush()
      }
      b.sleep = 0
      departFrom(b.site, player, t, false, alarm)
      trip.prep = { preen: b.preen, look: b.look, nod: b.nod, open: b.open,
        stretch: b.stretch, gape: b.gape, crouch: b.crouch, alert: b.alert }
      b.blink = 0
      b.state = 'launch'
      return
    }
    const near = d < (night ? 7.4 : 10.5)
    const listening = (b.senses?.alarm ?? 0) > 0.22
    // Short watch bouts interrupt the long night roost; an audible
    // warning from a neighbor wakes the bird without echoing an alarm.
    const awake = near || listening || (night && age > 3 && age % b.bout < 1.4)
    b.sleep = night && !awake ? 1 : 0
    b.alert += ((awake ? 1 : 0) - b.alert) * dt * (awake ? 7 : 1.3)
    if (near) {
      b.targetLook = clamp(angle(b.yaw, heading(b, player)), -1.26, 1.26)
      b.targetNod = -0.15
      nextLook = t + 1.6
    } else if (awake) {
      b.targetLook = 0.81 * sin(t * 1.64)
      b.targetNod = -0.08
      nextLook = t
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
    b.blink = b.sleep ? 1 : smooth(0.995, 1, cos(1.83 * t))
    b.open = 0.58 * smooth(0.54, 0, age)
    b.crouch = 0.76 * sin(PI * clamp(age / 0.41))
    b.state = b.sleep ? 'rest' : awake ? 'watch' : b.preen > 0 ? 'preen'
      : b.stretch > 0 ? 'stretch' : 'perch'
  }

  // A pelican's spread primaries sweep well beyond the body. Look ahead
  // along the actual curve, including when skimming past a swimmer far
  // from either piling. Ease back down only after the wings have cleared.
  function clearPlayer(f, s, dt, player, altitude) {
    let target = altitude
    if (distance(b, player) < 18) {
      f.path.getPointAt(min(1, (s + f.speed) / f.length), lead)
      p.y = lead.y = altitude
      if (crossesPlayer(p, lead, player, 0, 1, 2.35, 1.6))
        target = (player.y ?? 1.62) + 1.6
    }
    if (clearance || target > altitude) {
      const previous = b.y ?? target
      clearance = max(0, clamp(target, previous - 1.8 * dt, previous + 4.2 * dt) - altitude)
    }
    b.y = altitude + clearance
    return smooth(0, 0.95, clearance)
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
    const initial = f.resume?.speed ?? 0
    const ramp = elapsed < accel ? elapsed ** 2 / (2 * accel) : elapsed - accel / 2
    const start = mix(ramp, elapsed, initial)
    const range = length - speed * start
    // Recheck right through the flare. A late refusal must leave from
    // the current position, not skip the remaining distance to the cap.
    if (!f.bypass && range < 39) {
      const direct = closing(player, to) || (startle && distance(startle, to) < 9)
      const tooHigh = left < 0.7 && clearance > 0
      if (direct || tooHigh || to.broken || b.senses?.crowding(to.x, to.top, to.z, 1.2) > 0.4) {
        if (direct) b.senses?.flush()
        b.events.passes++
        if (left < brake) {
          side = -f.side
          departFrom({ x: b.x, z: b.z, top: b.y - clearance }, player, t, true)
          const ratio = clamp(speed * left / (brake * trip.speed))
          trip.resume = { speed: ratio, yaw: b.yaw, pitch: b.pitch, air: b.air, open: b.open }
          trip.accel = 1.2
          trip.duration += trip.accel * (1 - ratio) / 2
          b.state = 'pass'
          return
        }
        f.bypass = true
        f.bypassAt = t
      }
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
    const launch = f.passing && !f.resume ? 0 : smooth(1.82, 0, elapsed)
    const takeoff = f.passing ? 1 : smooth(0, 0.47, elapsed)
    b.air = takeoff * (f.bypass ? 1 : smooth(0, 0.53, left))
    const curvature = angle(heading(trail, p), heading(p, lead)) / 2.5
    const thrust = accel ? mix(initial, 1, clamp(elapsed / accel)) : 1
    const velocity = speed * min(thrust, f.bypass ? 1 : max(0, left) / brake)
    const bank = clamp(-atan2(velocity ** 2 * curvature, 9.81), -0.51, 0.51)
    b.bank += (bank * smooth(0, 6, min(s, rem)) - b.bank) * min(1, dt * 5.7)
    const offshore = smooth(30, 98, min(s, rem))
    const pulse = sin(1.41 * t + f.offset + 0.5 * sin(0.27 * t))
    const rowing = max(launch, flare, smooth(0.16, 0.74, pulse) * offshore)
    b.open = 1 - 0.42 * smooth(0.25, 0, left) * (f.bypass ? 0 : 1)
    b.pitch = (-0.28 * launch - 0.34 * flare) * b.air + 0.063 * sin(0.47 * t) * offshore
    // Follow the actual incoming face, biased toward the water ahead.
    // Preserve clearance under a lowered primary during a bank or beat.
    const sea = offshore === 1 ? 0 : max(water.level(p.x, p.z, t), water.level(lead.x, lead.z, t))
    const skim = 0.62 + max(-0.08, sea) + 0.7 * abs(b.bank) + 0.32 * rowing
    const cruise = mix(skim, 4.6 + 1.64 * sin(0.22 * t + f.offset) + wind.x, offshore)
    const out = f.resume ? mix(from.top, 3.7, smooth(0, 1, elapsed))
      : f.passing ? 3.7 : from.top + 0.78 * smooth(0, 0.83, elapsed)
    // A late obstruction can appear after descent has begun. Ease back
    // up instead of snapping to the fly-through altitude.
    const arrival = f.bypass ? mix(to.top + 0.59, 3.7, smooth(0, 0.85, t - f.bypassAt))
      : to.top + 0.59 * smooth(0, 0.91, left)
    const altitude = mix(mix(cruise, out, smooth(19, 0, s)), arrival, smooth(22, 0, rem))
    const climb = clearPlayer(f, s, dt, player, altitude)
    b.pitch -= 0.2 * climb
    b.glide = 1 - max(rowing, climb)
    b.phase += dt * tau * (3.12 + 0.74 * launch) * (1 - b.glide)
    if (f.resume && elapsed < 0.6) {
      const u = smooth(0, 0.6, elapsed)
      b.yaw = f.resume.yaw + angle(f.resume.yaw, b.yaw) * u
      b.pitch = mix(f.resume.pitch, b.pitch, u)
      b.air = mix(f.resume.air, b.air, u)
      b.open = mix(f.resume.open, b.open, u)
    }
    b.crouch = b.preen = b.blink = 0
    b.stretch = b.gape = b.alert = 0
    b.look = 0.16 * sin(1.75 * t) * b.air
    if (t >= b.scanAt) {
      b.scanAt = t + 0.22
      b.cue = baitCue(b, t, hour, wind)
      // A dense, recent patch can shorten the next loafing stop. Gusts,
      // poor visibility and nightfall make a return trip less attractive.
      if (b.cue > 0.65) b.baitUntil = t + 46 * b.cue
    }
    b.search += (b.cue - b.search) * dt * 3
    b.nod = (0.23 * b.glide + 0.28 * b.search) * b.air
    b.state = f.bypass && rem < 39 ? 'pass' : left < 6 ? 'approach'
      : launch > 0 ? 'launch' : b.glide > 0.75 ? 'glide' : 'flap'
    if (left > 0) return
    side = -f.side
    if (f.bypass) {
      departFrom(to, player, t, true)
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
    b.bout = 14 + 3 * wind.x + abs(wind.y) * 2
    // Roost studies found more loafing around midday and higher activity
    // early and late. Only the shape of that pattern is used here.
    const midday = smooth(7, 12, hour) * smooth(18, 13, hour)
    const opportunity = isNight(hour) ? 0 : smooth(t, t + 30, b.baitUntil)
    depart = t + 13 + 2 * midday + rand() * (14 + 4 * midday) +
      6 * smooth(1.08, 1.3, wind.x) - 4 * opportunity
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
        yaw: -1.96, pitch: 0, bank: 0, steer: 0, lift: 0, inshore: true, sleep: 0,
        quietSince: t, scanAt: t, followUntil: -Infinity })
      seekLift(frigate, t, hour, wind, thermalRand)
      side = -1
      trip = crossing(caps[1] ?? landmark, opening ? landmark : chooseCap(null, player), side, rand, wind)
      trip.start = t + (opening ? 11.5 : trip.duration * (0.54 + 0.24 * rand())) - trip.duration
      last = t - tick
    }
    const night = isNight(hour)
    if (last + tick > t + 1e-7) return false
    while (last + tick <= t + 1e-7) {
      last += tick
      offshoreWind(last, wind)
      soar(frigate, last, tick, hour, wind, thermalRand, b)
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
