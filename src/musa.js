import { trunk } from './collisions.js'
import * as T from 'three'
import { land, rng, smooth } from './coast.js'
import { geometry } from './geometry.js'
import { bindLeaves } from './leaf-surface.js'
import { bankSite } from './creek-site.js'
import { mats } from './island.js'

const { sin, cos, PI, abs, min, max } = Math
const turn = 2.399963
const V = T.Vector3
// Width, blade length, petiole angle, colour response of blade and sheath.
const forms = [
  [0.36, 1.79, 0.16, [1.11, 1.05, 0.76], [0.85, 1.05, 0.69]],
  [0.33, 2.37, 0.04, [0.77, 0.92, 0.91], [0.74, 0.95, 0.78]],
  [0.31, 2.02, 0.28, [0.74, 0.79, 0.87], [0.96, 0.54, 0.41]],
]
export function bananas(env) {
  const blades = []
  const rand = rng(103957)
  const colony = rng(70149)
  const p = [],
    uv = [],
    shades = [],
    index = [],
    hinges = [],
    wind = []
  function point(x, y, z, layer, u, v, color, tone, breeze = 0, pivot = null, id = 0) {
    p.push(x, y, z)
    uv.push((layer + 0.016 + u * 0.968) * 0.25, 0.008 + 0.984 * v)
    shades.push(color[0] * tone, color[1] * tone, color[2] * tone)
    hinges.push(pivot?.x ?? x, pivot?.y ?? y, pivot?.z ?? z, id)
    wind.push(breeze)
  }
  function link(cols) {
    const i = p.length / 3 - 1
    index.push(i - cols - 2, i - 1, i - cols - 1, i - 1, i, i - cols - 1)
  }
  // Sweep a tapered tube along a curved midline for sheaths and fruit.
  function tube(path, radius, color, count, cols, peel = null) {
    const line = Array.from({ length: count + 1 }, (_, i) => path(i / count))
    const tangent = new V(),
      axis = new V(1, 0, 0),
      side = new V()
    for (let j = 0; j <= count; j++) {
      const t = j / count,
        origin = line[j],
        r = radius(t)
      tangent.subVectors(line[min(count, j + 1)], line[max(j - 1, 0)]).normalize()
      side.crossVectors(tangent, axis).normalize()
      axis.crossVectors(side, tangent).normalize()
      for (let k = 0; k <= cols; k++) {
        const a = (2 * PI * k) / cols
        const q = origin
          .clone()
          .addScaledVector(axis, cos(a) * r)
          .addScaledVector(side, sin(a) * r)
        // The upper sheath has fine longitudinal grain and no transmission.
        // Give each finger its own strip and a dark, spent blossom at the tip.
        const u = k / cols
        if (peel === null) point(q.x, q.y, q.z, 3, u, t, color, 0.65 + 0.35 * t)
        else point(q.x, q.y, q.z, 3, peel + 0.28 * u, 0.65 + 0.27 * t, color,
          j === count ? 0.29 : 0.68 + 0.32 * t)
        if (j * k) link(cols)
      }
    }
  }
  function bunch(x, y, z, a, size) {
    const c = cos(a),
      s = sin(a)
    const at = (d, h) => new V(x + c * d * size, y + h * size, z + s * d * size)
    const stalk = (t) => at(0.68 * sin(t * 1.67), 0.32 * sin(PI * t) - 1.26 * t * t)
    tube(
      stalk,
      (t) => size * (0.038 - 0.023 * t),
      [0.93, 1, 0.58],
      14,
      7,
    )
    for (let tier = 0; tier < 5; tier++) {
      // Attach each hand directly to the rendered stalk segment. Two
      // staggered rows emerge together and curve back toward the light.
      const station = 9.8 + 0.63 * tier
      const j = Math.floor(station)
      const base = stalk(j / 14).lerp(stalk((j + 1) / 14), station - j)
      for (let i = 0; i < 10; i++) {
        const az = (i * PI) / 5 + tier * 0.31
        const row = i % 2
        const reach = size * (1.02 - 0.057 * tier + 0.09 * row)
        tube(
          (t) => {
            const d = size * 0.009 + reach * 0.177 * sin(1.52 * t)
            return new V(
              base.x + d * cos(az),
              base.y + size * 0.014 * row + reach * (0.19 * t * t - 0.055 * t),
              base.z + d * sin(az),
            )
          },
          (t) => size * (0.014 + 0.017 * sin(PI * t) ** 0.44) * (1 - 0.85 * t ** 9),
          [0.57, 1.06, 0.62],
          5,
          5,
          0.06 + 0.59 * ((0.618 * i + 0.347 * tier) % 1),
        )
      }
    }
    const bud = stalk(1)
    tube(
      (t) => new V(bud.x, bud.y + size * (0.061 - 0.29 * t), bud.z),
      (t) => size * (0.006 + 0.08 * sin(PI * t) ** 0.65 * (1.38 - t)),
      [1.22, 0.075, 0.41],
      9,
      9,
    )
  }
  function shoot(type, x, z, height, a, age, fruit) {
    const [breadth, length, incline, green, sheath] = forms[type]
    const scale = age ** 0.69,
      h = height * age
    const y = land(x, z) - 0.042
    const drift = (0.046 + 0.095 * rand()) * h,
      dx = cos(a) * drift,
      dz = sin(a) * drift
    const base = (v) => new V(x + dx * v * v, y + h * v, z + dz * v * v)
    const girth = (0.095 + height * 0.019) * scale
    tube(base, (t) => girth * (1 + 0.23 * (1 - t) ** 6 - 0.52 * t * t), sheath, 9, 12)
    // Overlapping leaf sheaths clasp the stem, then peel back at
    // different heights. Each uses a narrow, different strip of the husk.
    if (age > 0.45) {
      for (let j = 0; j < 6; j++) {
        const az = a + j * turn
        const top = 0.96 - j * 0.094
        const start = 0.44 * rand()
        for (let i = 0; i <= 5; i++) {
          const t = i / 5
          for (let k = 0; k <= 4; k++) {
            const b = k / 2 - 1
            const v = top * t * (1 - 0.26 * b * b)
            const q = base(v)
            const phi = az + b * (0.98 - 0.52 * t) + 0.28 * t
            const r =
              girth *
              (1.04 + 0.23 * (1 - v) ** 6 - 0.52 * v * v + 0.09 * b * b + (j > 3 ? 0.63 : 0.12) * t ** 5)
            point(
              q.x + r * cos(phi),
              q.y,
              q.z + r * sin(phi),
              3,
              start + 0.12 * k,
              v,
              j > 3 ? [1.1, 0.63, 0.42] : sheath,
              0.68 + 0.28 * t,
            )
            if (i * k) link(4)
          }
        }
      }
    }
    const lean = min(1, 1.37 / h) ** 2
    // A daughter pseudostem is solid even before it reaches waist
    // height. The newest low suckers are still soft, as are the leaves.
    if (age >= 0.23) env.colliders.push(trunk(x, z, dx * lean, dz * lean, girth, y + h, 'banana'))
    const dry = age > 0.66 ? Math.floor(2.8 * rand()) : 0
    const fresh = age < 0.23 ? 4 : age < 0.79 ? 6 : 9 + Math.floor(2 * rand())
    const count = fresh + dry
    for (let j = 0; j < count; j++) {
      const f = min(1, j / (fresh - 1)),
        az = a + j * turn + 0.28 * rand(),
        c = cos(az),
        s = sin(az)
      const spent = j >= fresh
      const pivot = base(0.99 - 0.18 * f * f - (spent ? 0.08 * (j - fresh + 1) : 0))
      const id = env.brush?.register(pivot.x, pivot.y, pivot.z, spent ? 0.48 : 0.82) ?? 0
      // Cigar at the centre, flared upper fan and a torn, senescent skirt.
      const rolled = j === 0
      const layer = spent ? 2 : f < 0.39 ? 0 : 1
      const blade = scale * length * (0.68 + 0.55 * sin(PI * f)) * (0.9 + 0.24 * rand())
      const len = spent ? min(blade, h * 0.71) : blade
      const width = breadth * scale * (age < 0.29 ? 0.49 : 1) * (0.84 + 0.27 * rand())
      const angle = rolled ? 1.48 : spent ? -0.12 : 1.34 + incline - 0.97 * f - 0.31 * rand()
      const curvature = rolled ? 0.18 : 0.32 + 1.37 * f
      const tint = spent ? [1, 0.91, 0.78] : green
      const twist = (rand() - 0.5) * 1.14
      const steps = rolled || age < 0.25 ? 7 : age < 0.79 ? 11 : 16
      const cols = rolled || age < 0.79 || spent ? 4 : 6
      const flip = rand() < 0.5 ? 1 : -1
      const crop = 0.08 * rand()
      // A strip joins the last bank of one row to the first bank of
      // the next. Retain its actual vertex offsets across torn margins.
      const begin = wind.length
      const rows = !spent && !rolled && id ? new Uint8Array(steps) : null
      if (rows) blades.push({ id, type: 4, begin, steps, spans: cols, rows, flip })
      let d = 0,
        rise = 0
      for (let i = 0; i <= steps; i++) {
        const t = i / steps
        const pitch = spent
          ? angle - 1.41 * smooth(0.03, 0.31, t) + 0.14 * sin(11 * t + az)
          : angle - curvature * smooth(0.12, 1, t)
        if (i) {
          d += (cos(pitch) * len) / steps
          rise += (sin(pitch) * len) / steps
        }
        const v = max(0, (t - 0.16) / 0.84)
        const rib = width * (0.013 + 0.073 * (1 - t) ** 2)
        // An expanded banana leaf has a prolonged parallel-sided body
        // and a short, blunt apex. A dried blade curls inward instead.
        const half = rolled
          ? rib * (1.4 + 4.1 * t)
          : rib + width * sin(PI * v ** 0.91) ** (spent ? 0.39 : 0.25) * smooth(0, 0.14, v)
        // A mature blade splits inward along a lateral vein. Duplicate
        // just this row so adjacent panels can separate, sharing the rib.
        const split =
          age > 0.35 && !rolled && t > 0.32 && t < 0.94 && rand() < (spent ? 0.59 : 0.035 + 0.32 * f * f)
        const rim = sin(i * 3 + az) > 0 ? 1 : -1
        if (rows && i < steps) rows[i] = (wind.length - begin) / (cols + 1) + Number(split)
        for (let bank = 0; bank <= (split ? 1 : 0); bank++) {
          for (let k = 0; k <= cols; k++) {
            const b = (2 * k) / cols - 1
            const flap = split ? smooth(0.14 + 0.27 * (1 - f), 1, rim * b) : 0
            const pleat = sin(24 * t + az + 1.4 * b)
            // Unequal basal lobes clasp the petiole on opposite sides.
            const baseLobe = 1 + flip * b * 0.19 * (1 - smooth(0.05, 0.34, v))
            const across = rolled
              ? half * sin(2.65 * b)
              : b * half * (spent ? 0.31 + 0.18 * pleat : baseLobe + 0.043 * pleat - 0.08 * flap * bank)
            const fold = rolled
              ? half * (1 - cos(2.65 * b))
              : half *
                (flap * (0.07 - bank * (0.24 + 0.24 * f)) +
                  (spent ? 0.63 * pleat : 0.21) * abs(b) -
                  0.46 * b * b +
                  0.13 * pleat * b * b +
                  twist * b * t)
            const dist =
              d + (bank - 0.5) * flap * 0.028 * scale - sin(pitch) * fold + 0.038 * abs(b) * v * scale
            const off = across + 0.17 * twist * t * t * scale
            const X = pivot.x + dist * c - off * s,
              Z = pivot.z + dist * s + off * c
            const Y = pivot.y + rise + cos(pitch) * fold
            const tone = (0.69 + 0.33 * t) * (1 - 0.17 * f)
            point(
              X,
              Y,
              Z,
              layer,
              0.5 + flip * 0.5 * b * min(1, (half / width) * 2.2),
              crop + (1 - crop) * t,
              tint,
              tone,
              (t * t * (0.56 + 0.82 * b * b) + 0.53 * bank * flap) * scale,
              pivot,
              id,
            )
            if (k * i && !bank) link(cols)
            if (
              !bank &&
              id &&
              i > 0 &&
              (k === cols / 2 || (half > 0.165 && abs(k - cols / 2) === Math.floor(cols / 3)))
            )
              env.brush.sample(id, X, Y, Z, min(0.137, 0.046 + half * 0.32))
          }
        }
      }
    }
    if (fruit) bunch(x + dx, y + h * 0.94, z + dz, a, 0.73 + 0.1 * height)
  }
  for (const [form, x, z, h, a, age, fruit, pups = Math.floor(3 * colony())] of mats) {
    shoot(form, x, z, h, a, 1, fruit)
    const b = a + 1.3
    shoot(form, x + 0.62 * cos(b), z + 0.62 * sin(b), h, b, age, false)
    for (let i = 0; i < pups; i++) {
      const bearing = a - 0.44 - 1.38 * i + 0.26 * colony()
      const radius = 0.43 + 0.38 * colony()
      shoot(
        form,
        ...bankSite(x + radius * cos(bearing), z + radius * sin(bearing), 0.18),
        h,
        bearing,
        0.079 + 0.14 * colony(),
        false,
      )
    }
  }
  const g = geometry(p, index, uv, shades)
  g.setAttribute('breeze', new T.Float32BufferAttribute(wind, 1))
  g.setAttribute('hinge', new T.Float32BufferAttribute(hinges, 4))
  bindLeaves(env, g, blades)
  env.add(g, env.material('musa', ['DOUBLE', 'FOLIAGE', 'LOCAL_COLOR', 'FLEX', 'MUSA'])).name =
    'Banana mats'
}
