import { rng } from '../src/coast.js'
import { spillingAt } from '../src/rock-contact.js'
import { seaLevel, breakerStrength } from '../src/surf.js'
import { nearbySources, pageIndex } from '../src/shore-pages.js'

// Spray from overturning wave faces, including the deeper approach where
// rock contact hasn't started yet. Sample the existing travel-time field,
// not a rectangle tied to the camera. Limit the number of ejections per tick.
export function crestSpray(swash) {
  const sites = swash.cells.filter(
    ({ i, x, z, y }) =>
      y < -0.18 &&
      y > -0.94 &&
      i % 5 === 0 &&
      Math.floor(i / swash.w) % 4 === 0 &&
      pageIndex(x, z) === +(i >= swash.pageSize),
  )
  const nearby = nearbySources(sites, 8)
  const pulse = {}
  let random, tick, total
  function reset() {
    random = rng(14781)
    tick = -1
    total = 0
  }
  reset()
  return {
    reset,
    get total() {
      return total
    },
    step(time, player, emit) {
      if (!player) return
      const frame = Math.floor(time * 30)
      if (frame < tick) reset()
      if (frame === tick) return
      tick = frame
      const group = nearby(player)
      let budget = 6
      const offset = Math.floor(random() * group.length)
      for (let j = 0; j < group.length && budget; j++) {
        const { x, z, y, fx, fz, wave, blend, i } = group[(j + offset) % group.length]
        if ((x - player.x) ** 2 + (z - player.z) ** 2 > 64) continue
        const h = seaLevel(wave, time, pulse)
        if (pulse.swell < 0.054 || pulse.rate < 0.115 || h < 0.046) continue
        const force = breakerStrength(pulse.swell, pulse.rate, h - y, y)
        if (random() > 0.17 * force) continue
        // The offshore wave can pass underneath a sheltered local basin.
        if (blend && !spillingAt(swash, i)) continue
        const surface = swash.level(x, z, time)
        if (surface < h - 0.045 || surface < y + 0.1) continue
        budget--
        for (let k = 0; k < 4; k++) {
          const speed = 0.52 + 0.61 * force + 0.58 * random()
          const lateral = (random() - 0.5) * 0.22
          emit({
            x: x + fz * lateral,
            z: z - fx * lateral,
            y: surface + 0.009,
            t: time,
            vx: fx * speed + 0.26 * (random() - 0.5),
            vz: fz * speed + 0.26 * (random() - 0.5),
            vy: 0.34 + force * (0.52 + 1.24 * random()),
            r: 0.0015 + 0.0032 * random(),
            natural: true,
          })
          total++
        }
      }
    },
  }
}
