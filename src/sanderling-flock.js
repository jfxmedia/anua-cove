import { clamp, land, rng, smooth } from './coast.js'
import { initialHour, isNight } from './day.js'
import { angle } from './grackle-flight.js'
import { clearLine } from './grackle-sight.js'
import { highBeach } from './sanderling-shore.js'
import { strideLength } from './sanderling-gait.js'
import { crossBeach, flush } from './sanderling-flight.js'

const step = 1 / 60
const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const turn = (b, yaw, limit) => {
  b.yaw += clamp(angle(b.yaw, yaw), -limit, limit)
}

function resident(id) {
  const random = rng(14609 + 13121 * id)
  const tempo = random()
  return {
    id, species: 'sanderling', random, tempo, shy: random(), stridePhase: id * 0.371, travel: 0, speed: 0,
    x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: Math.PI, look: 0, glance: 0, alert: 0,
    searchAt: undefined, evading: false, screened: false, sightAt: -Infinity,
    flight: 0, bank: 0, arc: null, wingPhase: random() * 6.28, wet: 0, blink: 0,
    probe: 0, swallow: 0, deep: false, feed: null, nextPeck: 0, resume: 0,
    follow: Infinity, nextFlight: 0, callAt: -Infinity, findAt: -Infinity,
    state: 'watch', roost: null, edge: {}, ahead: {},
    comfort: rng(7409 + 2143 * id), restAt: Infinity, wakeAt: Infinity,
    balance: 0, sleep: 0, raised: 1,
    events: { pecks: 0, probes: 0, finds: 0, aborts: 0, flights: 0, retreats: 0 },
  }
}

function scan(b, t) {
  // Continue the quick head withdrawal even when a surge or launch
  // interrupts a strike before contact.
  if (!b.feed) {
    b.probe = Math.max(0, b.probe - 0.25)
    b.swallow = Math.max(0, b.swallow - 0.25)
  }
  if (t >= b.turnAt) {
    b.glance = (b.random() - 0.5) * (b.speed > 1 ? 0.32 : 1.68)
    b.turnAt = t + 0.24 + 0.84 * b.random()
  }
  b.look += (b.glance - b.look) * 0.31
  if (t > b.blinkAt + 0.1) b.blinkAt = t + 1.4 + 3.3 * b.random()
  b.blink = Math.max(0, 1 - Math.abs(t - b.blinkAt - 0.05) / 0.05)
}

// A small prey patch is accessible for only a few seconds after exposure.
// Everyone eats from the same patch. A successful strike can attract
// another bird, which still has to find its own prey.
function strike(b, flock, shore, t) {
  const f = b.feed
  const a = (t - f.start) / f.duration
  const x = b.x + 0.08 * Math.sin(b.yaw)
  const z = b.z + 0.08 * Math.cos(b.yaw)
  const at = shore.sample(x, z, b.ahead)
  if (!f.hit && (at.depth > 0.012 || at.hazard > z + 0.08 || !flock.clear(x, z))) return false
  b.probe = smooth(0, 0.36, a) * (1 - smooth(0.5, 0.83, a))
  if (!f.hit && a >= 0.38) {
    f.hit = true
    b.events[b.deep ? 'probes' : 'pecks']++
    const i = clamp(Math.floor((x - shore.left) / 0.3), 0, flock.picked.length - 1)
    const chance = (0.12 + 0.26 * at.fresh + (b.deep ? 0.14 : 0)) * smooth(0, 3, t - flock.picked[i])
    if (b.random() < chance) {
      flock.picked[i] = t
      b.findX = x
      b.findZ = z
      b.findAt = t
      b.events.finds++
      b.senses?.feed({ x, y: flock.bed(x, z), z })
      // A flock finding plenty on this visit can leave to digest sooner.
      if (!flock.goal && t + 12 < flock.moveAt) flock.moveAt -= 0.26
      f.found = true
    }
  }
  b.swallow = f.found ? smooth(0.67, 0.92, a) * (1 - smooth(1, 1.34, a)) : 0
  if (a >= (f.found ? 1.34 : 1)) {
    b.feed = null
    b.state = 'watch'
    b.nextPeck = t + (b.random() < 0.32 ? 0.09 : 0.32 + 0.65 * b.random())
  }
  return true
}

