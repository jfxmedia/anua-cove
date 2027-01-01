import { clamp, rng, smooth } from './coast.js'

// Stable island residents. The first two retain their original random streams.
// Boldness and willingness to join others are individual tuning choices.
const residents = [
  { seed: 28417, sex: 'male', boldness: 0.5, sociability: 0.48, zone: 'cove' },
  { seed: 19482, sex: 'female', boldness: 0.78, sociability: 0.84, zone: 'cove' },
  { seed: 36391, sex: 'male', boldness: 0.23, sociability: 0.34, zone: 'point' },
  { seed: 81613, sex: 'female', boldness: 0.41, sociability: 0.72, zone: 'edge' },
  { seed: 52739, sex: 'female', boldness: 0.64, sociability: 0.26, zone: 'point' },
].map((profile, id) => Object.freeze({ ...profile, id }))

export function residentProfiles(count) {
  // Keep the original solo/pair switch available to diagnostic callers.
  if (typeof count === 'boolean') count = count ? 2 : 1
  const n = Number(count)
  return Number.isInteger(n) && n > 0 ? residents.slice(0, n) : residents.slice()
}

const quiet = Object.freeze({ alert: 0, look: null, flee: false })
const gap = (a, b) => Math.hypot(a.x - b.x, (a.y ?? 0) - (b.y ?? 0), a.z - b.z)
const point = ({ x, y, z }) => ({ x, y, z })
const neighbors = (b) => b.peers ?? (b.peer ? [b.peer] : [])

// A familiar stand of palms gives the group a common destination at dusk.
// Choose it from the actual survey and let each bird reserve its own grip.
function roostStand(perches) {
  const palms = perches.filter((p) => p.type === 'palm')
  let best = null,
    score = -Infinity
  for (const p of palms) {
    let value = (p.shade ?? 0) + p.y * 0.05
    for (const q of palms) value += 1 - smooth(3, 10, gap(p, q))
    if (value > score) {
      best = p
      score = value
    }
  }
  return best
}

export function settleFlock(birds) {
  const [first] = birds
  if (birds.length === 1) return
  const { patches, perches } = first.habitat
  const stock = new Map()
  const stand = roostStand(perches)
  for (const b of birds) {
    b.peers = birds.filter((other) => other !== b)
    b.stock = stock
    b.ripeAt = first.ripeAt
    b.stand = stand
    if (b === first) continue
    // Start on separate surveyed patches around the cove, its points and
    // the trail entrance. A blocked point can yield to another opening.
    const { id, zone } = b.profile
    // One forest-edge resident can start out on the lee shore when
    // its palms and clearings actually exist. The rest stay near the fan.
    const explore = zone === 'edge' && perches.some((p) => p.type === 'palm' && p.z > 35)
    let patch = null,
      best = Infinity
    for (const p of patches) {
      if (b.peers.some((q) => gap(p, q.position) < 1.6)) continue
      const opposite = zone === 'point' && (id === 2 ? p.x > 0 : p.x < 0)
      const spread = explore ? -0.6 * gap(first.position, p) : gap(first.position, p)
      const score = spread + (p.zone === zone ? 0 : 40) + (opposite ? 35 : 0)
      if (score < best) {
        best = score
        patch = p
      }
    }
    if (patch) {
      b.patch = patch
      b.position = point(patch)
      b.yaw = Math.atan2(first.position.x - patch.x, first.position.z - patch.z)
    }
  }
}

