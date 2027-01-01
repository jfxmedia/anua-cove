import { rng, clamp, smooth } from './coast.js'
import { minRise, surfaceRise } from './rock-contact.js'
import { showerAt, groundLoad, leafLoad } from './rain-cycle.js'
import { crownClosure } from './crown-cover.js'
import { pocketSpacing2 } from './beach-flow.js'
import { pageIndex, nearbySources } from './shore-pages.js'
import { fixedTide, seaLevel, tide } from './surf.js'

// Water impacts and gravity-driven drainage share a survey of the rock cut.
// Trigger only while the wave rises into the face. Shared shore levels
// determine whether the sampled cell is actually submerged.
export function rockSpray(swash, compact, crowns) {
  const selected = (c) => !swash.pageSize || pageIndex(c.x, c.z) === +(c.i >= swash.pageSize)
  const sites = []
  const { w, cells, flow } = swash
  const data = flow.map.image.data
  for (const cell of cells) {
    const { i, x, y, z } = cell
    if (y > 0.17 || flow.distance[i] !== 1 || !selected(cell)) continue
    const dx = data[i * 4] - 128,
      dz = data[i * 4 + 1] - 128
    const length = Math.hypot(dx, dz)
    if (length < 1) continue
    const nx = dx / length,
      nz = dz / length
    // The mean wave direction can point away from a face that is
    // struck by the return or by a jet diverted around another rock.
    // The shore solver has already turned the velocity at the wall.
    // Sample one cell into the water along the dominant normal, without
    // jumping a corner or wrapping onto another survey row.
    const step = Math.abs(nx) > Math.abs(nz) ? Math.sign(nx) : w * Math.sign(nz)
    const j = i + step
    const upstream =
      flow.distance[j] > 1 &&
      swash.advected?.[j] &&
      (Math.abs(step) === w
        ? Math.floor(i / swash.pageSize) === Math.floor(j / swash.pageSize)
        : Math.floor(j / w) === Math.floor(i / w))
        ? j
        : i
    sites.push({ i, upstream, x, y, z, nx, nz, wave: cell.wave })
  }
  // The mouths are the ends of the same irregular paths used by the
  // material. Discard outlets that would drip into a neighboring rock.
  const ledges = []
  for (const lip of swash.rocks.outlets) {
    const { x, y, z, dx, dz } = lip
    const edge = swash.rocks.at(x + dx * 0.042, z + dz * 0.042)
    if (edge && edge[1] > y - 0.01) continue
    // The outlet is fixed, not its water source. Cache only the offshore
    // coefficients; the creek can cover a lip beyond the coastal grids.
    const offshore = lip.rainOnly ? null : fixedTide(x, z)
    const film = lip.rainOnly ? -1 : swash.contact?.filmIndex?.(x, y, z) ?? -1
    const catchment = lip.catchesRain ? 1 - .58 * crownClosure(crowns, x, y, z) : 0
    ledges.push({ ...lip, load: 0, offshore, film, catchment })
  }
  const nearbySites = nearbySources(sites, 10)
  const nearbyLedges = nearbySources(ledges, 12, (a) => {
    a.load = 0
  })
  // One event for a connected patch of breaking water, even where
  // several rock probes are taking the same wave.
  const recent = []
  const basins = [swash.pool, swash.sand, swash.roaming].filter((pool) => pool?.breaker)
  const shelves = [...basins, swash.spring].filter(Boolean)
  let dripRandom = rng(62157)
  let drips = 0
  let previous = -1,
    random = rng(53846),
    contacts = 0
  function reset() {
    previous = -1
    recent.length = 0
    random = rng(53846)
    contacts = 0
    drips = 0
    dripRandom = rng(62157)
    for (const a of ledges) a.load = 0
  }
  function step(t, p, add, onBreak, crossing) {
    if (t < previous) reset()
    const dt = previous < 0 ? 0 : Math.min(0.125, t - previous)
    previous = t
    if (!dt) return
    // Match stoneRain's film in the material. A brief tail drains from
    // saturated channels, while moisture in the pits alone cannot drip.
    for (const a of nearbyLedges(p)) {
      if (Math.abs(a.x - p.x) > 12 || Math.abs(a.z - p.z) > 12) {
        a.load = 0
        continue
      }
      const rain = showerAt(t, a.x, a.z)
      const draining = Math.max(rain, .24 * smooth(.32, 1, leafLoad(t, a.x, a.z))) *
        smooth(.04, .42, groundLoad(t, a.x, a.z) + .28 * rain)
      if (a.rainOnly && !draining && !a.load) continue
      const thickness = swash.level(a.x, a.z, t, a.offshore) - a.y
      if (thickness > 0.001) {
        a.load = a.rainOnly ? 0 : Math.min(1, a.load + dt * 9 * smooth(0, 0.021, thickness))
        continue
      }
      a.load *= Math.exp(-dt * (2.85 - 0.94 * a.flow + 0.42 * a.shade))
      if (a.catchment && draining) {
        const distance2 = (a.x - p.x) ** 2 + (a.z - p.z) ** 2
        const feed = .34 * draining * a.catchment * (1 - smooth(9, 36, distance2))
        a.load = Math.max(a.load, feed)
      }
      if (a.rainOnly && a.load < .055) a.load = 0
      // Climbing sheets also wet exposed outlets. Sample only transient
      // film, above the whole contact band, never the permanent stain.
      if (a.film >= 0 && thickness < -0.13) {
        a.load = Math.max(a.load, 0.28 * smooth(0.26, 0.93, swash.contact.dose[a.film]))
      }
      if (!add || a.load < 0.055 || thickness > -0.012 || Math.abs(a.x - p.x) > 10 || Math.abs(a.z - p.z) > 10)
        continue
      const phase = 3.15 * t + 0.53 * Math.sin(1.45 * t + 11 * a.shade) + 23 * a.shade
      const crest = Math.max(0, 0.34 + 0.66 * Math.cos(a.phase + phase))
      const arriving = a.flow * a.load * (0.34 + 0.66 * crest * crest)
      if (dripRandom() > dt * 17 * arriving) continue
      const offset = 0.005 * (dripRandom() - 0.5)
      const x = a.x + 0.026 * a.dx - offset * a.dz,
        z = a.z + 0.026 * a.dz + offset * a.dx
      if (swash.level(x, z, t) > a.y - 0.011) continue
      const speed = 0.041 + 0.22 * arriving
      add({
        x,
        z,
        y: a.y + 0.002,
        t,
        vx: a.dx * speed,
        vz: a.dz * speed,
        vy: -0.09 - dripRandom() * 0.17,
        r: 0.00135 + arriving * (0.0013 + dripRandom() * 0.0018),
        natural: true,
      })
      drips++
    }
    while (recent.length && t - recent[0].t >= 0.19) recent.shift()
    function burst(x, y, z, power, nx, nz, along, wall, rise = 0, contact) {
      if (recent.length >= (compact ? 9 : 16)) return
      for (const hit of recent) {
        if ((x - hit.x) ** 2 + (z - hit.z) ** 2 < pocketSpacing2) return
      }
      // The meeting can lie between survey cells on a steep front.
      // Launch from the actual waterline. The moving sea can rise
      // faster than the packed rate, while solved pools supply their
      // own rise because they only store their latest surface.
      if (swash.level) {
        y = swash.level(x, z, t)
        const moving = (y - swash.level(x, z, t - 1 / 30)) * 30
        rise = Math.max(rise, moving)
      }
      const up = clamp(rise, 0, 1.35)
      const hit = {
        x,
        y,
        z,
        t,
        power,
        nx,
        nz,
        along,
        wall,
        up,
        drift: clamp(contact?.drift ?? 0, -0.88, 0.88),
        roll: contact?.roll ?? 0,
        incoming: contact?.incoming,
        returning: contact?.returning,
      }
      contacts++
      recent.push(hit)
      onBreak?.(hit)
    }
    for (const pool of basins) {
      if (pool.breaker.time <= t - dt + 1e-6) continue
      const hits = pool.strikeHistory.length ? pool.strikeHistory : [pool.breaker]
      for (const contact of hits) {
        const { time, power, x, z, nx, nz, rise } = contact
        if (time <= t - dt + 1e-6 || time > t + 1e-6 || (x - p.x) ** 2 + (z - p.z) ** 2 > 36) continue
        const i = pool.index(x, z)
        if (i < 0 || pool.model.depth[i] < 0.01) continue
        const along = 0.38 * (nx * pool.model.v[i] - nz * pool.model.u[i])
        // burst resolves the shared waterline after its spacing and budget checks.
        const fallback = swash.level ? 0 : pool.level(x, z, t)
        burst(x, fallback, z, power, nx, nz, along, false, rise, contact)
      }
    }
    for (let c = crossing; c; c = c.next) {
      const { x, y, z, power, nx, nz, along } = c
      burst(x, y, z, power, nx, nz, along, false, c.rise, c)
    }
    // Consume each newly solved spill once. Existing strikes and crossing
    // jets take precedence through the shared spacing and event budget.
    for (const pool of shelves) {
      const front = pool.roller?.front || pool.churn
      if (!front?.layer) continue
      for (const layer of front.layers) {
        if (layer.t <= t - dt + 1e-6 || layer.t > t + 1e-6 || !layer.sill.power) continue
        const { x, z, nx, nz, power, side } = layer.sill
        if ((x - p.x) ** 2 + (z - p.z) ** 2 > 36) continue
        const i = pool.index(x, z)
        if (i < 0 || pool.weight[i] <= 0 || pool.solid[i] || pool.model.depth[i] < 0.01) continue
        burst(x, pool.waterline[i], z, 0.63 * power, nx, nz, 0.42 * side, false, 0, layer.sill)
      }
    }
    const k = compact ? 11 : 17
    for (const { x, y, z, i, upstream, nx, nz, wave } of nearbySites(p)) {
      if (Math.abs(x - p.x) > 10 || Math.abs(z - p.z) > 10) continue
      const contact = swash.surge[i]
      if (contact < 0.15) continue
      const vx = swash.velocityX[i],
        vz = swash.velocityZ[i]
      let incoming = -nx * vx - nz * vz
      if (upstream !== i) {
        const bed = swash.contact.signal[4 * upstream + 2] * (1.12 / 255) - 0.66
        if (swash.previousHeight[upstream] > bed + 0.009)
          incoming = Math.max(incoming, -nx * swash.velocityX[upstream] - nz * swash.velocityZ[upstream])
      }
      // Even a fast vertical surge needs about 2 mm of normal velocity head.
      if (incoming <= 0.19) continue
      const inPool = swash.local(x, z)?.index(x, z) >= 0
      const level = wave && !inPool ? seaLevel(wave, t) : swash.level(x, z, t)
      if (level < y + 0.019) continue
      const rise = inPool
        ? surfaceRise(swash.contact.signal, i)
        : (level - (wave ? seaLevel(wave, t - 0.049) : tide(x, z, t - 0.049))) / 0.049
      // A falling wave or a level below the drive threshold contributes
      // exactly zero. Avoid two extra height samples on the receding face.
      if (rise <= minRise) continue
      const bend =
        2 * level -
        swash.level(x + nx * 0.165, z + nz * 0.165, t) -
        swash.level(x - nx * 0.165, z - nz * 0.165, t)
      const collision = swash.current[4 * i + 3] / 255
      // Part of the incoming velocity has already been turned up the wall.
      const impact = Math.hypot(incoming, rise)
      const drive = clamp(
        smooth(minRise, 0.32, rise) *
          smooth(0.019, 0.095, level - y) *
          smooth(0.19, 0.37, impact) *
          contact *
          (0.67 + 0.34 * collision + 0.48 * smooth(0.001, 0.044, bend)),
      )
      if (drive <= 0.19) continue
      const nearby = 1 - 0.75 * smooth(2, 8, Math.hypot(x - p.x, z - p.z))
      // Keep one hit even for a short-lived nearby impact. Thin distant events.
      if (nearby <= 0.75 && random() > clamp(k * dt * drive * nearby)) continue
      const power = clamp(drive * (0.86 + 0.38 * Math.max(0, incoming) + 0.14 * collision))
      const along = clamp(0.49 * (nx * vz - nz * vx), -0.75, 0.75)
      burst(x + 0.063 * nx, level, z + 0.063 * nz, power, nx, nz, along, true, rise)
    }
  }
  return {
    reset,
    step,
    sites,
    ledges,
    get drips() {
      return drips
    },
    get contacts() {
      return contacts
    },
  }
}