// Compare dry openings, favoring wind shelter in gusts and unobstructed
// views in calm weather. A flooded site is never a safe night roost.
// The first launch is immediate. Birds farther along the line take
// longer to respond. A disturbance buys the beach a longer quiet spell.
function changeBeach(flock, shore, player, t, first) {
  const { goal, birds, random } = flock
  const feedX = (shore.left + shore.right) / 2
  const occupied = Math.hypot(player.x - feedX, player.z) < 3.75
  const senses = (first ?? birds[0]).senses
  let next = null
  if (!goal || first || occupied) {
    let best = -Infinity
    for (const site of shore.roosts) {
      if (site === goal) continue
      const x = (site.left + site.right) / 2, z = (site.front + site.back) / 2
      const d = Math.hypot(player.x - x, player.z - site.front)
      if (d < 4.4 || shore.sample(x, z, flock.survey).depth > 0.004) continue
      const shelter = (site.shelter ?? 0) * ((senses?.wind ?? 0.5) * 3 - 0.9)
      const pressure = senses?.crowding(x, site.y ?? flock.bed(x, z), z, 1.8) ?? 0
      const merit = Math.min(7, d) + random() * 2 + shelter - pressure * 2
      if (merit > best) {
        best = merit
        next = site
      }
    }
  }
  flock.goal = next
  if (first) flock.avoidUntil = t + 34
  flock.moveAt = t + (first ? 34 : next ? 23 : 17) + random() * 18
  if (flock.dark) flock.moveAt += next ? 24 : -6
  if (next) flock.moveAt += 8 * smooth(0.55, 1, senses?.wind ?? 0)
  const leader = first ?? birds[Math.floor(random() * birds.length)]
  for (const b of birds) {
    b.follow = b.roost === next ? Infinity : b === leader ? t
      : t + 0.075 + 0.083 * gap(b, leader) + random() * (first ? 0.18 : 0.56)
  }
}

function rest(b, player, t, watching) {
  b.state = 'rest'
  b.vx = b.vz = b.speed = 0
  // Lower the other foot before pivoting toward a disturbance.
  if (t < b.resume || b.balance > 0.05) return
  if (t >= b.searchAt) {
    b.facing = Math.PI + (b.random() - 0.5) * 2.8
    b.searchAt = t + 1.5 + b.random() * 4
  }
  const yaw = watching ? Math.atan2(player.x - b.x, player.z - b.z) : b.facing
  turn(b, yaw, step * 5)
}

// Each bird transfers weight before pulling a foot up. A snooze is a
// second, shorter gesture nested inside that stance. Let the rush of
// water, an approaching walker or a neighbor's departure break either.
function settlePosture(b, flock, t) {
  const quiet = b.roost && !b.arc && b.alert < 0.19 && b.roost === flock.goal &&
    t > b.resume && t < flock.moveAt - 0.85
  if (!quiet || t >= b.wakeAt) b.restAt = b.wakeAt = Infinity
  if (quiet && b.restAt === Infinity && b.balance === 0) {
    b.restAt = t + 1.1 + 3.6 * b.comfort()
    b.wakeAt = b.restAt + 4.8 + (flock.dark ? 13 : 7) * b.comfort()
    b.raised = b.comfort() < 0.5 ? -1 : 1
    b.doze = b.comfort() < (flock.dark ? 0.84 : 0.44)
  }
  const standing = t >= b.restAt
  // Keep a head up. Watchfulness passes between neighbors as birds
  // finish their own rest bouts, without assigning a permanent lookout.
  const dozing = standing && b.doze && t >= b.restAt + 1.1 && t < b.wakeAt - 1 &&
    (b.sleep > 0 || flock.birds.some(q => q !== b && q.roost === b.roost && q.sleep === 0 && !q.arc))
  const speed = quiet ? 1.45 : 6.5
  b.balance = clamp(b.balance + step * (standing ? 1.28 : -speed))
  b.sleep = clamp(b.sleep + step * (dozing ? 1.25 : -speed))
}

// Probe the destination before committing the whole flock to crossing
// the point. On a rising sheet wait for the next opening in the surf.
function openStrip(shore, survey) {
  let openings = 0
  for (let i = 0; i < 5; i++) {
    const x = shore.left + (i + 0.5) * (shore.right - shore.left) / 5
    const s = shore.sample(x, 0, survey)
    if (s.hazard < highBeach - 0.65 && s.incoming < 0.4 && ++openings >= 2) return true
  }
  return false
}