// Scan one neighbor at a time. A sudden escape, visible meal or call can
// interrupt a scan. A sound carries only the position at onset, and never
// gives away a hidden bird's movement or the contents of a feeding patch.
export function observePeer(b, t, canSee) {
  const peers = neighbors(b)
  if (!peers.length) return quiet
  const s = (b.social ??= {
    random: rng(b.seed ^ 0x7165),
    tracks: new Map(),
    check: -Infinity,
    next: 0,
    glance: t + 0.45,
    copiedUntil: -Infinity,
    alertUntil: -Infinity,
  })
  const attentive = !b.flight && b.sleep <= 0.2
  const scan = t >= s.check ? s.next : -1
  if (scan >= 0) {
    s.next = (scan + 1) % peers.length
    s.check = t + 0.14 / peers.length
  }
  for (let i = 0; i < peers.length; i++) {
    const peer = peers[i]
    const meals = peer.events.finds + peer.events.fruit
    let track = s.tracks.get(peer)
    if (!track) {
      track = { meals, scare: -Infinity, heard: -Infinity }
      s.tracks.set(peer, track)
    }
    const find = meals > track.meals
    track.meals = meals
    const startled = peer.flight && peer.lastScare > track.scare && t - peer.lastScare < 0.45
    if (startled) track.scare = peer.lastScare
    const voice = peer.voice
    const call = voice && voice.at > track.heard && voice.at <= t && t - voice.at < 0.45
    if (call) track.heard = voice.at
    if (!attentive || (!find && !startled && !call && scan !== i)) continue
    const d = gap(b.position, peer.position)
    const visible = d < 15 && canSee(b, peer.position, t, find && peer.pry ? 0.04 : 0.1)
    if (visible) {
      track.seen = point(peer.position)
      track.seenAt = t
      if (d < 7 && peer.profile?.sex === 'female') s.femaleSeen = t
      // A dip or flutter reveals a useful stretch of bank. Remember the
      // bend even if the visitor has flown by the time we need water.
      if (peer.drink > 0.75 || peer.flutter > 0.35) {
        s.bank = track.seen
        s.bankAt = t
      }
    }
    const heard = call && gap(b.position, voice.source) < (voice.kind === 'alarm' ? 18 : 12)
    const alarm = (startled && visible) || (heard && voice.kind === 'alarm')
    if (alarm && !(peer.social?.copiedUntil > t) && t - b.lastScare > 1 && t >= s.alertUntil) {
      const witnessed = !!(startled && visible)
      const target = witnessed ? track.seen : point(voice.source)
      const distance = gap(b.position, target)
      // Simultaneous warnings make a single reaction. Favor the closest
      // witnessed departure without restarting the reaction delay.
      if (s.cue?.alarm !== undefined && !s.cue.answered) {
        if (witnessed && (!s.cue.witnessed || distance < s.cue.alarm))
          Object.assign(s.cue, { target, alarm: distance, witnessed })
      } else {
        s.cue = { at: t + 0.1 + s.random() * 0.13, target, alarm: distance, witnessed }
      }
    } else if (s.cue?.alarm === undefined) {
      const food = find && visible && d < 7
      const contact = heard && voice.kind === 'contact'
      // A one-hop reply can acknowledge a neighbor behind foliage.
      // Never answer a reply, or give a chorus a shared countdown.
      if (contact && !voice.reply && b.profile && t - (b.voice?.at ?? -Infinity) > 4 &&
          s.random() < 0.42 * b.profile.sociability) b.answerAt = t + 0.45 + 0.58 * s.random()
      if (food || (!s.cue && (contact || (visible && !peer.flight && t >= s.glance)))) {
        s.glance = t + 1.8 + 4.2 * s.random()
        const target = contact && !food ? point(voice.source) : track.seen
        const pry = food && !peer.site ? peer.pry : 0
        s.cue = { at: t + 0.14 + 0.2 * s.random(), target, food, pry }
      }
    }
  }
  if (!attentive) s.cue = null
  const cue = s.cue
  if (!cue || t < cue.at) return quiet
  const alarm = cue.alarm !== undefined
  if (t - cue.at > (alarm || cue.food ? 0.5 : 0.23)) {
    s.cue = null
    return quiet
  }
  let alert = 0,
    flee = false
  if (!cue.answered) {
    cue.answered = true
    if (alarm && t - b.lastScare > 1) {
      s.alertUntil = t + 1.25
      alert = 0.14 + 0.38 * (1 - smooth(2, 12, cue.alarm))
      flee = cue.witnessed && cue.alarm < 4.2 && b.site?.type !== 'palm' && b.state !== 'hop'
      if (flee) s.copiedUntil = s.alertUntil
    } else if (cue.food) {
      s.food = cue.target
      s.fedAt = t
      s.pry = cue.pry
    }
  }
  return { alert, flee, look: cue.target }
}

