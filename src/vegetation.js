import { forestFloor } from './forest-floor.js'
import { epiphytes } from './epiphytes.js'
import { thicket } from './thicket.js'
import { trunk } from './collisions.js'
import { leePalms, gap, plantStands } from './island.js'
import { bananas } from './musa.js'
import { setback, inlandShift, coveSurvey, land, trail, rng } from './coast.js'
import { geometry } from './geometry.js'
const { PI, sin, cos, abs } = Math
// Arch each blade along its rib and fold the two sides independently.
// Geometry holds up when looking straight into a crown from below.
function palms(env, trees, rand, trunks) {
  const { add, material, colliders, swash, compact } = env
  const stem = material('bark', ['LOCAL_COLOR', 'DOUBLE', 'BARK'])
  const leaf = material('frond', ['FOLIAGE', 'LOCAL_COLOR', 'DOUBLE', 'FROND'])
  const chunks = new Map()
  for (const [x, z, H, lx, lz, R] of trees) {
    const near = abs(x) < 12 && z < 19,
      base = land(x, z) - 0.17
    swash.brush(x, z, 0.75, 0.75, 0, 0.88)
    const key = Math.floor((x + 7) / 14) + '/' + Math.floor((z + 7) / 15)
    const make = () => ({ P: [], U: [], I: [], C: [] })
    if (!chunks.has(key)) chunks.set(key, [make(), make()])
    const [bark, crown] = chunks.get(key)
    const m = near ? 12 : 7,
      L = near ? 36 : 13,
      tone = 0.64 + rand() * 0.35
    let start = bark.P.length / 3
    if (z >= 14 && z < 57) trunks.push({ x, y: base, z, h: H, bark: bark.P, start, sides: m, rings: L })
    const drift = (rand() - 0.5) * 1.02
    const chest = Math.min(1, 1.57 / H)
    const lean = chest * chest * (2.32 - 1.32 * chest)
    colliders.push(
      trunk(
        x,
        z,
        lx * lean + sin(chest * PI) * drift,
        lz * lean,
        0.191 * (0.72 + H * 0.038),
        base + H,
        'palm',
      ),
    )
    for (let j = 0; j <= L; j++) {
      const t = j / L,
        q = t * t * (2.32 - 1.32 * t)
      const cx = x + lx * q + sin(t * PI) * drift,
        cz = z + lz * q
      const radius =
        (0.105 + 0.078 * (1 - t) + 0.085 * Math.exp(-t * 22) + 0.042 * sin(t ** 10 * PI)) *
        (0.94 + 0.135 * rand()) *
        (0.72 + H * 0.038)
      for (let i = 0; i <= m; i++) {
        const a = (i / m) * 2 * PI,
          k = start + j * (m + 1) + i
        bark.P.push(cx + sin(a) * radius, base + t * H + 0.021 * cos(a + 2 * t), cz + cos(a) * radius)
        bark.U.push(i / m, t * H * 0.48)
        let shade = tone * (0.6 + 0.34 * rand()) * (1 - 0.61 * t ** 6)
        bark.C.push(shade, shade, shade * 0.94)
        if (i * j) bark.I.push(k - m - 2, k - m - 1, k, k - m - 2, k, k - 1)
      }
    }
    const count = near ? 23 : compact ? 11 : 16,
      offset = rand() * 6.28
    for (let i = 0; i < count; i++) {
      const f = i / (count - 1),
        a = offset + 2.39996 * i + rand() * 0.39
      const A = cos(a),
        B = sin(a)
      const len = R * (0.48 + 0.49 * sin(f * 2.91) + 0.13 * rand()),
        width = R * (0.119 + 0.092 * rand())
      const lift = R * (0.96 - 1.77 * f + 0.18 * rand()),
        arch = R * (0.19 + 0.186 * rand())
      const sweep = (rand() - 0.5) * 1.42,
        twist = (rand() - 0.5) * 1.46
      const dry = f > 0.92 && rand() < 0.83
      const hue = dry
        ? [1.42, 0.61, 0.46]
        : [0.55 + rand() * 0.49, 0.68 + rand() * 0.43, 0.57 + rand() * 0.51]
      const steps = near ? (compact ? 8 : 12) : 6,
        cols = near ? 4 : 2
      start = crown.P.length / 3
      for (let j = 0; j <= steps; j++) {
        const t = j / steps,
          u = t * (1.12 - 0.12 * t)
        for (let b = 0; b <= cols; b++) {
          const v = (b * 2) / cols - 1,
            k = start + j * (cols + 1) + b
          const side = v * width,
            dist = len * u + 0.07 * abs(v) * t,
            shift = sweep * t * t + side * (1 - 0.19 * t)
          const cx = x + lx + A * dist - B * shift,
            cz = z + lz + B * dist + A * shift
          const fold = side * twist * (0.2 + t) - abs(v) ** 1.5 * width * (0.4 + 0.41 * t)
          const y =
            base + H - 0.2 * f + t * lift + arch * sin(t * PI) + fold + 0.05 * v * sin(t * 16 + a)
          crown.P.push(cx, y, cz)
          crown.U.push(b / cols, t)
          const shade = (0.47 + 0.51 * t + 0.15 * rand()) * (1 - 0.19 * f)
          crown.C.push(shade * hue[0], shade * hue[1], shade * hue[2])
          if (j * b) crown.I.push(k - cols - 2, k - cols - 1, k, k - cols - 2, k, k - 1)
        }
      }
    }
  }
  for (const [b, c] of chunks.values()) {
    add(geometry(b.P, b.I, b.U, b.C), stem).name = 'Coconut trunks'
    add(geometry(c.P, c.I, c.U, c.C), leaf).name = 'Coconut crowns'
  }
}
export function plant(env, trees) {
  const { batch, material, colliders, swash, compact } = env,
    rand = rng(778)
  const trunks = []
  palms(env, trees, rand, trunks)
  palms(env, leePalms, rng(7083), trunks)
  const leaves = material('leaves', ['FOLIAGE', 'DOUBLE']),
    wood = material('tree', ['DOUBLE', 'WOOD'])
  const hosts = []
  function broadleaf(x, z, s, near = false, yaw) {
    const y = land(x, z) - s * 0.059,
      a = yaw ?? rand() * 6.28,
      tone = 0.5 + 0.53 * rand()
    if (z > 21 && gap(x, z)) return
    const id = near ? '' : '-lo'
    if (s >= 5 && (z > 13 || abs(x) > 19)) hosts.push({ x, y, z, h: s, a, model: 'tree' + id })
    batch('tree' + id, wood, x, y, z, s, s, s, a, [0.66, 0.62, 0.57])
    batch('leaves' + id, leaves, x, y, z, s, s, s, a, [tone * 0.87, tone, tone * 0.82])
    // The scanned tree forks towards local -Z above the root flare.
    const lean = 0.042 * s
    if (s > 1.5) colliders.push(trunk(x, z, -sin(a) * lean, -cos(a) * lean, 0.023 * s, y + s, 'tree'))
    swash.brush(x, z, 0.42 * s, 0.42 * s, 0, 0.72)
  }
  for (const [x, z, h] of [
    [-3.4, 11.7, 5.24],
    [3.8, 13.75, 6.84],
    [-2.8, 14.8, 6.42],
    [2.6, 16.5, 5.2],
    [-1.4, 17.73, 4.43],
    [-4.84, 9.2, 4.7],
    [4.52, 10.42, 4.57],
    [9.88, 7.22, 5.4],
    [-10.25, 7.4, 5.87],
  ]) {
    broadleaf(x, z + setback(x), h, true)
  }
  for (let i = 0; i < (compact ? 132 : 218); i++) {
    const x = rand() * 65 - 32.5,
      z = trail(x) + rand() * 27 + 1.14
    if ((abs(x) < 4.85 && z < 18.4 + inlandShift) || coveSurvey(x, z) < 0.5) continue
    broadleaf(x, z, (0.32 + rand() * 0.81) * (z > 18 ? 8 : 6.5))
  }
  for (let i = 0; i < (compact ? 58 : 95); i++) {
    const x = (i % 2 ? 1 : -1) * (18 + rand() * 19),
      z = -26 + rand() * 22
    if (coveSurvey(x, z) < 0.24) continue
    broadleaf(x, z, 2.6 + rand() * 5.1)
  }
  for (let i = 0; i < (compact ? 188 : 356); i++) {
    let x = rand() * 32 - 16,
      z = trail(x) + rand() * 12.6 - 1.15
    if (i < 84) {
      x = (rand() * 4.22 + 1.03) * (i % 2 ? 1 : -1)
      z = 8 + setback(x) + rand() * 9
    }
    if ((abs(x - 0.49 * sin(z * 0.71)) < 0.92 && z < 17.3 + inlandShift) || coveSurvey(x, z) < 0.36)
      continue
    const s = (rand() ** 1.48 * 2.37 + 0.64) * (abs(x) < 2 ? 0.74 : 1.09)
    const id = ['calathea', 'fern', 'arum', 'fern', 'arum'][i % 5],
      color = 0.57 + rand() * 0.62
    const near = abs(x) < (compact ? 3.86 : 5.5) && z > 5 && z < 17.65 + inlandShift
    batch(
      id + (near && s > 1.18 ? '' : '-lo'),
      material(id, ['DOUBLE', 'FOLIAGE', 'SOFT']),
      x,
      land(x, z) - 0.034,
      z,
      s,
      s,
      s,
      rand() * 6.28,
      [color * (0.69 + 0.31 * rand()), color, color * 0.85],
      near || s > 1.7,
      near,
    )
    swash.brush(x, z, s * 0.46, s * 0.46, 0, 0.68)
  }
  for (let i = 0; i < 74; i++) {
    const x = rand() * 29 - 14.5,
      z = trail(x) + 1.58 + rand() * 5.4
    if (abs(x) < 1.75 || coveSurvey(x, z) < 0.32) continue
    const s = 1.3 + rand() * 2.2
    batch(
      'arum-lo',
      material('arum', ['DOUBLE', 'FOLIAGE', 'SOFT']),
      x,
      land(x, z) - 0.08,
      z,
      s,
      s,
      s,
      rand() * 6.28,
      [0.57, 0.76, 0.63],
      true,
      false,
    )
    swash.brush(x, z, s * 0.48, s * 0.48, 0, 0.68)
  }
  plantStands(env, broadleaf)
  // On the lower ridge let one crown arch over the path from the
  // spring side. Keep the trunk out of the line to the cove.
  broadleaf(1.68, 13.68, 8.45, true, 1.89)
  bananas(env)
  return { ...thicket(env, hosts), ...epiphytes(env, hosts, trunks), ...forestFloor(env, hosts) }
}
