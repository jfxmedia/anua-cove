import { smooth } from './coast.js'

// A startle is audible; discovering a feeding site requires watching the
// forager. The distinction draws on https://pubmed.ncbi.nlm.nih.gov/29787637/
// and https://pmc.ncbi.nlm.nih.gov/articles/PMC4938043/ . Neither measures
// these island populations. Ranges, recognition and decay are game tuning.
function mark(event, point) {
  event.x = point.x
  event.y = point.y
  event.z = point.z
  event.pending = true
}

function distance2(a, b) {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2
}

function witness(observer, point, time, visible) {
  const { bird, senses } = observer
  if (bird.sleep > 0.55 || bird.state === 'sleep' || bird.blink > 0.85) return
  const d2 = distance2(observer, point)
  const range = (2 + 11 * senses.daylight) * (1 - 0.48 * senses.mist)
  if (d2 >= range * range) return
  // Lateral vision, with a narrow blind spot behind the head.
  const yaw = (bird.yaw ?? 0) + (bird.headYaw ?? bird.look ?? 0)
  const dx = point.x - observer.x, dz = point.z - observer.z
  if (dx * Math.sin(yaw) + dz * Math.cos(yaw) < -0.95 * Math.hypot(dx, dz)) return
  if (!visible(observer, point, time)) return
  remember(observer, point, 0.8 * (1 - d2 / (range * range)))
}

// Keep a few places, not a track of the animal that made a bird flush.
// A listener localizes the sound only roughly. Its own experience lasts
// longer. Repeated calls in the same patch refresh one trace.
function caution(o, point, strength, direct) {
  const places = o.places
  const x = direct ? point.x : 2 * Math.round(point.x / 2)
  const y = direct ? point.y : Math.round(point.y)
  const z = direct ? point.z : 2 * Math.round(point.z / 2)
  if (!direct && strength >= o.senses.alarm) {
    Object.assign(o.direction, { x, y, z })
    o.senses.warning = o.direction
    o.attention = 0.25 + 0.58 * strength
  }
  if (!direct) strength *= 0.72
  let slot = places[0]
  for (const place of places) {
    if (place.strength && distance2(place, point) < 2.5 ** 2) {
      slot = place
      break
    }
    if (place.strength < slot.strength) slot = place
  }
  if (slot.strength <= strength)
    Object.assign(slot, { x, y, z, strength, fade: direct ? 1 / 35 : 1 / 22 })
}

function exposure(places, x, y, z) {
  let risk = 0
  for (const p of places) {
    if (p.strength <= risk) continue
    // A high branch above a disturbed patch remains a viable refuge.
    const d2 = (x - p.x) ** 2 + (z - p.z) ** 2 + 2.25 * (y - p.y) ** 2
    if (d2 < 36) risk = Math.max(risk, p.strength * (1 - d2 / 36) ** 2)
  }
  return risk
}

function remember(observer, point, strength) {
  // Actually seeing a bird feeding safely there provides counterevidence.
  for (const place of observer.places) {
    if (place.strength && distance2(point, place) < 2.5 ** 2)
      place.strength *= 1 - 0.6 * strength
  }
  const { senses, memory } = observer
  if (senses.food && strength < memory.strength) return
  memory.x = point.x
  memory.y = point.y
  memory.z = point.z
  memory.strength = strength
  senses.food = memory
}

function forget(o) {
  o.active = o.startle.pending = o.meal.pending = false
  o.senses.alarm = 0
  o.senses.warning = null
  o.attention = 0
  for (const place of o.places) place.strength = 0
  o.senses.food = null
  o.quietUntil = -Infinity
}