// Near neighbors influence direction, spacing and patch choice. Steering
// is calculated from one snapshot before any ground bird takes a step.
function steer(b, flock, shore, player, t) {
  const { left, right } = shore
  const s = shore.sample(b.x, b.z, b.edge)
  const px = b.x - player.x, pz = b.z - player.z
  const d = Math.max(0.001, Math.hypot(px, pz))
  const closing = clamp(((player.vx || 0) * px + (player.vz || 0) * pz) / d, 0, 3)
  // Nearby footsteps still carry around a stone. Beyond that, stagger
  // occasional sight checks and don't react to a walker hidden by the tor.
  if (d > 1.7 && d < 7.3 && t >= b.sightAt && flock.habitat.surface && Number.isFinite(player.y)) {
    b.screened = !clearLine(flock.habitat, { x: b.x, y: b.y + 0.13, z: b.z }, player, t)
    b.sightAt = t + 0.14 + 0.06 * b.tempo
  }
  const alarm = b.senses?.alarm ?? 0
  const notice = (!b.screened && b.sleep < 0.6) || d < 2.3 + 0.55 * closing
  const unease = notice ? 1 - smooth(2.65, 4.1 + b.shy * 0.49 + closing * 0.88, d) : 0
  const wet = s.depth
  const margin = b.z - s.hazard
  // Keep running until clear of the lip. A millimetre of jitter at the
  // trigger distance should not provoke another turn on the next step.
  const risk = wet > 0.012 || (!b.roost && margin < (b.evading ? 0.15 : 0.05) + 0.19 * s.incoming)
  if (risk && !b.evading) b.events.retreats++
  b.evading = risk
  const startled = notice && d < 2.55 + 0.89 * closing + b.shy * 0.55
  const flood = wet > 0.055 && (b.roost || s.incoming > 0.1)
  const leader = shore.roosts && b.roost === flock.goal && (startled || (flood && b.roost)) && t >= b.nextFlight
  if (leader) changeBeach(flock, shore, player, t, b)
  const copied = b.follow <= t
  b.alert = Math.max(unease, alarm, risk ? 0.75 : 0, b.alert - step * 0.93)
  b.wet = clamp(b.wet + step * (wet > 0.006 ? 0.91 : -0.048), 0, 0.68)
  const leaving = b.roost !== flock.goal
  if ((copied || (startled && (!leaving || d < 1.6)) || flood) && b.nextFlight <= t) {
    if (flush(b, flock, shore, player, t, copied)) {
      if (startled && (leader || !copied)) b.senses?.flush()
      return
    }
    b.nextFlight = t + 0.25
  }
  if (b.roost) return rest(b, player, t, unease > 0.42)
  let sx = 0, sz = 0, lead = 0, nearby = 0, attraction = 0, pressure = 0
  for (const q of flock.birds) {
    if (b === q) continue
    if (q.arc) {
      const dx = b.x - q.arc.x, dz = b.z - q.arc.z
      const distance = Math.max(0.001, Math.hypot(dx, dz))
      const avoid = 1 - smooth(0.26, 0.56, distance)
      sx += 1.6 * avoid * dx / distance
      sz += 1.45 * avoid * dz / distance
      pressure = Math.max(pressure, avoid)
      continue
    }
    const r = Math.max(gap(b, q), 0.001)
    const dx = q.x - b.x, dz = q.z - b.z
    const avoid = 1 - smooth(0.24, 0.62, r)
    pressure = Math.max(pressure, avoid)
    sx -= 1.6 * avoid * dx / r
    sz -= 1.45 * avoid * dz / r
    if (r < 1.65) {
      lead += q.lastVx
      nearby++
      if (q.fleeing && margin < 0.4)
        sz += 0.24 * q.lastVz * (1 - r / 1.65)
    }
    if (r > 1.1) sx += 0.09 * dx
    if (!b.senses && t - q.findAt < 1.8 && r < 1.5 && Math.abs(q.findZ - s.edge) < 0.42)
      attraction += (q.findX - b.x) * 0.52
  }
  // A known find farther along the exposed strand can redirect a search,
  // but don't turn back into surf or crowd the bird that found the patch.
  const patch = b.senses?.food
  if (patch && !risk && Math.abs(patch.z - s.edge) < 0.55 && Math.abs(patch.x - b.x) > 0.65)
    attraction += clamp(patch.x - b.x, -1, 1) * 0.32 * patch.strength
  for (const other of flock.grackles) {
    const q = other.position
    if (Math.abs(q.y - b.y) > 0.38) continue
    const r = Math.max(gap(b, q), 0.001)
    const avoid = 1 - smooth(0.3, 0.77, r)
    pressure = Math.max(pressure, avoid)
    sx += avoid * 1.9 * (b.x - q.x) / r
    sz += avoid * 1.9 * (b.z - q.z) / r
  }
  if (b.feed) {
    if (!risk && alarm < 0.36 && unease < 0.32 && pressure < 0.86 && strike(b, flock, shore, t)) return
    if (!b.feed.hit) b.events.aborts++
    b.feed = null
    b.nextPeck = t + 0.21 + b.random() * 0.38
  }
  // A row of six equally spaced runners looks mechanical. Each makes a
  // short independent search, with an occasional sideways run to rejoin.
  if (t >= b.searchAt) {
    b.side = (b.random() - 0.5) * 0.98
    b.standoff = 0.09 + b.random() * 0.25
    b.searchAt = t + 0.42 + b.random() * 1.95
  }
  const zone = b.z - s.edge
  const feedable = zone > 0.036 && zone < 0.46 && (s.fresh > 0.05 || zone < 0.16)
  if (!risk && feedable && wet < 0.006 && s.incoming < 0.25 && alarm < 0.26 && unease < 0.18 &&
      pressure < 0.62 && t > b.resume && t >= b.nextPeck && b.speed < 0.67) {
    // Probe down the beach or obliquely along the exposed strip. Check
    // the actual bill target again at contact, even in the same bout.
    const target = Math.PI + clamp(b.side * 2.6, -1.23, 1.23)
    turn(b, target, step * 19)
    b.vx = b.vz = b.speed = 0
    b.state = 'watch'
    if (Math.abs(angle(b.yaw, target)) < 0.15) {
      b.deep = b.random() < 0.1 + 0.17 * s.fresh
      b.feed = { start: t, duration: (b.deep ? 0.41 : 0.26) + 0.11 * b.random() }
      b.state = b.deep ? 'probe' : 'peck'
    }
    return
  }
  let dx = b.side + sx + attraction + (nearby ? 0.37 * lead / nearby : 0)
  dx += 0.75 * ((1 - smooth(left, left + 0.48, b.x)) - smooth(right - 0.48, right, b.x))
  let dz = 0
  if (risk) {
    b.state = 'retreat'
    dz = Math.max(0.7 + s.incoming, -margin * 4 + 0.56, wet * 65) + Math.max(0, sz)
    dx *= 0.75
  } else if (t < b.resume || alarm > 0.45 || unease > 0.45) {
    b.state = 'watch'
    dx = sx
    dz = sz
  } else {
    const target = s.hazard + b.standoff + 0.24 * s.incoming
    dz = clamp((target - b.z) * 3.7 + Math.min(0, s.speed) * 0.55 - 0.13 * s.retreat, -1.7, 1.72) + sz
    b.state = dz < -0.27 ? 'follow' : dz > 0.38 && s.incoming > 0.1 ? 'retreat' : 'search'
  }
  dx += unease * 1.95 * px / d
  dz += unease * 1.95 * (risk ? Math.max(0, pz) : pz) / d
  // A walker up the beach must not herd a bird into a breaking wave.
  if (!risk && margin < 0.21) dz = Math.max(dz, -Math.max(0, margin) * 3.5)
  if (wet > 0.018) dz = Math.max(dz, 1.45)
  const targetSpeed = Math.hypot(dx, dz)
  const pace = Math.min(risk || unease > 0.5 ? 2.35 : 1.43 + b.tempo * 0.33, targetSpeed)
  if (pace > 0.065) turn(b, Math.atan2(dx, dz), step * (risk ? 28 : 17))
  // Slow the feet through reversals, before accelerating along the new heading.
  const facing = Math.max(0, (Math.sin(b.yaw) * dx + Math.cos(b.yaw) * dz) / (targetSpeed || 1))
  b.speed = clamp(pace > 0.065 ? pace * facing : 0,
    Math.max(0, b.speed - step * 18), b.speed + step * (risk ? 14 : 8))
  b.vx = Math.sin(b.yaw) * b.speed
  b.vz = Math.cos(b.yaw) * b.speed
}

