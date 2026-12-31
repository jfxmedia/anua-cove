import { bankSite } from './creek-site.js'
import { Vector3 } from 'three'
import { crossing, islandSurvey, land, rng } from './coast.js'
import { nearestTrail } from './mountain.js'
import { foliageBed } from './botany.js'
const { abs, sin, cos, PI } = Math

// Pockets of finer growth at shaded tree feet and along the two verges.
// Keep open stretches of bare mineral soil between the drifts.
export function forestFloor(env, hosts) {
  const rand = rng(80192),
    { leaf, finish } = foliageBed(env)
  const stats = { maidenhairs: 0, spikemoss: 0, litter: 0 }
  function plant(x, z, kind, scale, pocket) {
    const margin = abs(x - crossing(z))
    if (z < 16 || z > 56 || (z < 23 && x > 2 && x < 12) || islandSurvey(x, z) < 0.61) return
    const fallen = kind === 'fallen',
      low = kind === 'spike'
    if (!fallen && margin < 0.55 + 0.12 * sin(z * 1.63)) return
    // Some shoots in crowded verge drifts belong to the adjacent shaded bank.
    // Test the original root first so the same shoots grow, with the same seed
    // and frond budget. If a bank site is obstructed, leave its shoot in place.
    if (pocket) {
      const [X, Z] = pocket
      const ground = land(X, Z)
      if (
        ground > 0.85 &&
        abs(X - crossing(Z)) > 1.1 &&
        (nearestTrail(X, Z)?.distance ?? 6) > 1.1 &&
        !env.colliders.some(
          o =>
            (o.bottom ?? -Infinity) < ground + 0.35 &&
            (X - o.x) ** 2 + (Z - o.z) ** 2 < (0.25 + Math.max(o.rx, o.rz)) ** 2,
        )
      ) {
        x = X
        z = Z
      }
    }
    if (!fallen) [x, z] = bankSite(x, z, 0.12)
    const y = land(x, z)
    const root = new Vector3(x, fallen ? y + 0.006 : y - 0.017, z)
    const a = rand() * 2 * PI
    if (fallen) {
      const l = scale * (0.093 + 0.168 * rand())
      const hue = rand()
      leaf(
        root,
        kind,
        a,
        l,
        l * (0.18 + 0.14 * rand()),
        0.008 + 0.14 * rand(),
        0.19,
        [0.64 + rand() * 0.55, 0.48 + 0.81 * hue, 0.36 + 0.69 * hue],
        {
          steps: 3,
          fold: 0.09 + rand() * 0.42,
          flex: 0,
          wind: 0,
          ground: true,
        },
      )
      stats.litter++
      return
    }
    const n = low ? 5 : 7
    const hue = rand()
    const tint = low ? [0.45 + 0.21 * hue, 0.73 + 0.23 * hue, 0.71] : [0.82 + 0.47 * hue, 1.28, 0.88]
    // Adiantum latifolium has a dark purple-brown stipe. Tint the basal
    // stalk below the first green pinnae on its existing atlas plate.
    const baseTint = low ? tint : [0.32 * tint[0], 0.16 * tint[1], 0.43 * tint[2]]
    for (let j = 0; j < n; j++) {
      const l = scale * (low ? 0.103 + 0.094 * rand() : 0.321 + 0.215 * rand())
      leaf(
        root,
        kind,
        a + j * 2.39996,
        l,
        l * (low ? 0.17 : 0.166),
        // Spikemoss creeps over the contour below the arching fern fans.
        low ? 0.77 + 0.02 * j : 0.82 + (0.63 * j) / n,
        low ? 0.78 + 0.14 * rand() : 0.73 + 0.88 * rand(),
        tint,
        {
          baseTint,
          ground: low,
          steps: low ? 3 : 5,
          cols: low ? 1 : 2,
          twist: rand() * 1.25 - 0.64,
          fold: -0.21,
          wind: low ? 0.03 : 0.14,
          swerve: rand() * 0.42 - 0.21,
          flex: low ? 0.38 : 1,
        },
      )
    }
    if (low) stats.spikemoss++
    else stats.maidenhairs++
  }
  function drift(x, z, r, n, humid, bank) {
    const phase = rand() * PI
    for (let j = 0; j < n; j++) {
      const a = rand() * 2 * PI,
        d = rand() ** 0.69,
        u = d * r * cos(a),
        v = d * r * 0.54 * sin(a)
      const kind = humid && j % 4 === 0 ? 'maidenhair' : humid && j % 3 === 0 ? 'spike' : 'fallen'
      // Maidenhair follows a longer rhizome; spikemoss stays in a smaller
      // broken mat. Both use the same seeded scatter as the parent drift.
      let pocket
      if (bank && kind !== 'fallen' && j % 5 < 3) {
        const [bx, bz, angle] = bank
        const along = u * (kind === 'spike' ? 0.38 : 0.7)
        const across = v * 0.48 + 0.16 * sin(3 * along)
        pocket = [
          bx + along * cos(angle) - across * sin(angle),
          bz + along * sin(angle) + across * cos(angle),
        ]
      }
      plant(
        x + u * cos(phase) - v * sin(phase),
        z + u * sin(phase) + v * cos(phase),
        kind,
        1.23 - 0.53 * d,
        pocket,
      )
    }
  }
  for (const h of hosts) {
    if (h.z < 16 || h.z > 56) continue
    drift(h.x, h.z, 0.84 + rand() * 0.85, 14, rand() > 0.38)
  }
  // Optional fourth entry: an unplanted wet-soil pocket under the next crown,
  // surveyed as [x, z, bank bearing]. Leave intervening stretches as litter.
  for (const [z, side, spread, bank] of [
    [16.8, -1, 0.82],
    [18.2, 1, 1.34],
    [20.7, -1, 1.15, [-4.5, 22.25, 0.6]],
    [21.8, 1, 1.07],
    [24.2, -1, 1.5, [-4.75, 25.25, -0.9]],
    [26.3, 1, 1.64, [2.5, 25.5, 1.1]],
    [28.2, -1, 1.31],
    [31.1, 1, 1.27, [3.75, 30.25, 0.35]],
    [32.3, 1, 1.39],
    [34.6, -1, 0.93, [-3.5, 36.25, -0.55]],
    [37.2, 1, 1.41],
    [39, -1, 1.24],
    [42.8, 1, 1.13],
    [44.8, -1, 0.96],
    [46.2, -1, 1.25],
    [49.4, 1, 1.64],
    [52.6, -1, 1.52],
    [54.8, 1, 1.1],
  ]) {
    drift(crossing(z) + side * 0.92, z, spread, 43, true, bank)
    drift(crossing(z) - side * 0.62, z + 0.77, 0.84, 13, false)
  }
  finish('Fern banks and leaf litter', 11, false)
  return stats
}
