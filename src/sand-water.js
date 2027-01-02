import { smooth } from './coast.js'

// Water stored above the resting water table at sea level, expressed as
// metres of water per unit bed area. Only the drainable pores participate.
// These are effective properties of Cove's sandy layer, not a soil survey.
const yieldFraction = 0.20
const thickness = 0.28
const drainTime = 18
const { min, exp } = Math

export function conductivity(pores) {
  return 0.002 + 0.006 * pores
}

export class SandWater {
  constructor(n) {
    this.water = new Float64Array(n)
    this.capacity = new Float64Array(n)
    this.intake = new Float32Array(n)
    this.across = new Float32Array(n)
    this.along = new Float32Array(n)
    this.change = new Float64Array(n)
  }
  reset() {
    this.water.fill(0)
    this.intake.fill(0)
    this.tick = 0
  }
  volume(dx) {
    let sum = 0
    for (let i = 0; i < this.water.length; i++) sum += this.water[i]
    return sum * dx * dx
  }
  index(pool) {
    const { w, dx, dt, stride, base, weight, permeability, drainCells, drainCount } = pool
    const { capacity, water, across, along, change } = this
    // A linearised Boussinesq step. In these units a difference in stored
    // depth is the hydraulic head difference times the drainable fraction.
    const scale = thickness * (dt * stride) / (yieldFraction * dx * dx)
    capacity.fill(0)
    change.fill(0)
    for (let j = 0; j < drainCount; j++) {
      const i = drainCells[j]
      capacity[i] = yieldFraction * base[i]
      // Four faces can give up at most 80% of a cell in one step.
      change[i] = min(0.2, scale * weight[i] * conductivity(permeability[i]))
    }
    for (let i = 0; i < water.length; i++) {
      if (!capacity[i]) water[i] = 0
      // The less permeable side limits a face. Stones and the outside
      // of the survey have zero conductance in both directions.
      across[i] = (i + 1) % w ? min(change[i], change[i + 1]) : 0
      along[i] = i + w < water.length ? min(change[i], change[i + w]) : 0
    }
  }
  // Between waves water continues down into the deeper beach. Age parked
  // grids without replaying currents or injecting a catch-up seep pulse.
  drain(pool, elapsed, change = null) {
    const { drainCount, drainCells } = pool
    const { water } = this
    const loss = 1 - exp(-elapsed / drainTime)
    let sum = 0
    for (let j = 0; j < drainCount; j++) {
      const i = drainCells[j]
      const next = water[i] + (change ? change[i] : 0)
      const down = next * loss
      water[i] = next - down
      sum += down
    }
    pool.stats.percolated += sum * pool.dx ** 2
  }
  spread(pool) {
    const { drainCount, drainCells, w, dt, stride } = pool
    const { water, change, across, along } = this
    change.fill(0)
    // Read one snapshot and transfer equal amounts across each shared
    // face. A newly filled neighbour cannot donate again in this step.
    for (let j = 0; j < drainCount; j++) {
      const i = drainCells[j]
      if (across[i]) {
        const q = across[i] * (water[i] - water[i + 1])
        change[i] -= q
        change[i + 1] += q
      }
      if (along[i]) {
        const q = along[i] * (water[i] - water[i + w])
        change[i] -= q
        change[i + w] += q
      }
    }
    this.drain(pool, dt * stride, change)
  }
  exchange(pool) {
    const { drainCells, drainLimits, drainCount, dt, dx, stats, weight, permeability } = pool
    const { depth, u, v, c } = pool.model
    const { water, capacity, intake } = this
    // Groundwater moves slowly. Resolve the mound at 30 Hz, but couple
    // intake and release to every shallow-water step, even on a thin toe.
    if (++this.tick === pool.stride) {
      this.tick = 0
      this.spread(pool)
    }
    let absorbed = 0, returned = 0
    for (let j = 0; j < drainCount; j++) {
      const i = drainCells[j]
      const d = depth[i]
      const room = capacity[i] - water[i]
      intake[i] = 0
      if (room > 0 && d > 0) {
        const take = min(d, drainLimits[i], room)
        depth[i] -= take
        intake[i] = take
        water[i] += take
        absorbed += take
      } else if (room < -yieldFraction * d) {
        // Only a mound fed by neighbouring pores can press above the
        // surface. The next arriving sheet closes that pressure difference.
        const excess = -room - yieldFraction * d
        const gradient = excess / (yieldFraction * 0.02)
        const flux = conductivity(permeability[i]) * gradient
        const give = min(excess, dt * weight[i] * min(0.012, flux))
        water[i] -= give
        depth[i] += give
        returned += give
        // Clear seepage enters at rest. Preserve the incoming horizontal
        // momentum and tracer mass, including when a dry cell first wets.
        const fraction = d > 0 ? d / depth[i] : 0
        u[i] *= fraction
        v[i] *= fraction
        c[i] *= fraction
      }
    }
    stats.infiltrated += (absorbed - returned) * dx * dx
    stats.exfiltrated += returned * dx * dx
  }
}

// Both wet-sand atlases use this optical estimate after the water solve.
// A high water table holds an existing sheen longer. It cannot create a
// reflection on a dry cell or write water back into the bed.
export function sandCover(pool, i, film) {
  const ground = pool.ground
  const fill = ground?.capacity[i] ? ground.water[i] / ground.capacity[i] : 0
  const rate = conductivity(pool.permeability[i]) / 0.005
  const drainage = rate * (1 - 0.52 * smooth(0.35, 1, fill))
  return film / (film + (1 - film) * drainage * drainage)
}
