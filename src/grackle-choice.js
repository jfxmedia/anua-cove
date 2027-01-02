import { clamp, smooth } from './coast.js'
import { distance, heading, supportAt } from './grackle-flight.js'
import { streamBanks } from './grackle-stream.js'
import { socialScore } from './grackle-social.js'
import { nearestPass, landingRoom } from './grackle-day.js'

// The substrate stores a small unrendered supply of invertebrates/seeds.
// The bird knows only its prior and the results of its own probes. The
// actual supply recovers faster than good feeding places are forgotten.
function potential(p) {
  return clamp(0.25 + (p.shade ?? 0) * 0.22 + (p.radius ?? 0.8) * 0.18)
}

// A miss can prompt a slower sideways push with the bill. A bird that
// saw another expose food can try the same technique nearby. The memory
// is local and expires, even if the other bird stays at the patch.
export function prySide(b, t) {
  if (b.alarm > 0.1 || b.day.roost) return 0
  const s = b.social
  if (s?.pry && t - s.fedAt < 14 && distance(b.position, s.food) < 1.8) return s.pry
  const previous = b.food.get(b.patch)
  if (!previous || t - previous.time > 12) return 0
  if (previous.hit) return previous.pry && b.handling() < 0.65 ? previous.pry : 0
  if (b.handling() > 0.52 + 0.32 * (b.patch.shade ?? 0)) return 0
  return previous.pry ? -previous.pry : b.handling() > 0.5 ? 1 : -1
}

export function probe(b, t) {
  const p = b.patch
  const prior = potential(p)
  const previous = (b.stock ?? b.food).get(p)
  const stock = previous ? 1 - (1 - previous.stock) * Math.exp((previous.time - t) / 42) : 1
  // Extra handling can expose prey in sheltered litter. A depleted
  // patch still has to recover, whoever was responsible for the find.
  const hit = b.search() < (prior + (b.pry ? 0.14 * (p.shade ?? 0) : 0)) * stock ? 1 : 0
  const learned = expectation(b, p, t)
  const quality = learned + 0.19 * (hit - learned)
  const update = { stock: Math.max(0, stock - 0.37 * hit), time: t }
  b.food.set(p, { ...update, quality, hit, pry: b.pry })
  b.stock?.set(p, update)
  if (hit) {
    b.hunger = Math.max(0, b.hunger - 0.085)
    b.events.finds++
    b.senses?.feed()
    b.effort = Math.max(0, b.effort - 1.65)
  } else b.effort += 1
  return hit
}

function expectation(b, p, t) {
  const prior = potential(p)
  const memory = b.food.get(p)
  return memory ? prior + (memory.quality - prior) * Math.exp((memory.time - t) / 190) : prior
}

// A short search is worthwhile after a find. Dry probes and exposure tip
// the balance towards leaving. The opening gets one visible feeding bout.
export function givingUp(b, t) {
  const yieldEstimate = expectation(b, b.patch, t)
  const exposure = b.day.shade * (1 - (b.patch.shade ?? 0))
  return b.effort > 5.5 + 8 * yieldEstimate + 2 * b.hunger - 3.5 * exposure - 4 * b.day.dusk
}

function groundSite(b, p, player, t, caution) {
  for (let i = 0; i < 4; i++) {
    const a = b.routes() * Math.PI * 2,
      r = Math.sqrt(b.routes()) * p.radius
    const x = p.x + Math.sin(a) * r,
      z = p.z + Math.cos(a) * r
    const y = b.habitat.bed(x, z)
    if (!b.ground(x, z, t, y)) continue
    if (landingRoom(b, { x, y, z }, player, 2, 0.6 + 1.4 * caution) < 0) continue
    if (y < 0.18 || !b.habitat.clearGround(x + 0.09, z) || !b.habitat.clearGround(x - 0.09, z)) continue
    return { x, y, z, type: 'sand', patch: p }
  }
}

// A crown can give shade without breaking the sightline. Test the
// approaching animal's view of the bird's breast through the live leaves.
export function screened(habitat, site, visitor, t) {
  if (!habitat.canopy?.occluded || visitor.y == null || distance(site, visitor) > 24) return false
  return habitat.canopy.occluded(visitor, { x: site.x, y: site.y + 0.1, z: site.z }, t)
}

// The bird can revisit an opening after the wind or its own point of
// view changes. Recheck a remembered rib just like any other destination.
function* knownSites(b, t) {
  yield* b.habitat.perches
  if (b.grips) for (const [site, seen] of b.grips)
    if (t - seen < 90) yield site
}

