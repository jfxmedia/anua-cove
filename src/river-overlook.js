import { angle, distance, heading } from './grackle-flight.js'
import { clearLine } from './grackle-sight.js'

// Use the same depth window when scouting a fork and when striking.
// Kiskadees only dip the bill. A diving kingfisher needs room below it.
export function fishingDepth(fish, hunt, habitat, t, dives) {
  const level = hunt.level(fish.x, fish.z, t)
  const depth = level - fish.y
  if (dives) {
    if (depth < 0.01 || depth > 0.092 || level - habitat.surface(fish.x, fish.z) < 0.106) return null
  } else if (depth < 0 || depth > 0.043) return null
  return depth
}

// A glimpse can draw a bird to a different grip. No fish is tracked
// through cover, reserved on departure or assumed present on arrival.
// Check only on a foraging move, never on every step of the crossing.
export function fishingView(b, hunt, habitat, t, rival) {
  if (!hunt?.fish?.length || b.blink > 0.85) return
  const dives = b.species === 'kingfisher'
  const range = (2 + 7 * (b.senses?.daylight ?? 1)) * (1 - 0.55 * (b.senses?.mist ?? 0))
  const height = dives ? 0.08 : 0.09
  const eye = { x: b.x, y: b.y + height, z: b.z }
  let nearest = range, seen
  for (const fish of hunt.fish) {
    if (!fish.active || (rival && distance(fish, rival) < 0.94)) continue
    const d = Math.hypot(fish.x - eye.x, fish.y - eye.y, fish.z - eye.z)
    if (d >= nearest || Math.abs(angle(b.yaw + b.look, heading(b, fish))) > 2.58) continue
    if (fishingDepth(fish, hunt, habitat, t, dives) == null || !clearLine(habitat, eye, fish, t)) continue
    nearest = d
    seen = fish
  }
  if (!seen) return
  // A prospective lookout needs a visible approach and a clear line
  // back to the observed patch within the bird's usual strike range.
  return p => {
    const d = distance(p, seen)
    if (dives) {
      if (d < 0.37 || d > 1.92 || Math.abs(angle(p.yaw, heading(p, seen))) > 1.29) return false
    } else if (d < 0.65 || d > 3.9) return false
    const lookout = { x: p.x, y: p.y + height, z: p.z }
    return clearLine(habitat, lookout, seen, t) && clearLine(habitat, eye, lookout, t)
  }
}
