import { Float32BufferAttribute, Vector3 } from 'three'
import { rng } from './coast.js'
import { trunk } from './collisions.js'
import { geometry } from './geometry.js'

// Pterocarpus officinalis. A young tree and two recruits on the low bench
// inside the west bend, not in the current or on the exposed beach.
// https://ctfs.si.edu/PanamaAtlas/findinfo.php?leng=spanish&specid=1174
// x, z, height, bearing, radius. Independent of the main scatter seed.
export const sangrillos = [
  [4.8, 12.2, 5.86, -0.54, 0.149],
  [4.25, 13.7, 1.73, 2.83, 0.032],
  [5.18, 13.6, 1.06, 1.16, 0.019],
]

const { PI, cos, sin } = Math
const reach = (p, a, run, rise) =>
  new Vector3(p.x + run * cos(a), p.y + rise, p.z + run * sin(a))

// Glossy, alternate, oblong leaflets. Reuse the nine-leaflet plate from
// tools/ridge-leaves.mjs, splitting on its painted midrib to stagger the two
// sides. They share the same bend and wind at the spine and terminal blade.
// https://sura.ots.ac.cr/florula4/find_sp3.php?key_species_code=LS001143
function spray() {
  const p = [], uv = [], indices = [], colors = [], breeze = []
  for (const side of [-1, 1]) {
    for (const v of [0.02, 0.12, 0.34, 0.555, 0.65, 1]) {
      // Shift the texture coordinates, not the geometry: the seam must
      // stay closed under both static bending and gust deformation.
      const sample = v >= 0.12 && v < 0.65 ? v - side * 0.033 : v
      const axis = 0.5 + 0.028 * sin(6 * (sample - 0.02))
      const x = v - 0.02
      const first = p.length / 3
      for (const edge of [0, 1]) {
        const z = side * edge * 0.5
        p.push(x, -0.18 * x * x - edge * (0.08 + z * 0.08) * sin(PI * v), z)
        uv.push((edge ? 0.5 + z : axis) * 0.5, 0.5 + 0.5 * sample)
        const gain = 0.82 + v * 0.19
        colors.push(gain, gain, gain)
        breeze.push(Math.min(1, x * x + z * z))
      }
      if (v > 0.02) {
        const a = first - 2, b = first - 1
        if (side > 0) indices.push(a, b, first, b, first + 1, first)
        else indices.push(b, a, first, first, first + 1, b)
      }
    }
  }
  const g = geometry(p, indices, uv, colors)
  g.setAttribute('breeze', new Float32BufferAttribute(breeze, 1))
  return g
}

// Narrow plank buttresses, unlike a mangrove's arched stilt roots.
// https://data.fs.usda.gov/research/pubs/iitf/bw_iitf_1964_wadsworth001.pdf#page=216
// Cross-sections run from below the soil, round the ridge and back down.
// Sample the local terrain along each fin; submerge its toe in the bank.
function buttress(skin, ground, base, angle, span, height, curl) {
  const { positions, indices, colors, uv } = skin
  const nx = -sin(angle), nz = cos(angle)
  const profile = [[-1, 0], [-0.52, 0.84], [0, 1], [0.52, 0.84], [1, 0]]
  for (const t of [0, 0.15, 0.32, 0.54, 0.79, 1]) {
    const bend = curl * sin(t * PI)
    const x = base.x + t * span * cos(angle) + nx * bend
    const z = base.z + t * span * sin(angle) + nz * bend
    const ridge = height * (0.7 * (1 - t) ** 4 + 0.3 * (1 - t)) - 0.035
    const width = 0.107 - 0.09 * t
    const y = ground(x, z)
    for (let j = 0; j < profile.length; j++) {
      const [s, h] = profile[j]
      const i = positions.length / 3
      const dy = h * (ridge + 0.083) - 0.083
      positions.push(x + nx * width * s, y + dy, z + nz * width * s)
      uv.push(angle + (t * span + s * width) / 0.86, -dy / 0.86)
      const tone = (0.49 + 0.36 * h) * (1 - 0.27 * t)
      colors.push(tone, tone * 0.95, tone * 0.79)
      if (t && j) {
        const prior = i - profile.length
        indices.push(prior - 1, prior, i, prior - 1, i, i - 1)
      }
    }
  }
}

