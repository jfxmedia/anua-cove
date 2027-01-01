import { clamp, rng, smooth } from './coast.js'
import { creekAt, falls, pool } from './jungle-creek.js'
import { flowFraction } from './rain-cycle.js'

const { sqrt, min, max, abs, floor } = Math
export const raftCapacity = 352
const rate = 20,
  dt = 1 / rate,
  dz = 0.004,
  stepY = 0.008
const first = 0.71,
  count = 265,
  bucket = 0.025
const offsets = [-129, -128, -127, -1, 0, 1, 127, 128, 129]

// Trace the actual emerged waterline. Keep discontinuities: the two
// sides of a deep cleft are not one smooth surface. Cache just the rock
// cross sections, NOT the height or motion of the water next to them.
function survey(colliders) {
  const rocks = (colliders ?? []).filter(
    (o) =>
      o.creek &&
      o.shape?.face &&
      o.shape?.height &&
      o.shape.bounds.max.y >= falls.y - 0.05 &&
      o.shape.bounds.min.x < falls.x &&
      o.shape.bounds.max.x > pool.x &&
      abs(o.z - falls.z) < 2.7,
  )
  function edge(z, y) {
    let distance = Infinity
    for (const { shape } of rocks) {
      if (z >= shape.bounds.min.z && z <= shape.bounds.max.z)
        distance = min(distance, shape.face(pool.x, z, 1, 0, y))
    }
    return pool.x + distance
  }
  return [-1, 1].map((side) => {
    const line = [],
      sources = []
    for (let i = 0; i < count; i++) {
      const z = falls.z + side * (first + i * dz)
      const x = edge(z, falls.y)
      const slope = (edge(z, falls.y + stepY) - edge(z, falls.y - stepY)) / (2 * stepY)
      const c = x > pool.x + 0.65 && x < falls.x && creekAt(x - 0.01, z)
      if (
        !c ||
        c.level !== falls.y ||
        c.depth < 0.06 ||
        !(abs(slope) < 1.45) ||
        rocks.some((o) => o.shape.height(x - 0.009, z) > falls.y - 0.003)
      ) {
        line.push(null)
        continue
      }
      line.push({ x, z, slope, vx: c.vx, vz: c.vz, tangent: 0 })
    }
    for (let i = 1; i < count - 1; i++) {
      const a = line[i - 1],
        b = line[i],
        c = line[i + 1]
      if (!b) continue
      if (a && c && abs(c.x - a.x) < 0.024) b.tangent = (c.x - a.x) / (2 * dz * side)
      // Leave the impact core to cascade-foam. Only seed continuous
      // sections where a train of small bubbles can reach the toe.
      const l = line[i - 5],
        r = line[i + 5]
      if (b.x < pool.x + 2.1 && l && r && abs(l.x - b.x) + abs(r.x - b.x) < 0.058) sources.push(i)
    }
    const nearby = rocks.filter(
      ({ shape: { bounds: b } }) =>
        b.min.x < pool.x + 2.43 &&
        b.max.x > pool.x + 0.3 &&
        (side > 0 ? b.max.z > falls.z + 0.5 : b.min.z < falls.z - 0.5),
    )
    return { side, line, sources, nearby, credit: 0, load: 0 }
  })
}