// Groups keep their own locomotion, hunger, local safety tests and sleep.
// Latch direct events during those steps, then present the same snapshot
// to every group on the next perception tick. No global player position,
// no forwarded alarms, no renderer visibility or audio dependencies.
export function birdSenses(groups, u, visible) {
  let last = null, tick = -Infinity
  const residents = []
  for (const [name, group] of Object.entries(groups)) {
    for (const bird of group.birds) {
      const o = { bird, group, species: bird.species ?? name, startle: {}, meal: {}, memory: {} }
      o.places = Array.from({ length: 3 }, () => ({ strength: 0, fade: 0 }))
      o.direction = {}
      o.senses = {
        wind: 0.5, daylight: 1, mist: 0, overcast: 0,
        risk: (x, y, z) => exposure(o.places, x, y, z),
        flush() {
          if (last === null || last < o.quietUntil) return
          mark(o.startle, bird.position ?? bird)
          o.quietUntil = last + 1.5
        },
        feed(point = bird.position ?? bird) {
          mark(o.meal, point)
        },
        // Occupancy is a soft preference, never a replacement for the
        // final moving-perch and reserved-approach collision checks.
        crowding(x, y, z, radius = 1) {
          if (!o.active || !(radius > 0)) return 0
          const reach = (6 + 21 * o.senses.daylight) * (1 - 0.4 * o.senses.mist)
          if ((o.x - x) ** 2 + (o.y - y) ** 2 + (o.z - z) ** 2 > reach * reach) return 0
          let nearest = radius * radius
          for (const other of residents) {
            if (other === o || !other.active) continue
            const d2 = (other.x - x) ** 2 + (other.y - y) ** 2 + (other.z - z) ** 2
            if (d2 < nearest) nearest = d2
          }
          return 1 - nearest / (radius * radius)
        },
      }
      // Keep methods and shared references out of pose and save copies.
      Object.defineProperty(bird, 'senses', { value: o.senses, configurable: true })
      forget(o)
      residents.push(o)
    }
  }

  function reset() {
    for (const o of residents) forget(o)
    last = null
    tick = -Infinity
  }

  function step(t) {
    if (last !== null && (t < last - 1e-7 || t - last > 1)) reset()
    last = t
    const now = Math.floor(t * 10 + 1e-7)
    if (tick === now) return
    const elapsed = Number.isFinite(tick) ? (now - tick) / 10 : 0
    tick = now
    const weather = u.forestWeather.value
    const daylight = smooth(-0.06, 0.22, u.solar.value.y)
    for (const o of residents) {
      const { bird, senses } = o
      senses.wind = weather.z
      senses.mist = weather.y
      senses.overcast = weather.w
      senses.daylight = daylight
      const p = bird.position ?? bird
      if (o.group.active === false || bird.active === false || !Number.isFinite(p.x + p.y + p.z)) {
        forget(o)
        continue
      }
      o.active = true
      o.x = p.x
      o.y = p.y
      o.z = p.z
      senses.alarm = Math.max(0, senses.alarm - elapsed / 3)
      o.attention -= elapsed
      if (o.attention <= 0) senses.warning = null
      for (const place of o.places) {
        if (place.strength) place.strength = Math.max(0, place.strength - elapsed * place.fade)
      }
      if (senses.food) {
        senses.food.strength -= elapsed / 16
        if (senses.food.strength <= 0) senses.food = null
      }
    }
    // Only an actual event scans the small resident list. No pairwise
    // visibility queries on ordinary frames, and no per-tick allocations.
    const hearing = 18 - 5 * weather.z
    for (const source of residents) {
      const { startle, meal } = source
      if (!startle.pending && !meal.pending) continue
      if (startle.pending) caution(source, startle, 1, true)
      for (const o of residents) {
        if (!o.active || o === source) continue
        const same = o.species === source.species
        if (startle.pending) {
          const gain = (same ? 1 : 0.62) * (1 - distance2(o, startle) / (hearing * hearing))
          if (gain > 0.14 && o.bird.state !== 'sleep' && !(o.bird.sleep > 0.55))
            caution(o, startle, gain, false)
          o.senses.alarm = Math.max(o.senses.alarm, gain)
        }
        if (meal.pending && same) witness(o, meal, t, visible)
      }
      if (meal.pending) remember(source, meal, 1)
      startle.pending = meal.pending = false
    }
  }
  return { reset, step }
}