export function sangrilloStand(env, wood, leaf, ground, stampCrown, distant) {
  env.meshes.sangrillo ??= spray()
  const canopy = (env.birdCanopy ??= [])
  for (const [x, z, height, bearing, radius] of sangrillos) {
    const random = rng(Math.round(x * 10000) + Math.round(z * 100))
    const range = (lo, hi) => lo + random() * (hi - lo)
    const tree = height > 3
    const base = new Vector3(x, ground(x, z), z)
    const crown = reach(base, bearing, height * 0.12, height)
    const bark = [0.9, 0.83, 0.74]
    // The existing broad, rounded silhouette is sufficient beyond 60 m.
    if (distant) distant.ridge('gumbo', x, base.y, z, height, bearing)
    stampCrown?.(crown.x, crown.z, crown.y, height * 0.38)
    env.canopy?.crown?.(crown.x, crown.z, crown.y, height * 0.38)
    function branch(path, radii, sides, fluted = false) {
      wood.grow(path, radii, sides, bark, random() * 6, fluted)
      for (let j = 1; j < path.length; j++)
        canopy.push({ kind: 'wood', crown, a: path[j - 1], b: path[j], radius: radii[j - 1] })
    }

    const fork = reach(base, bearing, height * 0.037, height * 0.43)
    const knee = base.clone().lerp(fork, 0.41)
    knee.x -= radius * 0.41
    const foot = reach(base, bearing, 0, -radius - 0.05)
    env.colliders.push(trunk(x, z, fork.x - x, fork.z - z, radius, crown.y, 'tree'))
    if (tree) {
      for (let j = 0; j < 5; j++) {
        const angle = bearing + j * PI * 0.4 + range(-0.17, 0.17)
        const span = range(0.71, 1.08), rise = range(1.08, 1.51)
        buttress(wood.skin, ground, base, angle, span, rise, range(-0.058, 0.058))
        // The low distal ridge becomes step-height; only the tall blade
        // blocks the walker. Leave the ground between blades accessible.
        const length = span * 0.55
        env.colliders.push(
          trunk(x, z, length * cos(angle), length * sin(angle), 0.094, base.y + rise, 'tree', base.y - 0.08),
        )
      }
    }

    function shoot(start, angle) {
      const span = tree ? range(0.37, 0.57) : height * 0.17
      const tip = reach(start, angle, span, range(0.26, 0.77) * span)
      branch([start, tip], [0.009, 0.002], 4)
      const count = tree ? 6 : 4
      for (let j = 0; j < count; j++) {
        const t = (j + 1) / count
        const p = start.clone().lerp(tip, t)
        const a = angle + (j % 2 ? 1 : -1) * range(0.81, 1.56) * (1 - 0.48 * t)
        const pitch = range(-0.63, 0.04) + 0.49 * t
        const size = range(0.272, 0.357) * (tree ? 1 : 0.81)
        const tint = range(0.78, 1.05)
        const color = [tint * (0.74 + 0.24 * t), tint, tint * 0.91]
        env.batch('sangrillo', leaf, p.x, p.y, p.z, size, size, size * 0.77, -a, color, true, false, pitch)
      }
    }

    for (let i = 0; i < (tree ? 5 : 3); i++) {
      const a = bearing + 2.4 * i + range(-0.21, 0.21)
      const spread = height * range(0.16, 0.255)
      const end = reach(crown, a, spread, -height * (i ? range(0.12, 0.38) : 0.04))
      const mid = fork.clone().lerp(end, 0.49)
      mid.y -= 0.11 * spread
      mid.z += 0.16 * spread
      const width = radius * 0.45
      if (!i) {
        const radii = [1.52 * radius, 1.37 * radius, radius, 0.83 * radius, width, tree ? 0.01 : 0.008]
        branch([foot, base, knee, fork, mid, end], radii, tree ? 14 : 7, tree)
      } else {
        const socket = fork.clone().lerp(knee, i * 0.054)
        branch([socket, mid, end], [width, width * 0.57, 0.008], tree ? 7 : 5)
      }
      shoot(end, a)
      for (let j = 0; j < (tree ? 3 : 1); j++) {
        const start = mid.clone().lerp(end, (j - 1) * 0.29 + 0.33)
        const dir = a + (j % 2 ? -1 : 1) * range(0.84, 1.86)
        const tip = reach(start, dir, spread * range(0.29, 0.61), spread * range(0.11, 0.49))
        branch([start, tip], [tree ? 0.023 : 0.008, 0.007], 5)
        shoot(tip, dir - 0.85)
        if (tree) shoot(tip, dir + 0.85)
      }
    }
  }
}
