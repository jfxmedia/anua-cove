import { Mesh, Vector3, DoubleSide, Raycaster } from 'three'
import { onTree } from './lianas.js'
import { islandSurvey, crossing, rng } from './coast.js'
import { foliageBed } from './botany.js'
import { shellOrchid } from './shell-orchid.js'
const { cos, sin, PI, abs, floor, min, max } = Math
const turn = 2.399963
const outward = (a, d) => new Vector3(d * cos(a), 0, d * sin(a))

// Attach to the generated triangles. Palm centres wander and the radius
// changes on every ring. A circular offset from the collider would float.
function onPalm(host, t, a) {
  const { start, sides, rings, bark } = host
  const u = ((((0.25 - a / (2 * PI)) % 1) + 1) % 1) * sides,
    v = t * rings
  const i = floor(u),
    j = floor(v),
    x = u - i,
    y = v - j
  const point = (s, r) => new Vector3().fromArray(bark, 3 * (start + (j + r) * (sides + 1) + i + s))
  return point(0, 0)
    .multiplyScalar(1 - max(x, y))
    .addScaledVector(point(1, 1), min(x, y))
    .addScaledVector(x > y ? point(1, 0) : point(0, 1), abs(x - y))
}
function barkSampler(meshes) {
  const stems = {},
    ray = new Raycaster(),
    up = new Vector3(0, 1, 0)
  return (host, height, a) => {
    const t = height / host.h
    if (host.bark) return onPalm(host, t, a)
    // Probe from the centre of the measured fork, in model space, once
    // at planting time. Reject a miss instead of planting in empty air.
    const stem = (stems[host.model] ??= new Mesh(meshes[host.model], { side: DoubleSide }))
    const base = new Vector3(host.x, host.y, host.z)
    const center = onTree(host, t)
      .sub(base)
      .multiplyScalar(1 / host.h)
      .applyAxisAngle(up, -host.a)
    const dir = outward(a + host.a, 1)
    const scale = host.sx && new Vector3(host.sx / host.h, 1, host.sz / host.h)
    if (scale) {
      center.divide(scale)
      dir.divide(scale).normalize()
    }
    ray.set(center, dir)
    ray.far = 0.04
    const hit = ray.intersectObject(stem, false)[0]
    if (hit && scale) hit.point.multiply(scale)
    if (hit) return hit.point.applyAxisAngle(up, host.a).multiplyScalar(host.h).add(base)
  }
}