// Even an unseen bird occupies its current position and future landing slot.
export function peerClear(b, p) {
  for (const peer of neighbors(b)) {
    const next = peer.flight?.to ?? peer.target
    if (p === peer.site || gap(p, peer.position) < 0.44 || (next && gap(p, next) < 0.5)) return false
  }
  return true
}

export function socialScore(b, site, t) {
  if (!peerClear(b, site)) return -Infinity
  // Gather as feeding tapers off, before birds already high in palms
  // start sleeping. A blocked route can still leave a resident farther out.
  const dusk = b.day.roost ? 1 : b.day.dusk
  const stand =
    b.stand && dusk && site.type === 'palm' ? 5.3 * dusk * (1 - smooth(4, 14, gap(site, b.stand))) : 0
  const s = b.social
  if (!s || !neighbors(b).length) return stand
  const company = b.day.roost ? 1.45 : b.alarm > 0.1 ? 0.2 : 0.78
  let nearby = 0,
    crowded = 0
  for (const track of s.tracks.values()) {
    if (!track.seen || t - track.seenAt >= 3.2) continue
    const d = gap(site, track.seen)
    const recent = 1 - smooth(0.4, 3.2, t - track.seenAt)
    nearby = Math.max(nearby, recent * (1 - smooth(2, 8, d)))
    crowded += recent * (1 - smooth(0.44, 1.3, d))
  }
  const interest =
    s.food && !b.day.roost && b.alarm < 0.1
      ? 1.45 * b.hunger * (1 - smooth(0.8, 4, gap(site, s.food))) * (1 - smooth(2, 14, t - s.fedAt))
      : 0
  // A witnessed meal beyond close imitation range draws a weaker look,
  // not knowledge of the patch stock. Never count the same meal twice.
  const memory = b.senses?.food
  const clue = memory && !b.day.roost && b.alarm < 0.1
    ? b.hunger * memory.strength * (1 - smooth(0.8, 3, gap(site, memory))) : 0
  const affinity = b.profile?.sociability ?? 0.5
  // Only score banks the bird has already checked for water and safe
  // footing. A remembered bath cannot make a flooded site available.
  const bank = site.edge && s.bank && b.alarm < 0.1
    ? 1.8 * affinity * (1 - smooth(1.25, 3.8, gap(site, s.bank))) * (1 - smooth(3, 16, t - s.bankAt))
    : 0
  return stand + company * (0.5 + affinity) * nearby - 2 * crowded + Math.max(interest, clue) + bank
}

// Compare simultaneous positions through the last touchdown. Sample the
// proposed flight once for everyone. Minimize separation within each
// relative-motion segment so a fast crossing between samples is still caught.
export function flightConflict(b, f, positionAt) {
  const peers = neighbors(b)
  if (!peers.length) return false
  let end = f.duration
  for (const p of peers) if (p.flight) end = Math.max(end, p.flight.duration - p.age)
  const n = Math.ceil(end / 0.06)
  let from = b.position
  const previous = peers.map((p) => p.position)
  for (let i = 1; i <= n; i++) {
    const t = (end * i) / n
    const a = positionAt(f, Math.min(t, f.duration))
    for (let j = 0; j < peers.length; j++) {
      const peer = peers[j]
      const other = peer.flight
      const p = other ? positionAt(other, Math.min(peer.age + t, other.duration)) : peer.position
      const x = from.x - previous[j].x,
        y = from.y - previous[j].y,
        z = from.z - previous[j].z
      const dx = a.x - p.x - x,
        dy = a.y - p.y - y,
        dz = a.z - p.z - z
      const u = clamp(-(x * dx + y * dy + z * dz) / (dx * dx + dy * dy + dz * dz || 1))
      if (Math.hypot(x + u * dx, y + u * dy, z + u * dz) < 0.4) return true
      previous[j] = p
    }
    from = a
  }
  return false
}
