import { rng, clamp, smooth } from './coast.js'
import { minRise, spillingAt, surfaceRise } from './rock-contact.js'
import { pocketSpacing2 } from './beach-flow.js'
import { pageIndex, nearbySources } from './shore-pages.js'
import { cachedSample, seaLevel, tide } from './surf.js'

const smallRadius = Math.cbrt(0.3)
const largeRadius = Math.cbrt(0.7)

// A driven spray source, sampled on the sea side of the mean rock cut.
// Trigger only while the wave rises into the face. Shared shore levels
// determine whether the sampled cell is actually submerged.
export function rockSpray(swash, compact) {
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
  // Discrete droplets torn off a spilling crest. Its longer-lived foam
  // remains in the advected field after the spray has fallen back.
  const lips = cells.filter(
    (c) =>
      c.y < -0.032 &&
      c.y > -0.51 &&
      selected(c) &&
      (c.i >= swash.pageSize ? c.i % 2 === 0 : c.i % 4 === 0 && Math.floor(c.i / w) % 3 === 0),
  )
  // The mouths are the ends of the same irregular paths used by the
  // material. Discard outlets that would drip into a neighboring rock.
  const ledges = []
  for (const lip of swash.rocks.outlets) {
    const { x, y, z, dx, dz } = lip
    const edge = swash.rocks.at(x + dx * 0.042, z + dz * 0.042)
    if (edge && edge[1] > y - 0.01) continue
    // A stationary outlet beyond the basins only needs its wave
    // coefficients once. Still evaluate its height at the current time.
    const wave = swash.local?.(x)?.index(x, z) < 0 ? cachedSample(x, z) : null
    const film = swash.contact?.filmIndex?.(x, y, z) ?? -1
    ledges.push({ ...lip, load: 0, wave, film })
  }
  const nearbyLips = nearbySources(lips, 6)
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
  let lipTotal = 0,
    previous = -1,
    random = rng(53846),
    total = 0
  function reset() {
    previous = -1
    recent.length = 0
    random = rng(53846)
    total = 0
    lipTotal = 0
    drips = 0
    dripRandom = rng(62157)
    for (const a of ledges) a.load = 0
  }
  function step(t, p, add, onBreak, crossing) {
    if (t < previous) reset()
    const dt = previous < 0 ? 0 : Math.min(0.125, t - previous)
    previous = t
    if (!dt) return
    for (const { i, x, z, y, fx, fz, basin, poolIndex, blend, wave } of nearbyLips(p)) {
      if (Math.abs(x - p.x) > 6 || Math.abs(z - p.z) > 6) continue
      let foam = swash.current[4 * i + 2] / 255
      if (basin?.porous) foam += blend * (basin.front[poolIndex] - foam)
      if (foam < 0.56 || random() > dt * (compact ? 1.34 : 2.5) * foam * foam) continue
      const inPool = swash.local(x, z)?.index(x, z) >= 0
      // Both samples are at the same survey point. A moving basin can
      // take it over, in which case the local solver owns the surface.
      const surface = wave && !inPool ? seaLevel(wave, t) : swash.level(x, z, t)
      if (surface < y + 0.044) continue
      if (inPool) {
        if (!spillingAt(swash, i)) continue
      } else {
        const earlier = wave ? seaLevel(wave, t - 0.043) : tide(x, z, t - 0.043)
        if (surface <= earlier) continue
      }
      const speed = 0.45 + random() * 0.74
      for (let j = 0; j < 3; j++) {
        add({
          x: x + 0.078 * (random() - 0.5),
          z: z + 0.071 * (random() - 0.5),
          y: surface + 0.008,
          t,
          vx: (inPool ? 0.75 * swash.velocityX[i] : speed * fx) + 0.18 * (random() - 0.5),
          vz: (inPool ? 0.75 * swash.velocityZ[i] : speed * fz) + 0.18 * (random() - 0.5),
          vy: 0.41 + random() * 1.04,
          r: 0.0017 + 0.0034 * random(),
          natural: true,
        })
        lipTotal++
      }
    }
    for (const a of nearbyLedges(p)) {
      if (Math.abs(a.x - p.x) > 12 || Math.abs(a.z - p.z) > 12) {
        a.load = 0
        continue
      }
      const inside = swash.windowActive && swash.roaming.index(a.x, a.z) >= 0
      const thickness = (a.wave && !inside ? seaLevel(a.wave, t) : swash.level(a.x, a.z, t)) - a.y
      if (thickness > 0.001) {
        a.load = Math.min(1, a.load + dt * 9 * smooth(0, 0.021, thickness))
        continue
      }
      a.load *= Math.exp(-dt * (2.85 - 0.94 * a.flow + 0.42 * a.shade))
      // Returning spray also wets exposed outlets. Sample only transient
      // film, above the whole contact band, never the permanent stain.
      if (a.film >= 0 && thickness < -0.13) {
        a.load = Math.max(a.load, 0.28 * smooth(0.26, 0.93, swash.contact.dose[a.film]))
      }
      if (a.load < 0.055 || thickness > -0.012 || Math.abs(a.x - p.x) > 10 || Math.abs(a.z - p.z) > 10)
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
      recent.push(hit)
      onBreak?.(hit)
      // The wall turns the flow into a fan. Opposing sheets throw a
      // much shorter spray to both sides of their line of contact.
      const n = 4 + Math.round((wall ? 28 : 15) * power * (compact ? 0.7 : 1))
      const speed = Math.sqrt(power)
      for (let j = 0; j < n; j++) {
        const offset = (random() - 0.5) * 0.17
        const scatter = speed * (wall ? -0.54 + random() * 1.31 : (random() - 0.5) * 1.18)
        const lateral = along + (random() - 0.5) * speed * (wall ? 0.79 : 1.16)
        const lift = random()
        // High, fine drops peel off the travelling crest. Heavy drops
        // fall close to the slower line where both currents met.
        const across = hit.drift + scatter + hit.roll * lift * lift * 0.72
        // Cap the heavy drops that return momentum to the solver at
        // the jet speed. Only the fine spray clears the jet itself.
        const vertical = wall ? 1.33 + 1.27 * lift : (0.74 + 2.48 * lift) * 0.62
        const drop = {
          x: x - nz * offset,
          y: y + 0.009,
          z: z + nx * offset,
          t: t + random() * 0.038,
          vx: nx * across - nz * lateral,
          vz: nz * across + nx * lateral,
          vy: Math.min(speed * (wall ? 2.6 : 2), up + speed * vertical),
          r: wall
            ? 0.0016 + 0.0041 * speed * random()
            : 0.0028 + (0.011 - 0.0046 * lift) * speed * random(),
          natural: true,
        }
        // A loaded jet tears the larger beads into pairs along the seam.
        // Split volume and return impulse without advancing the site RNG.
        if (power > 0.32 && drop.r > 0.0045 && j % 2 === 0) {
          const lateralKick = (offset < 0 ? -1 : 1) * 0.22 * speed
          const radius = drop.r
          const satellite = {
            ...drop,
            vx: drop.vx - nz * lateralKick,
            vz: drop.vz + nx * lateralKick,
            vy: drop.vy * 0.82,
            r: radius * smallRadius,
            impulse: 0.3 * radius,
          }
          drop.r = radius * largeRadius
          drop.impulse = 0.7 * radius
          drop.vx += nz * lateralKick * (3 / 7)
          drop.vz -= nx * lateralKick * (3 / 7)
          add(satellite)
          total++
        }
        add(drop)
        total++
      }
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
    // jets take precedence through the shared spacing and spray budget.
    for (const pool of shelves) {
      const front = pool.roller?.front || pool.churn
      if (!front?.layer) continue
      for (const layer of front.layers) {
        if (layer.t <= t - dt + 1e-6 || layer.t > t + 1e-6 || !layer.sill.power) continue
        const { x, z, nx, nz, power, side } = layer.sill
        if ((x - p.x) ** 2 + (z - p.z) ** 2 > 36) continue
        const i = pool.index(x, z)
        if (i < 0 || pool.weight[i] < 1 || pool.solid[i] || pool.model.depth[i] < 0.01) continue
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
      const nearby = 1 - 0.75 * smooth(2, 8, Math.hypot(x - p.x, z - p.z))
      // A strong local impact gets one burst even if the rising front
      // crosses this face in a single tick. Only sample weaker spray.
      const strike = drive > 0.19 && nearby > 0.75
      if (!strike && (drive <= 0 || random() > clamp(k * dt * drive * nearby))) continue
      if (drive > 0.19) {
        const power = clamp(drive * (0.86 + 0.38 * Math.max(0, incoming) + 0.14 * collision))
        const along = clamp(0.49 * (nx * vz - nz * vx), -0.75, 0.75)
        burst(x + 0.063 * nx, level, z + 0.063 * nz, power, nx, nz, along, true, rise)
        continue
      }
      const n = 2 + Math.floor(random() * 6.4 * drive)
      for (let j = 0; j < n; j++) {
        const outward = -0.31 + random() * 0.92
        const v = (random() - 0.5) * 0.66
        add({
          x: x + 0.047 * nx + 0.061 * (random() - 0.5),
          y: level,
          z: z + 0.047 * nz + 0.061 * (random() - 0.5),
          t,
          vx: nx * outward - nz * v,
          vz: nz * outward + nx * v,
          vy: Math.min(1.5 * impact, (0.64 + 2.28 * random()) * (0.67 + 0.57 * drive)),
          r: 0.0017 + 0.0048 * random() * Math.sqrt(drive),
          natural: true,
        })
        total++
      }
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
    get lipTotal() {
      return lipTotal
    },
    get total() {
      return total
    },
  }
}