function walk(b, flock, shore) {
  if (b.speed <= 0) return
  const x = clamp(b.x + step * b.vx, shore.left, shore.right)
  const z = clamp(b.z + step * b.vz, -2.8, highBeach)
  const y = flock.bed(x, z)
  let blocked = !flock.clear(x, z, y)
  for (const q of flock.birds) {
    if (q === b || q.flight > 0.25) continue
    const d = Math.hypot(x - q.x, z - q.z)
    if (d < 0.23 && d < gap(b, q)) blocked = true
  }
  if (blocked) {
    b.vx = b.vz = b.speed = 0
    b.searchAt = 0
    return
  }
  const length = Math.hypot(x - b.x, z - b.z)
  b.vx = (x - b.x) / step
  b.vz = (z - b.z) / step
  b.speed = length / step
  b.travel += length
  b.stridePhase += length / strideLength(b.speed)
  b.x = x
  b.z = z
  b.y = y
}

export function sanderlingFlock(shore, habitat = {}, grackles = []) {
  const bed = habitat.bed ?? land
  const birds = []
  const survey = {}
  const picked = new Float64Array(Math.ceil((shore.right - shore.left) / 0.3))
  const clear = (x, z, y = bed(x, z)) => (!habitat.surface || habitat.surface(x, z) <= y + 0.012)
    && !habitat.blocked?.(x, y + 0.08, z)
  const flock = {
    birds, bed, clear, habitat, survey, surface: habitat.surface ?? bed, grackles, picked, reset, advance,
    get active() { return last !== null },
  }
  let last, carry

  function reset() {
    last = null
    carry = 0
    flock.goal = null
    flock.avoidUntil = -Infinity
    flock.random = rng(5384)
    shore.reset()
    picked.fill(-Infinity)
    // Keep the island's sensory bindings through a sleeping basin or seek.
    for (let i = 0; i < 6; i++) {
      if (!birds[i]) birds[i] = resident(i)
      else Object.assign(birds[i], resident(i))
    }
  }
  function settle(t, player) {
    flock.moveAt = t + 17 + flock.random() * 18
    if (shore.roosts && (flock.dark || Math.hypot(player.x - (shore.left + shore.right) / 2, player.z) < 4.45))
      changeBeach(flock, shore, player, t)
    const roost = flock.goal
    const { left, right } = roost ?? shore
    const width = right - left
    for (const b of birds) {
      b.roost = roost
      b.follow = Infinity
      const home = left + width * (b.id + 0.58 + b.random() * 0.37) / 6.4
      const buffer = 0.17 + b.random() * 0.48
      let found = false
      // A returning player, stone or a high wave may occupy the usual
      // strip. Try nearby beach first, then fan out along the whole shore.
      for (let j = 0; j < 28 && !found; j++) {
        b.x = j ? left + (home - left + width * j * 0.618) % width : home
        const limit = roost?.back ?? highBeach
        const z = roost ? roost.front + buffer : clamp(shore.sample(b.x, 0, b.edge).hazard + buffer, -2.8, limit)
        for (let k = 0; k < 14; k++) {
          b.z = Math.min(z + 0.11 * k, limit)
          if (gap(b, player) > 1.36 && shore.sample(b.x, b.z, b.edge).depth < 0.004 &&
              clear(b.x, b.z) && !grackles.some(q => gap(b, q.position) < 0.48) &&
              !birds.some(q => q.id < b.id && gap(b, q) < 0.39)) {
            found = true
            break
          }
          if (b.z === limit) break
        }
      }
      if (!found) return false
      b.y = bed(b.x, b.z)
      b.yaw += b.random() * 1.7 - 0.85
      b.turnAt = b.searchAt = t
      b.blinkAt = t + 0.5 + 3 * b.random()
      b.nextPeck = t + b.random() * 0.75
    }
    return true
  }
  function advance(t, player, hour = initialHour) {
    if (last !== null && (t < last - 1e-8 || t - last > 1)) reset()
    if (t === last) return false
    if (!shore.update(t)) {
      if (last !== null) reset()
      return false
    }
    const dark = isNight(hour)
    if (dark !== flock.dark && last !== null) {
      if (dark && !flock.goal) flock.moveAt = Math.min(flock.moveAt, t + 4)
      if (!dark && flock.goal) flock.moveAt = Math.min(flock.moveAt, Math.max(t + 11, flock.avoidUntil))
    }
    flock.dark = dark
    if (last !== null) carry += t - last
    else if (!settle(t, player)) {
      reset()
      return false
    }
    last = t
    while (carry + 1e-9 >= step) {
      carry -= step
      const time = t - carry
      if (shore.roosts && time >= flock.moveAt) {
        if (flock.goal && !openStrip(shore, survey)) flock.moveAt = time + 0.55
        else changeBeach(flock, shore, player, time)
      }
      for (const b of birds) {
        b.lastVx = b.vx
        b.lastVz = b.vz
        b.fleeing = b.vz > 0.85 && b.state === 'retreat'
      }
      for (const b of birds) {
        scan(b, time)
        if (!b.arc) steer(b, flock, shore, player, time)
        if (b.roost || b.balance > 0) settlePosture(b, flock, time)
      }
      for (const b of birds) {
        if (b.arc) crossBeach(b, flock, shore, player, time, step)
        else walk(b, flock, shore)
      }
    }
    return true
  }
  reset()
  return flock
}
