import { rng, smooth } from './coast.js'

export const minBedDepth = .08

// A shallow jet spreads along the bed before rising outside its own
// cavity. Transport momentum to that return, not a second dose of water.
// Each arriving parcel samples one direction of the spreading wall jet.
// Positions below are in survey cells, speed in m/s and head in metres.
export function plungeReturn(wet, column, width, ppm, rate, weight, seed) {
  const { abs, floor, max, min, round, sqrt } = Math
  const dt = 1 / rate, g = 9.81
  const retain = Math.exp(-dt / .104)
  const flux = (1 - retain) * ppm * ppm / (g * dt)
  const arrivals = Array.from({ length: rate + 1 }, () => [])
  const active = []
  const turns = Array.from({ length: arrivals.length }, () => [])
  const route = [], moving = []
  let cursor = 0, random = rng(seed)

  function dive(center, a, b, volume, momentum, mx, mz) {
    const v = momentum / volume, depth = column[center.k]
    // Slow runoff spends its momentum mixing before reaching the bed.
    const reach = smooth(.85, 2.5, v) * smooth(.07, .21, depth)
    if (!reach) return
    const theta = random() * 2 * Math.PI
    const spread = depth * (.42 + .53 * random())
    const drift = depth / momentum
    const dx = ppm * (mx * drift + spread * Math.cos(theta))
    const dz = ppm * (mz * drift + spread * Math.sin(theta))
    // Stop at the last connected wet cell on the way out. A shallow
    // shelf turns the flow up sooner. Never cross a dry diagonal.
    const steps = Math.ceil(max(abs(dx), abs(dz)) * 2)
    let u = a, w = b, k = center.k
    route.length = 0
    for (let j = 1; j <= steps; j++) {
      const x = a + dx * (j / steps), z = b + dz * (j / steps)
      const next = center.k + round(x) + width * round(z)
      if (next !== k) {
        const sx = round(x) - round(u), sz = round(z) - round(w)
        if (!wet[next] || !wet[k + sx] || !wet[k + width * sz] ||
            min(column[next], column[k + sx], column[k + width * sz]) < minBedDepth) break
        k = next
        route.push(k)
      }
      u = x
      w = z
    }
    // Approximate the mixed descent and slower, dispersed return speeds
    // by fractions of the incoming vertical speed. Split fractional ticks.
    const delay = (1.38 * depth + 1.74 * column[k] + .6 * spread) / v
    if (delay >= 1) return
    const ticks = max(1, delay * rate), n = floor(ticks), t = ticks - n
    const q = momentum * flux * reach * (1 - smooth(.65, 1, delay))
    const i = (cursor + n) % arrivals.length
    arrivals[i].push(k, u - round(u), w - round(w), q * (1 - t))
    if (t) arrivals[(i + 1) % arrivals.length].push(k, u - round(u), w - round(w), q * t)

    // Follow the same turn below the surface. Share one impulse over
    // the cells actually crossed, so a longer route has no extra thrust.
    // The core descends first. Reserve the end of the trip for the rise.
    if (!route.length) return
    const length = sqrt(dx * dx + dz * dz)
    const descent = 1.38 * depth / v
    const run = sqrt((u - a) ** 2 + (w - b) ** 2) / ppm
    const travel = min(1.5 * run / v, .7 * (delay - descent))
    const share = q / route.length, x = share * dx / length, z = share * dz / length
    for (let j = 0; j < route.length; j++) {
      const tick = max(1, round((descent + travel * (j + .5) / route.length) * rate))
      turns[(cursor + tick) % turns.length].push(route[j], share, x, z)
    }
  }

  function spread(row) {
    for (let i = 0; i < row.length; i += 4) {
      const c = wet[row[i]]
      if (!c.bedFlux) moving.push(c)
      c.bedFlux += row[i + 1]
      c.bedMX += row[i + 2]
      c.bedMZ += row[i + 3]
    }
    row.length = 0
    let count = 0
    for (const c of moving) {
      // Only the coherent part carries bubbles. Opposing jets cancel
      // in the vector sum even when the local momentum flux is high.
      const q = c.bedFlux, limit = min(.055, .15 * column[c.k])
      if (q <= .00001) {
        clearBed(c)
        continue
      }
      const scale = sqrt(2 * g * limit / (q * (limit + q)))
      c.bedX = c.bedMX * scale
      c.bedZ = c.bedMZ * scale
      c.bedFlux *= retain
      c.bedMX *= retain
      c.bedMZ *= retain
      moving[count++] = c
    }
    moving.length = count
  }

  function clearBed(c) {
    c.bedFlux = c.bedMX = c.bedMZ = c.bedX = c.bedZ = 0
  }

  function advance(next) {
    spread(turns[cursor])
    const row = arrivals[cursor]
    cursor = (cursor + 1) % arrivals.length
    for (let i = 0; i < row.length; i += 4) {
      const k = row[i], a = row[i + 1], b = row[i + 2], q = row[i + 3]
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
        const c = wet[k + x + width * y]
        if (!c || !wet[k + x] || !wet[k + width * y]) continue
        const dose = q * weight(a - x) * weight(b - y)
        if (!dose) continue
        if (!c.returnFlux) active.push(c)
        c.returnFlux += dose
      }
    }
    row.length = 0
    let count = 0
    for (const c of active) {
      const { k, l, r, b, t } = c
      // Convert momentum flux to pressure head. Limit the coherent
      // part to a fraction of the local depth as the flow breaks up.
      const limit = min(.076, .18 * column[k])
      const head = limit * c.returnFlux / (limit + c.returnFlux)
      c.updraft = sqrt(2 * g * head)
      // Apply the negative Laplacian of the head after the predicted
      // wave step. Every contribution is paired, even at a reflecting
      // boundary. The input to the next forecast includes this response.
      const push = head * c.gain
      next[k] += 20 * push
      next[l] -= 4 * push
      next[r] -= 4 * push
      next[b] -= 4 * push
      next[t] -= 4 * push
      next[c.bl] -= push
      next[c.br] -= push
      next[c.tl] -= push
      next[c.tr] -= push
      // Water turns outward at the crest. Its surface current carries
      // caps, the next tick's film and nearby floating leaves with it.
      const velocity = .5 * dt * g * ppm * head
      wet[l].jetX -= velocity
      wet[r].jetX += velocity
      wet[b].jetZ -= velocity
      wet[t].jetZ += velocity
      c.returnFlux *= retain
      if (c.returnFlux > .00001) active[count++] = c
      else c.returnFlux = c.updraft = 0
    }
    active.length = count
  }

  function reset() {
    for (const row of arrivals) row.length = 0
    for (const row of turns) row.length = 0
    for (const c of moving) clearBed(c)
    moving.length = 0
    for (const c of active) c.returnFlux = c.updraft = 0
    active.length = cursor = 0
    random = rng(seed)
  }
  return { dive, advance, reset }
}
