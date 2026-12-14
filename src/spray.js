import { rng, clamp, smooth } from './coast.js'
import { pageIndex, nearbySources } from './shore-pages.js'
import { tide } from './surf.js'

// A driven spray source, sampled on the sea side of the mean rock cut.
// Trigger only while the wave rises into the face. Shared shore levels
// determine whether the sampled cell is actually submerged.
export function rockSpray(swash, compact) {
  const selected = (c) => !swash.pageSize || pageIndex(c.x, c.z) === +(c.i >= swash.pageSize)
  const sites = []
  const { w, cells, flow } = swash
  const data = flow.map.image.data
  for (const cell of cells) {
    const { i, x, y, z, fx, fz } = cell
    if (y > 0.17 || flow.distance[i] !== 1 || !selected(cell)) continue
    const nx = (data[i * 4] - 128) / 127,
      nz = (data[i * 4 + 1] - 128) / 127
    if (nx * fx + nz * fz > 0.32) continue
    sites.push({ i, x, y, z, nx, nz })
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
    ledges.push({ ...lip, load: 0 })
  }
  const nearbyLips = nearbySources(lips, 6)
  const nearbySites = nearbySources(sites, 10)
  const nearbyLedges = nearbySources(ledges, 12, (a) => {
    a.load = 0
  })
  let dripRandom = rng(62157)
  let drips = 0
  let lipTotal = 0,
    previous = -1,
    random = rng(53846),
    total = 0
  function reset() {
    previous = -1
    random = rng(53846)
    total = 0
    lipTotal = 0
    drips = 0
    dripRandom = rng(62157)
    for (const a of ledges) a.load = 0
  }
  function step(t, p, add) {
    if (t < previous) reset()
    const dt = previous < 0 ? 0 : Math.min(0.125, t - previous)
    previous = t
    if (!dt) return
    for (const { i, x, z, y, fx, fz } of nearbyLips(p)) {
      if (Math.abs(x - p.x) > 6 || Math.abs(z - p.z) > 6) continue
      const foam = swash.current[4 * i + 2] / 255
      if (foam < 0.56 || random() > dt * (compact ? 1.34 : 2.5) * foam * foam) continue
      const surface = swash.level(x, z, t)
      const inPool = swash.local(x)?.index(x, z) >= 0
      if (
        surface < y + 0.044 ||
        (inPool ? swash.contact.signal[4 * i + 3] < 134 : surface <= tide(x, z, t - 0.043))
      )
        continue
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
      const thickness = swash.level(a.x, a.z, t) - a.y
      if (thickness > 0.001) {
        a.load = Math.min(1, a.load + dt * 9 * smooth(0, 0.021, thickness))
        continue
      }
      a.load *= Math.exp(-dt * (2.65 - 0.98 * a.flow))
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
      const speed = 0.062 + 0.37 * arriving
      add({
        x,
        z,
        y: a.y + 0.002,
        t,
        vx: a.dx * speed,
        vz: a.dz * speed,
        vy: -0.09 - dripRandom() * 0.17,
        r: 0.0019 + arriving * (0.0016 + dripRandom() * 0.003),
        natural: true,
      })
      drips++
    }
    const k = compact ? 11 : 17
    for (const { x, y, z, i, nx, nz } of nearbySites(p)) {
      if (Math.abs(x - p.x) > 10 || Math.abs(z - p.z) > 10) continue
      const nearby = 1 - 0.75 * smooth(2, 8, Math.hypot(x - p.x, z - p.z))
      const contact = swash.surge[i]
      if (contact < 0.15) continue
      const level = swash.level(x, z, t)
      if (level < y + 0.019) continue
      const rise =
        swash.local(x)?.index(x, z) >= 0
          ? (swash.contact.signal[4 * i + 3] - 128) / 252
          : (level - tide(x, z, t - 0.049)) / 0.049
      const bend =
        2 * level -
        swash.level(x + nx * 0.165, z + nz * 0.165, t) -
        swash.level(x - nx * 0.165, z - nz * 0.165, t)
      const collision = swash.current[4 * i + 3] / 255
      const drive = clamp(
        smooth(0.05, 0.36, rise) *
          smooth(-0.06, 0.155, level) *
          contact *
          (0.67 + 0.34 * collision + 0.48 * smooth(0.001, 0.044, bend)),
      )
      if (random() > clamp(k * dt * drive * nearby)) continue
      const n = 2 + Math.floor(random() * 6.4 * drive)
      for (let j = 0; j < n; j++) {
        const outward = 0.14 + random() * 0.87
        const v = (random() - 0.5) * 0.66
        add({
          x: x + 0.047 * nx + 0.061 * (random() - 0.5),
          y: level,
          z: z + 0.047 * nz + 0.061 * (random() - 0.5),
          t,
          vx: nx * outward - nz * v,
          vz: nz * outward + nx * v,
          vy: (0.64 + 2.28 * random()) * (0.67 + 0.57 * drive),
          haze: j === 0 && drive > 0.09 ? 0.32 + 0.88 * drive : 0,
          r: 0.0025 + 0.0073 * random() * Math.sqrt(drive),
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