// Compare different uses of the same landscape on one scale. A familiar
// feeding patch can still be a poor choice if the walker just flushed it.
export function destinations(b, player, t, reason) {
  const { roost, shade, dusk, dawn } = b.day
  // A gust favors shelter and a steady grip, even at the night roost.
  const gust = smooth(0.5, 0.95, b.senses?.wind ?? 0)
  const panic = reason === 'escape' || reason === 'divert'
  const caution = panic ? 1 : Math.max(b.alarm, 1 - smooth(9, 36, t - b.lastScare))
  const survey = (1 - smooth(3.8, 8.8, b.offGround)) * (1 - 0.48 * smooth(0.74, 1, b.hunger))
  const options = new Map()
  const from = b.position
  // Search the next short leg rather than scoring every tree across
  // the island. Allow a longer trip only where palms are scarce at dusk.
  let reach = 20
  if (roost) {
    let closest = Infinity
    for (const p of b.habitat.perches) {
      if (p.type === 'palm' && p.crown !== b.site?.crown)
        closest = Math.min(closest, distance(from, p))
    }
    if (Number.isFinite(closest)) reach = Math.max(reach, closest + 8)
  }
  function offer(site, goal, value) {
    const key = site.crown ?? site
    const crowd = b.senses?.crowding(site.x, site.y, site.z, 0.9) ?? 0
    if (crowd > 0.5) return
    const danger = b.senses?.risk?.(site.x, site.y, site.z) ?? 0
    value += socialScore(b, site, t) - 2 * crowd - (panic ? 5 : 3.6) * danger
    // Dense crowns don't get more lottery tickets. Rank the best foothold
    // under each crown, with a small seeded variation between alternatives.
    if (value > (options.get(key)?.value ?? -Infinity)) options.set(key, { site, goal, value })
  }
  function cost(site) {
    const d = distance(from, site)
    const room = b.habitat.range ? landingRoom(b, site, player, 1.5) : Infinity
    const away = Math.min(14, nearestPass(site, player, 1.5))
    const travel = (panic ? 0.042 : 0.083) * d + 0.043 * Math.max(0, site.y - from.y)
    const risk =
      b.scare && site.type !== 'palm'
        ? 4 * (1 - smooth(1, 6, distance(site, b.scare))) * (1 - smooth(4, 39, t - b.lastScare))
        : 0
    const intercept = site.y < 3 || from.y < 3 ? crossesPlayer(from, site.x, site.z, player) : false
    // Open ground near the forest boundary offers a better view while
    // feeding. Give up some visibility for shelter in the heat.
    const cover = site.patch?.shade ?? site.shade ?? 0
    const exposure = roost ? 0 : cover * (1.04 - 1.5 * shade) * (1 - caution)
    return (
      1.3 * (1 - smooth(0, 4, room)) +
      travel +
      exposure +
      gust * (1 - cover) * (0.9 + 0.025 * d) +
      risk +
      (intercept ? 4 : 0) -
      caution * 0.22 * away
    )
  }
  for (const site of knownSites(b, t)) {
    const high = site.type === 'palm'
    const sameTree = site.crown && site.crown === b.site?.crown
    if (site === b.site || (roost && !high)) continue
    // Only shift within a palm to escape a local disturbance. A calm
    // resident needs no incentive to keep circling the same crown.
    if (sameTree && (!high || (b.senses?.risk?.(from.x, from.y, from.z) ?? 0) < 0.34)) continue
    const d = distance(from, site)
    if (d < 1.2 || d > reach) continue
    if (
      b.habitat.range
        ? landingRoom(b, site, player, 2, 0.35 + 1.05 * caution) < 0
        : !high && nearestPass(site, player, 1.6) < (panic ? 3.2 : 2.3)
    )
      continue
    if (reason === 'divert' && (!high || Math.cos(heading(from, site) - b.yaw) < -0.45)) continue
    // Predict the slope and speed of the wind-bent rib at arrival.
    const eta = t + 0.35 + Math.max(d / 8, Math.abs(site.y - from.y) / 4)
    const q = supportAt(site, eta)
    if (b.level(q.x, q.z, t) > q.y - 0.04 || b.habitat.blocked?.(q.x, q.y + 0.09, q.z)) continue
    let sway = 0
    if (site.sample) {
      const next = site.sample(eta + 0.1)
      sway = 10 * Math.hypot(q.x - next.x, q.y - next.y, q.z - next.z)
      if (Math.abs(q.slope) > 0.78) continue
    }
    if (b.habitat.canopy && b.habitat.canopy.clearance(q.x, q.y + 0.09, q.z, eta, site) < 0.066) continue
    if (sameTree && (b.senses.risk(q.x, q.y, q.z) > 0.14 || d < 2.4)) continue
    const cover = site.shade ?? 0
    const recent = 1 - smooth(3, 27, t - (b.visits.get(site) ?? -100))
    const familiar = site.crown && !sameTree ? 1 - smooth(0, 34, t - (b.crowns.get(site.crown) ?? -100)) : 0
    const glimpse = b.grips?.get(site)
    const confidence = glimpse == null ? 0 : 0.72 * (1 - smooth(2, 30, t - glimpse))
    const penalty =
      cost(site) + 1.75 * recent + 3.4 * familiar + sway * (1 + 3 * gust) +
      0.38 * Math.abs(q.slope ?? 0) - confidence
    if (roost) {
      offer(site, 'roost', 3 * cover + 0.14 * q.y + (site === b.roost ? 5 : 0) - penalty)
      continue
    }
    if (panic) {
      const safety = high ? 4.9 : site.type === 'rock' ? 3.5 : 2.3
      const hidden = b.seesPlayer && screened(b.habitat, q, player, eta)
      offer(site, 'escape', safety + 0.22 * Math.min(3, q.y) + 1.4 * cover + (hidden ? 2.4 : 0) - penalty)
      continue
    }
    const watch = high
      ? 1.25 + 4.85 * survey + 3 * caution + 2.8 * dusk
      : site.type === 'rock'
        ? 2.95 + caution
        : 1.6
    const drying = reason === 'dry' && b.wet > 0.2 && (high || cover > 0.38)
    const refuge = drying ? 5 : shade * (cover * 2.45 + (high ? 0.85 : 0))
    // A ripe cluster is a lure when seen or remembered. A fruit taken
    // by another bird out of view cannot change the remembered state.
    const crop = b.crop?.get(site)
    const recentView = crop && t - crop.time < 65
    const ripe = b.habitat.canopy ? recentView && crop.ripe : b.ripe(site, t)
    // A hungry resident can investigate a familiar fruiting tree even
    // when the state of the crop is unknown behind a screen of leaves.
    const fruit = ripe
      ? 2.8 + 5.15 * b.hunger - 2 * survey - 3 * caution
      : site.fruit && !recentView
        ? 1.9 + 4.2 * b.hunger - 1.4 * survey - 3 * caution
        : 0
    const goal = fruit > watch ? 'fruit' : refuge > 1 ? 'rest' : 'watch'
    offer(site, goal, Math.max(watch, fruit) + refuge - penalty)
  }
  if (reason === 'move') {
    for (const site of streamBanks(b, player, t)) {
      if (distance(site, from) < 0.65) continue
      const need = site.edge.bath ? b.bathNeed : b.thirst
      offer(site, site.edge.bath ? 'bathe' : 'drink', 5.7 + 4 * need - cost(site))
    }
  }
  if (!roost && reason !== 'divert') {
    if (b.habitat.patches?.length) {
      for (const p of b.habitat.patches) {
        const d = distance(from, p)
        if (d < 1.5 || d > reach || (p === b.patch && !b.site)) continue
        const recent = 1 - smooth(6, 78, t - (b.patches.get(p) ?? -100))
        const food = expectation(b, p, t)
        const value =
          2.05 +
          food * (2 + 3 * b.hunger) +
          0.6 * dawn -
          2.5 * survey -
          3.3 * caution -
          4.6 * recent -
          shade * (1.25 - 1.4 * p.shade) -
          dusk * 2 +
          0.045 * b.offGround
        const site = groundSite(b, p, player, t, caution)
        if (site) offer(site, panic ? 'escape' : 'forage', value - cost(site))
      }
    } else if (b.site && !panic) {
      const site = b.chooseGround(player, t)
      if (site) offer(site, 'forage', 3.3 - 2 * survey)
    }
  }
  // Gumbel perturbation gives a weighted draw without replacement. Keep
  // runners-up for immediate replanning if a trunk blocks the first route.
  const scale = panic ? 0.28 : 0.47
  return [...options.values()]
    .map((o) => {
      const u = clamp(b.routes(), 0.001, 0.999)
      return { ...o, score: o.value - scale * Math.log(-Math.log(u)) }
    })
    .sort((a, b) => b.score - a.score)
}

// Prefer a clear line past the walker even when the far end of a route
// looks safe. Leave room for the sideways bend in the actual flight.
export function crossesPlayer(from, x, z, player) {
  const dx = x - from.x,
    dz = z - from.z
  const u = clamp(((player.x - from.x) * dx + (player.z - from.z) * dz) / (dx * dx + dz * dz || 1))
  // At very close range a side step can already start within a metre.
  // Judge whether the path makes that gap appreciably smaller.
  const clearance = Math.min(1, 0.9 * distance(from, player))
  return u > 0 && Math.hypot(from.x + u * dx - player.x, from.z + u * dz - player.z) < clearance
}
