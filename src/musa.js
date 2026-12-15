import { trunk } from './collisions.js'
import * as T from 'three'
import { land, rng, smooth } from './coast.js'
import { geometry } from './geometry.js'
import { mats } from './island.js'

const { sin, cos, PI, abs, min, max } = Math
const turn = 2.399963
const V = T.Vector3
// Width, blade length, petiole angle, colour response of blade and sheath.
const forms = [
  [0.36, 1.79, 0.16, [1.11, 1.05, 0.76], [0.85, 1.05, 0.69]],
  [0.33, 2.37, 0.04, [0.77, 0.92, 0.91], [0.74, 0.95, 0.78]],
  [0.31, 2.02, 0.28, [0.74, 0.79, 0.87], [1.01, 0.39, 0.53]],
]
export function bananas(env) {
  const rand = rng(103957)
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
  function tube(path, radius, color, count, cols, layer = 3) {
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
        point(q.x, q.y, q.z, layer, k / cols, t, color, 0.65 + 0.35 * t)
        if (j * k) link(cols)
      }
    }
  }
  function bunch(x, y, z, a, size) {
    const c = cos(a),
      s = sin(a)
    const at = (d, h) => new V(x + c * d * size, y + h * size, z + s * d * size)
    tube(
      (t) => at(0.68 * sin(t * 1.67), 0.32 * sin(PI * t) - 1.26 * t * t),
      (t) => size * (0.038 - 0.023 * t),
      [0.93, 1, 0.58],
      14,
      7,
    )
    for (let tier = 0; tier < 5; tier++) {
      for (let i = 0; i < 10; i++) {
        const az = (i * PI) / 5 + tier * 0.31
        const base = at(0.66 - 0.022 * (4 - tier), -0.37 - 0.119 * tier)
        tube(
          (t) => {
            const d = size * (0.046 + 0.15 * sin(1.52 * t))
            return new V(
              base.x + d * cos(az),
              base.y + size * (0.19 * t * t - 0.04 * t),
              base.z + d * sin(az),
            )
          },
          (t) => size * (0.014 + 0.017 * sin(PI * t) ** 0.44) * (1 - 0.85 * t ** 9),
          [0.92, 1.51, 0.39],
          5,
          5,
          0,
        )
      }
    }
    tube(
      (t) => at(0.68, -1.14 - 0.29 * t),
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
    const drift = 0.086 * h,
      dx = cos(a) * drift,
      dz = sin(a) * drift
    const base = (v) => new V(x + dx * v * v, y + h * v, z + dz * v * v)
    const girth = (0.095 + height * 0.019) * scale
    tube(base, (t) => girth * (1 + 0.23 * (1 - t) ** 6 - 0.52 * t * t), sheath, 9, 12)
    const lean = min(1, 1.37 / h) ** 2
    // A daughter pseudostem is solid even before it reaches waist
    // height. The newest low suckers are still soft, as are the leaves.
    if (age >= 0.23) env.colliders.push(trunk(x, z, dx * lean, dz * lean, girth, y + h, 'banana'))
    const count = age < 0.23 ? 4 : age < 0.79 ? 7 : 11
    for (let j = 0; j < count; j++) {
      const f = j / (count - 1),
        az = a + j * turn + 0.28 * rand(),
        c = cos(az),
        s = sin(az)
      const pivot = base(0.99 - 0.22 * f * f)
      const id = env.brush?.register(pivot.x, pivot.y, pivot.z, 0.82) ?? 0
      // Cigar at the centre, flared upper fan and a torn, senescent skirt.
      const rolled = j === 0,
        spent = j === count - 1 && age > 0.66
      const layer = f < 0.29 ? 0 : f < 0.71 ? 1 : 2
      const len = scale * length * (0.69 + 0.42 * sin(PI * f)) * (0.86 + 0.23 * rand())
      const width = breadth * scale * (age < 0.29 ? 0.49 : 1) * (0.86 + 0.24 * rand())
      const angle = rolled ? 1.5 : 1.28 + incline - 0.99 * f - 0.62 * f ** 3 - 0.24 * rand()
      const curvature = rolled ? 0.15 : spent ? 1.91 : 0.21 + 1.53 * f
      const tint = spent ? [1.94, 0.71, 0.46] : green
      const twist = (rand() - 0.5) * 1.36
      const steps = age < 0.25 ? 9 : 20,
        cols = age < 0.25 ? 4 : 8
      let d = 0,
        rise = 0
      for (let i = 0; i <= steps; i++) {
        const t = i / steps
        const pitch = angle - curvature * smooth(0.08, 1, t)
        if (i) {
          d += (cos(pitch) * len) / steps
          rise += (sin(pitch) * len) / steps
        }
        const v = max(0, (t - 0.16) / 0.84)
        const rib = width * (0.027 + 0.027 * (1 - t))
        const half = rolled
          ? rib * 1.46
          : rib + width * sin(PI * v ** 0.76) ** 0.58 * smooth(0.0, 0.12, v)
        // A mature blade splits inward along a lateral vein. Duplicate
        // just this row so adjacent panels can separate, sharing the rib.
        const split =
          age > 0.35 && !rolled && t > 0.32 && t < 0.94 && sin(11.7 * i + 7 * az) > 0.995 - 0.37 * f * f
        const rim = sin(i * 3 + az) > 0 ? 1 : -1
        for (let bank = 0; bank <= (split ? 1 : 0); bank++) {
          for (let k = 0; k <= cols; k++) {
            const b = (2 * k) / cols - 1
            const flap = split ? smooth(0.14 + 0.27 * (1 - f), 1, rim * b) : 0
            const across = b * half * (1 + 0.03 * sin(t * 27 + az) - 0.041 * flap * bank)
            const fold =
              half *
              (flap * (0.07 - bank * (0.24 + 0.24 * f)) +
                0.19 * abs(b) -
                0.46 * b * b +
                0.14 * sin(27 * t + az) * b * b +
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
              0.5 + 0.5 * b * min(1, (half / width) * 2.2),
              t,
              tint,
              tone,
              (t * t + 0.28 * bank * flap) * scale,
              pivot,
              id,
            )
            if (k * i && !bank) link(cols)
            if (
              !bank &&
              id &&
              i > 0 &&
              k % 2 === 0 &&
              (k === cols / 2 || (half > 0.165 && abs(b) === 0.5))
            )
              env.brush.sample(id, X, Y, Z, min(0.137, 0.046 + half * 0.32))
          }
        }
      }
    }
    if (fruit) bunch(x + dx, y + h * 0.94, z + dz, a, 0.73 + 0.1 * height)
  }
  for (const [form, x, z, h, a, age, fruit] of mats) {
    shoot(form, x, z, h, a, 1, fruit)
    const b = a + 1.3
    shoot(form, x + 0.62 * cos(b), z + 0.62 * sin(b), h, b, age, false)
    shoot(
      form,
      x + 0.39 * cos(a - 1.5),
      z + 0.39 * sin(a - 1.5),
      h,
      a - 1.5,
      0.075 + 0.105 * rand(),
      false,
    )
  }
  const g = geometry(p, index, uv, shades)
  g.setAttribute('breeze', new T.Float32BufferAttribute(wind, 1))
  g.setAttribute('hinge', new T.Float32BufferAttribute(hinges, 4))
  env.add(g, env.material('musa', ['DOUBLE', 'FOLIAGE', 'LOCAL_COLOR', 'FLEX', 'MUSA'])).name =
    'Banana mats'
}