export function epiphytes(env, hosts, trunks, inland = false) {
  const stats = { fernMats: 0, fronds: 0, airPlants: 0, bromeliads: 0, flowers: 0, runners: 0 }
  const pick = barkSampler(env.meshes),
    rand = rng(473831)
  const bed = foliageBed(env)
  const { leaf, moss, pivot, finish } = bed
  stats.orchids = stats.orchidFlowers = 0
  const jitter = (d) => d * (rand() * 2 - 1)

  // Pleopeltis sends up fronds from a creeping rhizome. Work up and
  // around the fork with little gaps and juvenile fans at the margins.
  function fern(h, height, a, size, rich) {
    const n = rich ? 26 : 9,
      sweep = rand() < 0.5 ? -1 : 1
    let planted = 0
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1),
        b = a + sweep * (f - 0.5) * 2.24 + 0.23 * sin(10 * f)
      const p = pick(h, height + size * ((f - 0.5) * 0.46 + jitter(0.039)), b)
      if (!p) continue
      if (i % 4 === 0) moss(p, b, 0.054 * size, [0.71, 0.83, 0.57])
      const small = rand() < 0.21 || i === 0 || i === n - 1
      const dry = height > 2.2 && rand() < 0.19
      // Keep fertile fronds within the roughly 30 cm reach of the mat.
      const l = Math.sqrt(size) * (small ? 0.085 + rand() * 0.065 : 0.162 + rand() * 0.104)
      const tint = dry
        ? [1.09, 0.44, 0.19]
        : small
          ? [1.22, 1.41, 0.78]
          : [1.1 + rand() * 0.71, 1.26 + rand() * 0.47, 1.01]
      leaf(
        p,
        small ? 'young' : 'mature',
        b + jitter(1.31),
        l,
        l * (0.142 + rand() * 0.039),
        0.51 + f * 0.67 + jitter(0.43),
        dry ? 3.64 : 0.42 + rand() * 1.46,
        tint,
        {
          steps: rich ? 7 : 4,
          twist: jitter(0.92),
          roll: jitter(0.64),
          swerve: jitter(0.27),
          fold: dry ? 0.84 : -0.19,
          flex: 0.88,
          wind: 0.17,
        },
      )
      planted++
    }
    if (planted) stats.fernMats++
    stats.fronds += planted
  }

  // Peperomia rotundifolia. Alternate little round leaves on a threadlike
  // stem. Longer shoots spend the last few nodes on a shorter side branch.
  function runner(root, a, size) {
    const axis = pivot(root, 0.6)
    let node = root, fork
    const n = 6 + floor(rand() * 8)
    for (let i = 0; i < n; i++) {
      const lateral = n >= 9 && i >= n - 3
      if (i === 3) fork = node
      if (lateral && i === n - 3) node = fork
      const b = a + 0.32 * sin(0.8 * i) + (lateral ? 1.05 : 0)
      node = leaf(
        node,
        'strap',
        b,
        0.015 * size,
        0.00058 * size,
        lateral ? -0.39 - 0.24 * (i - n + 3) : -0.54 - min(1.04, 0.29 * i),
        0,
        [0.58, 0.64, 0.26],
        { steps: 1, cols: 1, axis, wind: 0 },
      )
      const l = 0.0096 * Math.sqrt(size) * (1 - (0.42 * i) / n + rand() * 0.13)
      leaf(
        node,
        'coin',
        b + (i % 2 ? 1.1 : -1.1),
        l,
        l * 0.49,
        0.37 + jitter(0.48),
        1.05,
        [0.97, 1.29, 0.82],
        { steps: 2, roll: jitter(0.7), axis, wind: 0 },
      )
    }
    stats.runners++
  }

  // A swollen sheath narrows into a winding, nearly tubular blade.
  function air(root, a, size, bloom) {
    stats.airPlants++
    // The overlapping sheaths form the bulb in the first 2–5 cm.
    // Above it the edges roll together around a 2–7 mm blade.
    const scale = Math.sqrt(size)
    const lean = outward(a, 0.056 * scale)
    for (let i = 0; i < 13; i++) {
      const f = i / 12
      const tint =
        bloom && i > 9 ? [1.72, 0.39, 0.43] : [1.31 + jitter(0.33), 1.45, 1.19 + rand() * 0.31]
      leaf(
        root,
        'air',
        a + i * turn,
        scale * (0.213 - 0.076 * f + jitter(0.022)),
        0.014 * scale,
        0.94 + f * 0.69,
        2.64 - 2.18 * f + jitter(0.76),
        tint,
        {
          shape: (t) => (0.204 + 0.8 * Math.exp(-((t - 0.1) ** 2) / 0.006)) * (1 - t ** 3),
          steps: 10,
          fold: 0.91,
          swerve: jitter(1.37),
          twist: jitter(2.2),
          flex: 0.47,
          lean,
          wind: 0.09,
        },
      )
    }
    if (bloom) {
      const axis = pivot(root, 0.42)
      const neck = leaf(root, 'air', a, 0.087 * scale, 0.004 * scale, 1.47, 0.08, [1.86, 0.37, 0.34], {
        axis,
        lean,
        steps: 4,
        wind: 0,
      })
      for (let i = 0; i < 7; i++) {
        const f = i / 6
        const tip = leaf(
          neck,
          'bract',
          a + i * turn,
          (0.037 + 0.009 * f) * scale,
          0.007 * scale,
          1.28 + 0.19 * f,
          0.93 - 0.78 * f,
          [1.48, 0.73, 0.84],
          {
            axis,
            shape: (t) => (0.73 + 0.41 * sin(t * PI)) * (1 - t * t),
            fold: 0.69,
            twist: sin(i) * 0.55,
            wind: 0,
          },
        )
        if (i < 4) continue
        const flower = leaf(
          tip,
          'air',
          a + turn * i,
          0.034 * size,
          0.004 * size,
          1.39,
          0.56,
          [0.86, 0.17, 3.42],
          {
            steps: 4,
            fold: 1,
            shape: (t) => 0.65 + 0.52 * t ** 3,
            axis,
            wind: 0,
          },
        )
        leaf(flower, 'air', a + turn * i, 0.009 * size, 0.0017 * size, 0.89, 0.12, [4.8, 2.41, 0.33], {
          steps: 1,
          axis,
          wind: 0,
        })
      }
    }
  }
  // Nested tank, arching outer leaves, shorter upright inner spears.
  // Scarlet bracts wrap a separate spike of small pale flowers.
  function tank(root, a, size, bloom) {
    stats.bromeliads++
    // Guzmania lingulata. Broad overlapping sheaths give way to nearly
    // parallel margins, with the tip narrowing only in the final rows.
    const scale = Math.sqrt(size)
    const lean = outward(a, 0.077 * scale)
    for (let i = 0; i < 21; i++) {
      const f = i / 20,
        l = (0.387 - 0.108 * f + jitter(0.036)) * scale
      const tint =
        i < 3 ? [1.24, 0.74, 0.39] : [0.88 + rand() * 0.48, 1.01 + rand() * 0.54, 0.76 + rand() * 0.3]
      leaf(
        root,
        'strap',
        a + i * turn + jitter(0.19),
        l,
        scale * (0.021 + jitter(0.003)),
        1.14 + 0.46 * f,
        3.14 - 2.47 * f + jitter(0.33),
        tint,
        {
          steps: 9,
          shape: (t) => (1 + 0.54 * (1 - t) ** 7) * (1 - t ** 8),
          lean,
          fold: 0.46,
          swerve: jitter(0.22),
          twist: jitter(0.76),
          wind: 0.18,
          flex: 0.54,
        },
      )
    }
    if (!bloom) return
    stats.flowers++
    const axis = pivot(root, 0.35)
    const tip = leaf(root, 'strap', a, 0.226 * scale, 0.012 * scale, 1.53, 0.08, [1.92, 0.78, 0.32], {
      axis,
      lean,
      wind: 0,
    })
    for (let i = 0; i < 16; i++) {
      const f = i / 15
      const base = tip.clone()
      base.y -= 0.053 * scale * (1 - f)
      leaf(
        base,
        'bract',
        a + i * turn,
        (0.128 - 0.086 * f) * scale,
        0.023 * scale,
        0.88 + 0.38 * f,
        1.87 - 1.01 * f,
        [2.02, 1.15 + 1.91 * f, 0.59],
        {
          axis,
          shape: (t) => (0.46 + 0.69 * sin(t * PI)) * (1 - t ** 3),
          twist: jitter(0.36),
          fold: 0.42,
          wind: 0,
        },
      )
    }
    for (let i = 0; i < 9; i++)
      leaf(
        tip,
        'air',
        a + i * turn,
        scale * (0.047 + jitter(0.012)),
        0.005 * scale,
        1.27 + jitter(0.26),
        0.27,
        [4, 2.1, 1.03],
        { axis, steps: 3, shape: (t) => 1 - 0.74 * t ** 3, wind: 0 },
      )
  }
  function rosette(h, y, a, size, isAir, bloom, trail = false) {
    const root = pick(h, y, a)
    if (!root) return
    moss(root, a, 0.078 * size, [0.76, 0.78, 0.59])
    if (isAir) air(root, a, size, bloom)
    else tank(root, a, size, bloom)
    if (trail) runner(root, a, size)
  }

  // Both shoulders of the crossing. The first pair of trunks frames the
  // rise behind the spring. Heights are metres above the buried foot.
  for (const h of trunks) {
    if (h.x === -1.85) {
      fern(h, 1.78, -0.38, 1.18, true)
      fern(h, 2.83, -0.94, 1.06, true)
      rosette(h, 2.19, -0.37, 1.25, true, true, true)
      rosette(h, 1.27, 0.54, 0.91, false, false)
    } else if (h.x === 2.08) {
      rosette(h, 1.91, -2.56, 1.16, false, true, true)
      rosette(h, 2.24, 2.9, 0.55, false, false)
      fern(h, 1.31, -2.98, 1.16, true)
      fern(h, 2.79, -2.19, 0.98, true)
    } else if (h.x === 1.85 || abs(h.x - 1.059) < 0.001) {
      fern(h, 1.67, 3.49, 1.16, true)
      rosette(h, 2.14, 3.74, 1.29, true, true, true)
      rosette(h, 1.33, 3.08, 0.84, true, false)
      rosette(h, 2.94, 2.98, 1.04, false, h.x === 1.85)
    } else if (h.x === -2.18) {
      fern(h, 1.69, 0.29, 1.25, true)
      rosette(h, 2.19, 0.16, 1, false, false, true)
    }
  }
  for (const h of [...hosts, ...trunks]) {
    if (!inland && (h.z < 15 || h.z > 56 || islandSurvey(h.x, h.z) < 0.59)) continue
    const d = h.x - crossing(h.z),
      near = abs(d) < 5.4
    if (h.bark && near && h.z < 29) continue
    if (!near && rand() < 0.28) continue
    const a = near ? (d > 0 ? PI : 0) + jitter(0.85) : rand() * PI * 2
    const y = min(h.h * 0.39, near ? 1.87 + jitter(0.64) : 0.84 + rand() * 2.31)
    const size = 0.72 + 0.45 * rand()
    if (near || rand() < 0.73) fern(h, y, a, size, near)
    if (near || rand() < 0.8) {
      const b = a + jitter(0.96)
      const airPlant = rand() < 0.52
      rosette(h, y + 0.55, b, size, airPlant, rand() < 0.37, rand() < 0.43)
      if (rand() < 0.48) rosette(h, y + 0.71, b + 0.71, size * 0.59, airPlant, false)
    }
    if (near || rand() < 0.31) fern(h, h.h * 0.47, a + 1.7, 0.78 + rand() * 0.24, false)
    const flowers = shellOrchid(bed, h, pick, a)
    if (flowers !== undefined) {
      stats.orchids++
      stats.orchidFlowers += flowers
    }
  }
  finish('Bark gardens', 14, true)
  return stats
}
