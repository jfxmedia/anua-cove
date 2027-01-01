import { Vector4 } from 'three'
import { rng } from './coast.js'
import { falls } from './jungle-creek.js'
import { ledgeFront, ledgeHeight, ledgeWall, sprayHitsRock } from './falls-rock.js'

const { abs, exp, max, min, sqrt } = Math
export const maxWallDrops = 48

// Resolve the optical residue of splash on either side of the chute.
// Impacts already delivered their water to the solver. These beads must
// never generate a second impulse, spray launch or source of foam.
export function fallsDrips(seed, rate) {
  const dt = 1 / rate, decay = exp(-dt / 3.2)
  const sources = [new Vector4(), new Vector4(), new Vector4()]
  const hits = sources.map(() => new Vector4())
  const drops = [], support = {}
  let random
  function reset() {
    random = rng(seed ^ 0x71ad24)
    for (const p of sources) p.set(0, 0, 0, 0)
    for (const h of hits) h.set(0, 0, 0, 0)
    drops.length = 0
  }
  reset()

  // One energy-weighted spray footprint for each step and the plunge.
  // Retain the film longer than the instantaneous centre of the spray.
  function strike(stage, x, y, z, energy) {
    const h = hits[stage]
    h.x += energy * x
    h.y += energy * y
    h.z += energy * z
    h.w += energy
  }
  function collect(p, tier, t) {
    // Prefer the two margins of the wet tongue. The selected wall must
    // actually be exposed at this height, including on overlapping slabs.
    const side = random() < .5 ? -1 : 1
    const z = p.z + side * (.35 + random() * .39)
    const lip = ledgeHeight(tier, ledgeFront(tier, z), z)
    const y = min(lip - .012, p.y + .30) - .16 * random()
    const x = ledgeWall(tier, y, z, support)
    if (!support.block || y < falls.y + .055 || abs(x - p.x) > .71 ||
        abs(z - falls.z) > .92 || sprayHitsRock(x - .003, y, z)) return
    drops.push({
      x, y, z, tier, block: support.block, source: p, born: t,
      vx: 0, vy: 0, vz: 0, released: false, radius: 0,
      pin: .0032 + .0019 * random(), feed: .65 + .7 * random(),
    })
  }
  function slide(d) {
    const { x, y, z, tier } = d
    // Grow slowly while the contact line is pinned. Gravity wins as
    // volume grows faster than the perimeter retaining the drop.
    const supply = d.source.w
    d.radius += dt * (.0062 * supply * d.feed * (1 - d.radius / .0076) - .00044)
    if (d.radius <= 0) return false
    const drive = max(0, 1 - (d.pin / d.radius) ** 2)
    if (!drive) {
      d.vx = d.vy = d.vz = 0
      return true
    }
    // Project gravity into the tangent plane of x = wall(y,z). Cross
    // slopes tip the descent sideways. Never differentiate across a gap.
    const h = .003
    const below = ledgeWall(tier, y - h, z, support)
    const seam = support.block !== d.block
    const sy = (x - below) / h
    const across = ledgeWall(tier, y, z + h, support)
    const sz = support.block === d.block ? (across - x) / h : 0
    const speed = .185 * drive / (1 + sy * sy + sz * sz)
    d.vy = -speed * (1 + sz * sz)
    d.vz = speed * sy * sz
    d.vx = sy * d.vy + sz * d.vz
    const next = ledgeWall(tier, y + d.vy * dt, z + d.vz * dt, support)
    if (seam || support.block !== d.block || -sy * drive > .49 || abs(next - x) > .006) {
      // Let go at an undercut instead of teleporting to a recessed face.
      d.released = true
      d.x -= .25 * d.radius
      d.vx = min(-.018, d.vx)
      return true
    }
    d.x = next
    d.y += d.vy * dt
    d.z += d.vz * dt
    return !sprayHitsRock(d.x - .003, d.y, d.z)
  }
  function fall(d) {
    const { x, y, z } = d
    d.x += dt * d.vx
    d.y += dt * (d.vy - 4.905 * dt)
    d.z += dt * d.vz
    d.vy -= 9.81 * dt
    return !sprayHitsRock(d.x, d.y, d.z, x, y, z)
  }
  function step(t, level) {
    for (let i = 0; i < sources.length; i++) {
      const p = sources[i], h = hits[i]
      p.w *= decay
      if (h.w <= 0) continue
      const blend = p.w > .001 ? 1 - exp(-8 * h.w) : 1
      p.x += blend * (h.x / h.w - p.x)
      p.y += blend * (h.y / h.w - p.y)
      p.z += blend * (h.z / h.w - p.z)
      p.w += (1 - p.w) * (1 - exp(-6 * h.w))
      // An isolated splash may leave a damp patch without feeding a bead.
      if (drops.length < maxWallDrops && random() < 1 - exp(-9 * h.w * p.w))
        collect(p, min(i, 1), t)
      h.set(0, 0, 0, 0)
    }
    let count = 0
    for (const d of drops) {
      if (!(d.released ? fall(d) : slide(d))) continue
      if (d.y - d.radius <= level(d.x, d.z, falls.y)) continue
      drops[count++] = d
    }
    drops.length = count
  }
  return { sources, drops, reset, strike, step }
}
