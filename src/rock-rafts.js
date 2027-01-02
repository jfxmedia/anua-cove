import { clamp, rng, smooth } from './coast.js'
import { creekAt, falls, pool } from './jungle-creek.js'
import { ledgeWall, sprayHitsRock } from './falls-rock.js'
import { flowFraction } from './rain-cycle.js'

const { sqrt, min, max, abs, floor } = Math
export const raftCapacity = 512
const rate = 20,
  dt = 1 / rate,
  gripRange = 0.039,
  dz = 0.004
const first = 0.028,
  count = Math.floor((falls.width * 0.84 - first) / dz) + 1,
  bucket = 0.025
const offsets = [-129, -128, -127, -1, 0, 1, 127, 128, 129]

// Only the lower, fractured waterfall ledge can catch impact foam.
// The other creek boulders may occlude a section but cannot source it.
// A projecting crown is not the waterline: test the face at pool height.
function survey(colliders) {
  const cascade = colliders?.find((o) => o.cascade && o.shape?.face)
  const others = colliders?.filter((o) => o.creek && !o.cascade && o.shape?.face) ?? []
  const support = {}
  return [-1, 1].map((side) => {
    const line = [],
      sources = []
    for (let i = 0; cascade && i < count; i++) {
      const z = falls.z + side * (first + i * dz)
      const x = ledgeWall(1, falls.y, z, support)
      const block = support.block
      const c = creekAt(x - 0.01, z)
      if (
        !block ||
        !c ||
        c.level !== falls.y ||
        c.depth < 0.06 ||
        abs(pool.x + cascade.shape.face(pool.x, z, 1, 0, falls.y) - x) > 0.004 ||
        others.some((o) => pool.x + o.shape.face(pool.x, z, 1, 0, falls.y) < x + 0.03)
      ) {
        line.push(null)
        continue
      }
      line.push({ x, z, block, vx: c.vx, vz: c.vz, tangent: 0 })
    }
    for (let i = 1; i < line.length - 1; i++) {
      const a = line[i - 1],
        b = line[i],
        c = line[i + 1]
      if (!b || a?.block !== b.block || c?.block !== b.block) continue
      b.tangent = clamp((c.x - a.x) / (2 * dz * side), -2, 2)
      const l = line[i - 5],
        r = line[i + 5]
      if (l?.block === b.block && r?.block === b.block && abs(l.x - b.x) + abs(r.x - b.x) < 0.058)
        sources.push(i)
    }
    return { side, line, sources, credit: 0, load: 0, impulse: 0, hit: null }
  })
}

