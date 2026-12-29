import { clamp, rng, smooth } from './coast.js'

const quiet = Object.freeze({ alert: 0, look: null, flee: false })
const gap = (a, b) => Math.hypot(a.x - b.x, (a.y ?? 0) - (b.y ?? 0), a.z - b.z)
const point = ({ x, y, z }) => ({ x, y, z })

// A visible find draws attention to a patch. Each bird still has to
// discover its yield by probing. The reaction times are animation choices.
export function observePeer(b, t, canSee) {
  const peer = b.peer
  if (!peer) return quiet
  const meals = peer.events.finds + peer.events.fruit
  const s = (b.social ??= {
    random: rng(b.seed ^ 0x7165),
    meals,
    scare: -Infinity,
    check: -Infinity,
    glance: t + 0.45,
    copiedUntil: -Infinity,
  })
  const find = meals > s.meals
  s.meals = meals
  const startled = peer.flight && peer.lastScare > s.scare && t - peer.lastScare < 0.45
  if (startled) s.scare = peer.lastScare
  if (b.flight || b.sleep > 0.2) {
    s.cue = null
    return quiet
  }

  if (find || startled || t >= s.check) {
    s.check = t + 0.14
    const d = gap(b.position, peer.position)
    if (d < 15 && canSee(b, peer.position, t)) {
      s.seen = point(peer.position)
      s.seenAt = t
      // A normal departure isn't an alarm. Never reflect a response back
      // to its originator, even if the first bird has already landed.
      if (startled && !(peer.social?.copiedUntil > t) && t - b.lastScare > 1) {
        s.cue = { at: t + 0.1 + s.random() * 0.13, target: s.seen, alarm: d }
      } else if (
        !peer.flight &&
        ((!s.cue && t >= s.glance) || (find && d < 7 && s.cue?.alarm === undefined))
      ) {
        s.glance = t + 1.8 + 4.2 * s.random()
        s.cue = { at: t + 0.14 + 0.2 * s.random(), target: s.seen, food: find && d < 7 }
      }
    }
  }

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
      alert = 0.14 + 0.38 * (1 - smooth(2, 12, cue.alarm))
      flee = cue.alarm < 4.2 && b.site?.type !== 'palm' && b.state !== 'hop'
      if (flee) s.copiedUntil = t + 1.25
    } else if (cue.food) {
      s.food = cue.target
      s.fedAt = t
    }
  }
  // Track the last visible position, never a live pointer through a rock.
  return { alert, flee, look: alarm ? cue.target : s.seen }
}

// Keep physical clearance even when the other bird is out of view.
// The reservation covers one landing slot, leaving nearby ribs usable.
export function peerClear(b, p) {
  const peer = b.peer
  if (!peer) return true
  const next = peer.flight?.to ?? peer.target
  return gap(p, peer.position) >= 0.44 && (!next || gap(p, next) >= 0.5)
}

export function socialScore(b, site, t) {
  const peer = b.peer
  if (!peer) return 0
  if (site === peer.site || !peerClear(b, site)) return -Infinity
  const s = b.social
  if (!s?.seen) return 0
  const d = gap(site, s.seen)
  const recent = 1 - smooth(0.4, 3.2, t - s.seenAt)
  const company = b.day.roost ? 1.45 : b.alarm > 0.1 ? 0.2 : 0.78
  const nearby = company * (1 - smooth(2, 8, d)) - 2 * (1 - smooth(0.44, 1.3, d))
  const interest =
    s.food && !b.day.roost && b.alarm < 0.1
      ? 1.45 * b.hunger * (1 - smooth(0.8, 4, gap(site, s.food))) * (1 - smooth(2, 14, t - s.fedAt))
      : 0
  return recent * nearby + interest
}

// Compare simultaneous positions, including a bird already on its perch.
// Minimise separation over each relative-motion segment so even a fast
// head-on pass between samples can veto a proposed flight.
export function flightConflict(b, f, positionAt) {
  const peer = b.peer
  if (!peer) return false
  const other = peer.flight
  const end = Math.max(f.duration, other ? other.duration - peer.age : 0)
  const n = Math.ceil(end / 0.06)
  let x = b.position.x - peer.position.x
  let y = b.position.y - peer.position.y
  let z = b.position.z - peer.position.z
  for (let i = 1; i <= n; i++) {
    const t = (end * i) / n
    const a = positionAt(f, Math.min(t, f.duration))
    const p = other ? positionAt(other, Math.min(peer.age + t, other.duration)) : peer.position
    const dx = a.x - p.x - x,
      dy = a.y - p.y - y,
      dz = a.z - p.z - z
    const u = clamp(-(x * dx + y * dy + z * dz) / (dx * dx + dy * dy + dz * dz || 1))
    if (Math.hypot(x + u * dx, y + u * dy, z + u * dz) < 0.4) return true
    x += dx
    y += dy
    z += dz
  }
  return false
}
