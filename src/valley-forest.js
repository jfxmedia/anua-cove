import { forestSurvey, land, rng, smooth } from './coast.js'
import { nearestTrail } from './mountain.js'
import { upperAt } from './upper-course.js'

// Root a separate generation on the former inlet. Trees become shorter
// towards the salt-pruned scrub, leaving the open strand to dune plants.
// Keep every candidate out of the old forest's random sequence.
export function* valleyTrees(colliders) {
  const occupied = colliders.filter(o => o.x > 21 && o.x < 85 && o.z < 39 && o.bottom == null)
  const random = rng(92148)
  for (let i = 0; i < 760; i++) {
    const x = 27 + random() * 51, z = -10 + random() * 45
    const ground = land(x, z)
    if (ground < 1.56 || forestSurvey(x, z) >= 1.3 || nearestTrail(x, z)) continue
    if ((upperAt(x, z)?.bank ?? 6) < 4.25) continue
    const shelter = smooth(1.5, 4.7, ground)
    const height = (5.2 + 6.1 * shelter) * (.77 + .51 * random())
    const room = 1.53 + .11 * height
    if (occupied.some(o => Math.hypot(o.x - x, o.z - z) < room + o.rx)) continue
    occupied.push({ x, z, rx: .14 * height })
    const sx = height * (.84 + .33 * random()), sz = height * (.78 + .49 * random())
    yield { x, z, sx, sz, ground, height, size: height, value: .83 + .32 * random(),
      yaw: random() * 6.28, light: .65 + .36 * random(), cast: .84 + .37 * random() }
  }
}

// A short belt of cocoplum and sea grape behind the wash. Each group
// follows the uphill normal of its own part of the shore.
export const valleyScrub = [
  [37, -13.4, 2.3, .74], [41, -12, 1.63, .83], [45, -8, 1.34, .75],
  [49, -10.7, 1.24, .88], [53, -10.1, 2.2, .79], [56, -7, 2.5, .72],
  [59, -3, 2.65, .81], [61, 1, 2.55, .71], [64, 6.8, 1.8, .87],
]