// One element per visible bubble. A raft is an outcome of nearby caps
// packing, separating and losing air, never an object with an angle,
// a centre of rotation, a UV footprint or a path to follow.
export function rockRafts(creek) {
  const particles = Array.from({ length: raftCapacity }, () => ({ life: 0, sample: {} }))
  const visible = [],
    heads = new Int16Array(128 * 256),
    jet = {}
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
  // Integrate real entraining strikes separately on the two sides.
  // This is an unresolved supply to the sheltered edges, not a claim
  // that we tracked every underwater bubble from the point of impact.
  function feed(t, initial) {
    const hits = creek.cascade?.strikes ?? []
    const end = Math.round(t * 60)
    let left = 0,
      right = 0
    for (let i = hits.length - 1; i >= 0; i--) {
      const e = hits[i]
      if (e.i <= end - 6) break
      if (e.i > end || e.stage !== 2 || e.obstacle) continue
      const impulse = e.volume * max(0, (e.speed ?? -e.vy) - 0.35) * (0.45 + e.rough)
      const share = smooth(-0.2, 0.2, e.z - falls.z)
      left += impulse * (1 - share)
      right += impulse * share
    }
    for (const bank of banks) {
      if (!bank.sources.length) continue
      const dose = min(1.2, (bank.side < 0 ? left : right) * 69)
      bank.load += (initial ? 1 : 0.18) * (dose - bank.load)
      bank.credit += bank.load * (initial ? 118 : 2.05)
      // An irregular string arrives together, but every cap has its
      // own drag, size and drainage time from the moment it surfaces.
      while (bank.credit >= 6) {
        const n = min(floor(bank.credit), 6 + floor(random() * 14))
        bank.credit -= n
        const j = bank.sources[floor(random() * bank.sources.length)]
        for (let h = 0; h < n; h++) {
          const i = j + Math.round((random() - random()) * 11)
          const cell = bank.line[i]
          if (!cell || cell.x > pool.x + 2.1 || abs(cell.x - bank.line[j].x) > 0.048) continue
          const radius = 0.0022 + 0.007 * random() ** 2
          const z = cell.z + (random() - 0.5) * dz
          const x = cell.x - radius * (0.72 + random() ** 2 * 4.5)
          if (!creek.inPool(x, z)) continue
          let k = 0
          while (particles[cursor].life && k++ < raftCapacity) cursor = (cursor + 1) % raftCapacity
          if (particles[cursor].life) {
            bank.credit = 0
            break
          }
          const p = particles[cursor]
          p.bank = bank
          p.x = p.lastX = x
          p.z = p.lastZ = z
          p.radius = radius
          p.seed = random()
          p.life = 1.6 + 4.5 * random() - radius * 64
          p.age = initial ? p.life * (0.08 + 0.72 * random()) : 0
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
      if (p.age >= p.life) {
        p.life = 0
        stats.burst++
        continue
      }
      const { x, z, bank, radius } = p
      const cell = bank.line[Math.round((abs(z - falls.z) - first) / dz)]
      const y = creek.level(x, z, falls.y)
      const slope = cell?.tangent ?? 0
      const wall = cell
        ? cell.x + cell.slope * clamp(y - falls.y, -stepY, stepY) + slope * (z - cell.z)
        : Infinity
      const gap = wall - x
      if (gap < -0.012 || !creek.inPool(x, z)) {
        p.life = 0
        continue
      }
      const near = 1 - smooth(radius, 0.045, gap)
      const pinned = p.held && near > 0
      const wave = (creek.level(x - 0.028, z, y) - y) / 0.028
      const cross = (creek.level(x, z - 0.018, y) - creek.level(x, z + 0.018, y)) / 0.036
      const impact = creek.jetDrift(x, z, jet)
      const drift = flow * (cell?.vx ?? -0.1)
      const u = drift + 0.62 * wave + (impact ? jet.x : 0)
      const v = flow * (cell?.vz ?? -0.01) + 0.62 * cross + (impact ? jet.z : 0)
      const pull = (slope * v - u) / sqrt(1 + slope * slope)
      if (!pinned || pull > 0.11 + 0.13 * p.seed || p.age / p.life > 0.54 + 0.43 * p.seed) release(p)
      const stick = p.held ? near : 0
      const slide = (u * slope + v) / (1 + slope * slope)
      const grip = clamp((gap - 0.78 * radius) * 5, -0.07, 0.06)
      // Drag along the true tangent. No rotational or clock force.
      const vx = (1 - stick) * u + stick * (grip + 0.16 * slide * slope)
      const vz = (1 - stick) * v + stick * (0.16 * slide)
      p.vx += 0.5 * (clamp(vx + p.fx, -0.32, 0.32) - p.vx)
      p.vz += 0.5 * (clamp(vz + p.fz, -0.32, 0.32) - p.vz)
      p.x = min(wall - 0.49 * radius, x + p.vx * dt)
      p.z = z + p.vz * dt
      p.pack += (initial ? 1 : 0.32) * (min(1, p.contacts * 0.24) - p.pack)
    }
  }
  // The impact may lift a cap above a sloping triangle or carry it
  // underneath an overhang. Only publish the part exposed to the sky.
  function covered(bank, x, y, z) {
    for (const { shape } of bank.nearby) {
      const b = shape.bounds
      if (x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z && shape.height(x, z) >= y)
        return true
    }
    return false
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
      if (covered(p.bank, a.x, a.y, a.z)) continue
      a.radius = p.radius
      a.seed = p.seed
      a.pack = p.pack
      a.alpha = fade * smooth(0, 0.13, p.age) * (1 - smooth(p.life - 0.11, p.life, p.age))
      if (a.alpha <= 0.002) continue
      a.released = !p.held
      if (p.held) stats.retained++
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
