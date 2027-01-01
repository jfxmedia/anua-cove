import { clamp, rng, smooth } from './coast.js'
import { nearby } from './collisions.js'
import { creekAt, creekPath, falls, pool } from './jungle-creek.js'
import { flowFraction, runoffAt } from './rain-cycle.js'

const { sin, cos, hypot } = Math
export const creekLeafCount = 6

// Look upstream from the open pool for a stone breaking the waterline
// on each flank of the jet. No exposed face, no eddy on that side.
function shelter(colliders, side) {
  const z = pool.z + side * 1.2
  let distance = Infinity
  for (const rock of nearby(colliders, falls.x - 2.1, z)) {
    if (rock.creek && rock.shape)
      distance = Math.min(distance, rock.shape.face(pool.x, z, 1, 0, falls.y))
  }
  if (distance < .6 || distance > 2.3) return null
  return { x: pool.x + distance - .47, z, side }
}

// A few surface tracers, not another water solve. A retaining cell in
// the lee turns with the local drift until stronger runoff strips it.
// Different lodgement strengths keep the whole pack from leaving at once.
export function creekLeaves(creek, spring) {
  const blades = Array.from({ length: creekLeafCount }, (_, i) => ({ i }))
  const jet = {}, empty = []
  let pockets, random
  function reset() {
    pockets = null
  }
  function spawn(a, start = false) {
    const lee = pockets[a.i % 2]
    const angle = random() * Math.PI * 2
    a.size = .082 + random() * .062
    a.spin = angle
    a.radius = .085 + a.i * .026
    a.lodge = .22 + .53 * random()
    a.hold = 3 + 12 * random()
    a.age = start ? 1 + a.i : 0
    a.fade = 0
    a.lee = lee
    // Newly shed blades enter from the wet shoulder. The local current
    // must actually carry them across the wake boundary to catch them.
    const fresh = lee && (!start || a.i >= 2)
    a.x = fresh ? lee.x + .35 : (lee?.x ?? pool.x) + a.radius * cos(angle)
    a.z = fresh ? lee.z - lee.side * (.07 + .065 * sin(angle)) : (lee?.z ?? pool.z) + a.radius * sin(angle)
    if (start && a.i >= 4) {
      // A running stream on arrival, not six leaves born together.
      const q = creekPath[Math.floor(creekPath.length * (a.i === 4 ? .83 : .38))]
      a.x = q.x
      a.z = q.z
      a.lee = null
    }
  }
  function step(t, dt, player) {
    // Invisible before sleeping, including at the downstream handoff.
    if (!player || (player.x - 9) ** 2 + (player.z - 17) ** 2 > 20 ** 2) {
      reset()
      return empty
    }
    if (!pockets) {
      const rocks = player.colliders ?? empty
      pockets = [shelter(rocks, -1), shelter(rocks, 1)]
      random = rng(15609)
      for (const a of blades) spawn(a, true)
    }
    const storm = runoffAt(t), flow = flowFraction(t)
    const m = spring.model
    for (const a of blades) {
      const { x, z, lee } = a
      a.age += dt
      let u = 0, v = 0, turn = 0
      const upper = smooth(16.4, 17.5, z)
      if (upper > 0) {
        let trap = 0
        if (lee) {
          // Wandering, sheared eddy. Slower leaves on the outside slip
          // past the core instead of circling as one rigid formation.
          const dx = x - lee.x - .034 * sin(.57 * t + lee.side)
          const dz = z - lee.z - .023 * cos(.38 * t - lee.side)
          const r = hypot(dx, dz)
          const release = smooth(a.lodge, a.lodge + .22, storm) * smooth(a.hold, a.hold + 3, a.age)
          trap = (1 - release) * (1 - smooth(.265, .39, r))
          if (release >= 1 || (r > .39 && dx <= 0)) a.lee = null
          const spin = lee.side * (.39 - .83 * r + .26 * flow + .08 * sin(t + a.i))
          const returnRate = 2.2 * (a.radius - r)
          u = trap * (dx * returnRate - dz * spin)
          v = trap * (dz * returnRate + dx * spin)
          turn = -spin * trap
        }
        if (trap < 1) {
          const current = creekAt(x, z)
          if (!current || current.depth < .025) {
            spawn(a)
            continue
          }
          // Return flow peels from the quiet side into the fast tongue.
          const shear = clamp(pool.z - z, -.95, .95) * .16 * smooth(pool.x - .45, pool.x + .4, x)
          u += current.vx * flow * (1 - trap)
          v += (current.vz + shear) * flow * (1 - trap)
        }
        if (creek.jetDrift(x, z, jet)) {
          const gain = 1 / Math.sqrt(1 + 4 * (jet.x ** 2 + jet.z ** 2))
          u += jet.x * gain
          v += jet.z * gain
          turn -= clamp(jet.spin * gain, -1.5, 1.5)
        }
      }
      if (upper < 1) {
        const i = spring.index(x, z)
        if (i < 0 || m.depth[i] < .013) {
          spawn(a)
          continue
        }
        u += (spring.sample(m.u, x, z) - u) * (1 - upper)
        v += (spring.sample(m.v, x, z) - v) * (1 - upper)
      }
      a.x += u * dt
      a.z += v * dt
      a.spin += (turn + .12 * cos(t + a.i)) * dt
      if (a.z <= 11) {
        spawn(a)
        continue
      }
      a.fade = smooth(0, .8, a.age) * smooth(11, 12.5, a.z) *
        (1 - smooth(8, 12, hypot(player.x - a.x, player.z - a.z)))
      if (a.fade > 0) {
        const base = a.z >= 17.5 ? falls.y : spring.level(a.x, a.z, t)
        a.y = creek.level(a.x, a.z, base)
      }
    }
    return blades
  }
  return { step, reset }
}