// One element per visible bubble. A raft is an outcome of nearby caps
// packing, separating and losing air, never an object with an angle,
// a centre of rotation, a UV footprint or a path to follow.
export function rockRafts(creek) {
  const particles = Array.from({ length: raftCapacity }, () => ({ life: 0, sample: {} }))
  const visible = [],
    heads = new Int16Array(128 * 256),
    jet = {},
    support = {}
  const stats = { sites: 0, emitted: 0, released: 0, retained: 0, live: 0, paired: 0, burst: 0 }
  let banks, source, tick, random, cursor
  function reset() {
    tick = undefined
    cursor = 0
    visible.length = 0
    for (const p of particles) p.life = 0
    for (const k in stats) if (k !== 'sites') stats[k] = 0
    for (const b of banks ?? []) b.credit = b.load = 0
  }
  function prepare(colliders) {
    if (banks && source === colliders) return
    source = colliders
    banks = survey(colliders)
    stats.sites = banks[0].sources.length + banks[1].sources.length
    reset()
  }
  // Choose a real recent strike in proportion to its normal impulse.
  // Sampling a source rather than averaging positions keeps separate jets
  // from painting the undisturbed water between them.
  function supply(bank, hit, weight) {
    if (!(weight > 0)) return
    bank.impulse += weight
    if (random() * bank.impulse < weight) bank.hit = hit
  }

  // In plan view the front is x=wall(z), with waterward normal
  // (-1, dx/dz). Only faces open to this particular patch of churn
  // can trap new caps. Reject the lee of projecting blocks even
  // when the local normal of the recessed facet happens to point out.
  function exposure(cell, hit) {
    const dx = cell.x - hit.x,
      dz = hit.z - cell.z
    const d2 = dx * dx + dz * dz
    const facing = dx + cell.tangent * dz
    if (facing <= 0 || d2 > 0.76 ** 2 || abs(dz) > 0.38) return 0
    const alignment = facing / sqrt(max(0.0001, d2) * (1 + cell.tangent ** 2))
    return (
      smooth(0.06, 0.78, alignment) *
      (1 - smooth(0.08, 0.38, abs(dz))) *
      (1 - smooth(0.38, 0.76, sqrt(d2)))
    )
  }
  function clearPath(cell, hit) {
    // Only test the selected string, not every candidate on each tick.
    const steps = max(2, Math.ceil(abs(hit.z - cell.z) / 0.025))
    for (let k = 1; k < steps; k++) {
      const f = k / steps
      const x = cell.x + f * (hit.x - cell.x),
        z = cell.z + f * (hit.z - cell.z)
      if (sprayHitsRock(x, falls.y, z)) return false
    }
    return true
  }
  function receiver(bank, hit) {
    let total = 0
    for (const i of bank.sources) {
      const c = bank.line[i]
      total += exposure(c, hit)
      c.cumulative = total
    }
    if (!total) return -1
    for (let attempt = 0; attempt < 4; attempt++) {
      const pick = random() * total
      for (const i of bank.sources) {
        const c = bank.line[i]
        if (c.cumulative <= pick) continue
        if (clearPath(c, hit)) return i
        break
      }
    }
    return -1
  }
  // Integrate real entraining strikes separately on the two sides.
  // This is an unresolved supply to the sheltered edges, not a claim
  // that we tracked every underwater bubble from the point of impact.
  function feed(t, initial) {
    const hits = creek.cascade?.strikes ?? []
    const end = Math.round(t * 60)
    for (const bank of banks) {
      bank.impulse = 0
      bank.hit = null
    }
    for (let i = hits.length - 1; i >= 0; i--) {
      const e = hits[i]
      if (e.i <= end - 6) break
      if (e.i > end || e.stage !== 2 || e.obstacle) continue
      // A remote disturbance in the pool cannot refill the toe.
      if (abs(e.z - falls.z) > falls.width || abs(e.x - ledgeWall(1, falls.y, e.z)) > 0.98) continue
      const impulse = e.volume * max(0, (e.speed ?? -e.vy) - 0.35) * (0.45 + e.rough)
      const share = smooth(-0.2, 0.2, e.z - falls.z)
      supply(banks[0], e, impulse * (1 - share))
      supply(banks[1], e, impulse * share)
    }
    for (const bank of banks) {
      if (!bank.sources.length) continue
      const dose = min(1.2, bank.impulse * 69)
      bank.load += (initial ? 1 : 0.18) * (dose - bank.load)
      if (!bank.hit) continue
      bank.credit += bank.load * (initial ? 190 : 3.9)
      // An irregular string arrives together, but every cap has its
      // own drag, size and drainage time from the moment it surfaces.
      while (bank.credit >= 6) {
        const n = min(floor(bank.credit), 6 + floor(random() * 14))
        bank.credit -= n
        const j = receiver(bank, bank.hit)
        if (j < 0) continue
        for (let h = 0; h < n; h++) {
          const i = j + Math.round((random() - random()) * 11)
          const cell = bank.line[i]
          if (
            !cell ||
            cell.block !== bank.line[j].block ||
            abs(cell.x - bank.line[j].x) > 0.048 ||
            !exposure(cell, bank.hit) ||
            !clearPath(cell, bank.hit)
          )
            continue
          const radius = 0.0022 + 0.007 * random() ** 2
          const z = cell.z + (random() - 0.5) * dz
          const y = creek.level(cell.x - 0.008, z, falls.y)
          const wall = ledgeWall(1, y, z, support)
          if (support.block !== cell.block || abs(wall - cell.x) > 0.055) continue
          const x = wall - radius * (0.63 + random() ** 2 * 2.9)
          if (!creek.inPool(x, z)) continue
          let k = 0
          while (particles[cursor].life && k++ < raftCapacity) cursor = (cursor + 1) % raftCapacity
          if (particles[cursor].life) {
            bank.credit = 0
            break
          }
          const p = particles[cursor]
          p.bank = bank
          p.block = cell.block
          p.x = p.lastX = x
          p.z = p.lastZ = z
          p.radius = radius
          p.seed = random()
          p.life = 1.6 + 4.5 * random() - radius * 64
          p.age = initial ? p.life * (0.08 + 0.72 * random()) : 0
          p.drained = p.age / p.life
          p.popping = false
          p.vx = p.vz = p.contacts = p.pack = 0
          p.held = true
          stats.emitted++
        }
      }
    }
  }
  function link() {
    heads.fill(-1)
    stats.paired = 0
    for (let i = 0; i < raftCapacity; i++) {
      const a = particles[i]
      if (!a.life) continue
      a.fx = a.fz = a.contacts = 0
      const key =
        clamp(floor((a.z - falls.z) / bucket) + 128, 1, 254) * 128 +
        clamp(floor((a.x - pool.x) / bucket), 1, 126)
      for (const offset of offsets) {
        for (let j = heads[key + offset]; j >= 0; j = particles[j].next) {
          const b = particles[j]
          const dx = b.x - a.x,
            dz = b.z - a.z,
            d2 = dx * dx + dz * dz
          const span = a.radius + b.radius
          if (d2 >= (1.29 * span) ** 2 || d2 < 1e-14) continue
          const d = sqrt(d2)
          // The neighbours of a ruptured cap close into the opening.
          // One bounded impulse, only across a shared wall.
          if (a.popping || b.popping) {
            if (d < span && a.popping !== b.popping) {
              const pull = min(.024, .32 * span / dt) / d
              a.fx += dx * pull
              a.fz += dz * pull
              b.fx -= dx * pull
              b.fz -= dz * pull
            }
            continue
          }
          // Short range attraction in the meniscus; pressure at
          // contact. Limit corrections instead of snapping caps together.
          const force = clamp((d - 0.91 * span) * 6, -0.029, 0.009) / d
          a.fx += dx * force
          a.fz += dz * force
          b.fx -= dx * force
          b.fz -= dz * force
          a.contacts++
          b.contacts++
          stats.paired++
        }
      }
      a.next = heads[key]
      heads[key] = i
    }
  }
  function release(p) {
    if (!p.held) return
    p.held = false
    stats.released++
  }
  function advance(t, initial = false) {
    feed(t, initial)
    link()
    const flow = flowFraction(t)
    for (const p of particles) {
      if (!p.life) continue
      p.lastX = p.x
      p.lastZ = p.z
      if (!initial) p.age += dt
      if (p.popping) {
        p.life = 0
        continue
      }
      const { x, z, bank, radius } = p
      const cell = bank.line[Math.round(((z - falls.z) * bank.side - first) / dz)]
      const y = creek.level(x, z, falls.y)
      const slope = cell?.tangent ?? 0
      const wall = ledgeWall(1, y, z, support)
      if (!support.block || abs(z - falls.z) > falls.width || wall - x > 0.32) {
        p.life = 0
        continue
      }
      if (support.block !== p.block) release(p)
      const gap = wall - x
      if (gap < -0.012 || !creek.inPool(x, z)) {
        p.life = 0
        continue
      }
      const near = 1 - smooth(1.8 * radius, gripRange, gap)
      const pinned = p.held && near > 0
      const wave = (creek.level(x - 0.028, z, y) - y) / 0.028
      const cross = (creek.level(x, z - 0.018, y) - creek.level(x, z + 0.018, y)) / 0.036
      const impact = creek.jetDrift(x, z, jet)
      // The surveyed bulk outflow is rapid here; it is not the
      // velocity of the boundary layer in contact with the rock.
      // Attenuate that component only. Incoming jet and slope still
      // strip a pressured group off its ledge.
      const drift = flow * (cell?.vx ?? -0.1) * (1 - 0.83 * near)
      const u = drift + 0.62 * wave + (impact ? jet.x : 0)
      const v = flow * (cell?.vz ?? -0.01) + 0.62 * cross + (impact ? jet.z : 0)
      const pull = (slope * v - u) / sqrt(1 + slope * slope)
      // A crowded, sheltered pocket stays wet. Relative motion stretches
      // exposed walls, especially after a surge tears them free. Drainage
      // only advances, even if the current later subsides.
      const slip = (u - p.vx) ** 2 + (v - p.vz) ** 2
      const strain = smooth(.0025, .0625, slip)
      if (!initial) {
        const shelter = pinned ? near * p.pack : 0
        p.drained += dt * (1 + .85 * strain + .22 * (1 - near) - .22 * shelter) / p.life
        if (p.drained >= 1) {
          p.popping = true
          stats.burst++
          continue
        }
      }
      // The meniscus weakens as the cap drains. Without an outward
      // current it can still burst in place on the rock.
      const hold = (.11 + .13 * p.seed) * (1 - .82 * smooth(.48, 1, p.drained))
      if (!pinned || pull > hold) release(p)
      const stick = p.held ? near : 0
      const slide = (u * slope + v) / (1 + slope * slope)
      const grip = clamp((gap - 0.69 * radius) * 8, -0.07, 0.06)
      // Drag along the true tangent. No rotational or clock force.
      const vx = (1 - stick) * u + stick * (grip + 0.16 * slide * slope)
      const vz = (1 - stick) * v + stick * (0.16 * slide)
      p.vx += 0.5 * (clamp(vx + p.fx, -0.32, 0.32) - p.vx)
      p.vz += 0.5 * (clamp(vz + p.fz, -0.32, 0.32) - p.vz)
      p.x = min(wall - 0.49 * radius, x + p.vx * dt)
      p.z = z + p.vz * dt
      // A surge can slide the cap around a projecting facet in one
      // step. Seat it on the section at the new waterline. Stop the
      // slide at a larger step instead of jumping across a block.
      const section = ledgeWall(1, creek.level(p.x, p.z, y), p.z, support)
      const stop = section - 0.49 * radius
      if (support.block && p.x > stop) {
        if (stop < x - 0.024) {
          p.z = z
          p.vz = 0
        } else p.x = stop
      }
      p.pack += (initial ? 1 : 0.32) * (min(1, p.contacts * 0.24) - p.pack)
    }
  }
  function step(t, player) {
    const distance = player ? Math.hypot(player.x - pool.x, player.z - pool.z) : Infinity
    if (distance >= 11) {
      if (tick !== undefined) reset()
      return visible
    }
    prepare(player.colliders)
    const i = floor(t * rate + 1e-6)
    if (tick === undefined || i < tick || i - tick > 4) {
      reset()
      random = rng(978724 + Math.floor(t / 360) * 43)
      tick = i
      advance(i / rate, true)
    } else while (tick < i) advance(++tick / rate)
    const f = clamp(t * rate - tick, 0, 1),
      fade = 1 - smooth(7, 11, distance)
    visible.length = stats.live = stats.retained = 0
    for (const p of particles) {
      if (!p.life) continue
      stats.live++
      const a = p.sample
      a.x = p.lastX + f * (p.x - p.lastX)
      a.z = p.lastZ + f * (p.z - p.lastZ)
      a.y = creek.level(a.x, a.z, falls.y)
      // Clip against the actual undercut, not its overhead crown.
      const gap = ledgeWall(1, a.y, a.z, support) - a.x
      if (!support.block || gap < 0 || gap >= 0.32 || sprayHitsRock(a.x, a.y, a.z)) continue
      // Resolve the fast opening over the last 20 Hz interval. Position
      // and cap growth interpolate without changing the fixed-step solve.
      a.pop = p.popping ? f : 0
      const rise = smooth(0, .09, p.age + f * dt)
      a.radius = p.radius * (.45 + .55 * rise)
      a.seed = p.seed
      a.pack = p.pack
      a.alpha =
        fade *
        (1 - smooth(0.13, 0.32, gap)) *
        rise *
        (1 - smooth(.65, 1, a.pop))
      if (a.alpha <= 0.002) continue
      // The waterline can leave a support between two raft ticks.
      // Keep this interpolation independent of the display rate.
      a.released = !p.held || support.block !== p.block || gap >= gripRange
      if (!a.released) stats.retained++
      visible.push(a)
    }
    return visible
  }
  function splash(x, z, power) {
    if (tick === undefined || !(power > 0) || !creek.inPool(x, z)) return
    for (const p of particles) {
      if (!p.life) continue
      const dx = p.x - x,
        dz = p.z - z,
        d = sqrt(dx * dx + dz * dz)
      if (d >= 0.4) continue
      const impulse = min(1, power) * (1 - smooth(0.03, 0.4, d))
      if (impulse > 0.26 + 0.34 * p.seed) release(p)
      const gain = (0.54 * impulse) / max(0.004, d)
      p.vx = clamp(p.vx + dx * gain, -0.58, 0.58)
      p.vz = clamp(p.vz + dz * gain, -0.58, 0.58)
    }
  }
  return { prepare, step, reset, splash, stats }
}
