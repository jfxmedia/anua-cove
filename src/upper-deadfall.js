import { Float32BufferAttribute, Vector3 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { rng, smooth } from './coast.js'
import { geometry } from './geometry.js'
import { creekAt } from './jungle-creek.js'
import { rockShape } from './rock-shape.js'
import { wood } from './upper-wood.js'

const { sin, cos, PI, hypot } = Math

function timber(log, random) {
  const positions = [], uv = [], shade = [], indices = [], seams = []
  const age = random()
  function vertex(p, u, v, rgb) {
    const index = positions.length / 3
    positions.push(p.x, p.y, p.z)
    uv.push(u, v)
    shade.push(...rgb)
    return index
  }
  function strip(a, b) {
    for (let i = 1; i < a.length; i++)
      indices.push(a[i-1], a[i], b[i], a[i-1], b[i], b[i-1])
  }

  // A crooked pith runs along the hydraulic axis. Follow each split from
  // one ring to the next, carrying its lost bark into the torn end grain.
  function limb(start, end, radius, trunk) {
    const axis = end.clone().sub(start), length = axis.length()
    axis.normalize()
    const side = new Vector3(-axis.z, 0, axis.x).normalize()
    const up = new Vector3().crossVectors(side, axis)
    const phase = random() * 2 * PI
    const n = trunk ? 24 : 10, steps = trunk ? Math.ceil(length / .083) : 6
    const ribs = Array.from({ length: n }, () => {
      const split = random() < .17 ? .08 + .11 * random() : 0
      return { split, bark: .89 + .21 * random(), tear: random() ** 3 - .41 - split }
    })
    function centre(t) {
      const bow = radius * sin(PI * t)
      return start.clone().lerp(end, t)
        .addScaledVector(up, bow * (.089 + .09 * sin(phase + 5 * t)))
        .addScaledVector(side, bow * .14 * sin(phase + 3 * t))
    }
    let prev
    for (let j = 0; j <= steps; j++) {
      const t = j / steps, mid = centre(t)
      const width = radius * (trunk ? 1.07 - .12 * t + .16 * (1 - t) ** 7 : 1.22 - .6 * t)
      const row = [], edge = []
      for (let i = 0; i <= n; i++) {
        const { split, bark, tear } = ribs[i % n]
        const a = 2 * PI * (i % n) / n + .11 * sin(phase + 2.5 * t)
        const fluting = .067 * sin(3 * a + phase + t) + .048 * sin(5 * a - t * 2)
        const r = width * (1 + fluting - split + .02 * sin(11 * t + a * 2))
        const p = mid.clone().addScaledVector(up, cos(a) * r).addScaledVector(side, sin(a) * r)
        if (j === 0 || j === steps) {
          // Preserve a serrated edge without inverting the last row.
          p.addScaledVector(axis, tear * Math.min(radius, length / steps) * (j ? 1 : -.72))
          edge.push(p)
        }
        const rubbed = smooth(.52, .91, .36 * sin(3 * a + phase) + .23 * sin(7 * t - a) + .64 * age)
        const moss = smooth(.5, .96, cos(a) * .66 + .31 * sin(7 * t + phase) + .18 * age)
        const value = bark * (1 - 2.87 * split) * (.77 + .48 * rubbed)
        row.push(vertex(p, i / n, phase + t * length * .64, [
          value * (1.05 - .55 * moss), value * (.88 + .1 * moss), value * (.71 - .32 * moss),
        ]))
      }
      if (prev) strip(prev, row)
      seams.push([row[0], row[n]])
      prev = row
      if (!edge.length) continue
      // Duplicate the rim for a sharp break in the normals. Weathered
      // heartwood recedes behind the pale exposed fibres and radial cracks.
      const core = mid.clone().addScaledVector(axis, (j ? -1 : 1) * radius * (.14 + .42 * age))
      let outer
      for (const f of [1, .82, .56, .23]) {
        const ring = edge.map((p, i) => {
          const split = ribs[i % n].split
          const k = (.44 + f * .97 - .25 * age) * (1 - split * 3.6)
          const d = p.clone().sub(mid)
          return vertex(core.clone().lerp(p, f), f * d.dot(side), f * d.dot(up), [1.33 * k, .99 * k, .69 * k])
        })
        if (!j) ring.reverse()
        if (outer) strip(outer, ring)
        outer = ring
        seams.push([ring[0], ring[n]])
      }
      const heart = vertex(core, 0, 0, [.48, .32, .21])
      for (let i = 1; i <= n; i++) indices.push(outer[i-1], outer[i], heart)
    }
    if (!trunk) return
    // Only the larger forks survive. Keep the smaller, snapped stubs
    // above the current so they do not obstruct an unmodelled flow path.
    const count = 1 + Math.floor(3 * (1 - age))
    for (let i = 0; i < count; i++) {
      const t = .11 + .52 * (i + random()) / count
      const a = (i % 2 ? -1 : 1) * (.44 + .65 * random())
      const along = .8 + 1.18 * random()
      const reach = 1.46 + 1.24 * random()
      const base = centre(t)
      const tip = base.clone().addScaledVector(axis, radius * along)
        .addScaledVector(side, radius * reach * sin(a)).addScaledVector(up, radius * reach * cos(a))
      limb(base, tip, radius * (.27 + .21 * random()), false)
    }
  }

  limb(new Vector3(log.ax, log.ay, log.az), new Vector3(log.bx, log.by, log.bz), log.r, true)
  const g = geometry(positions, indices, uv, shade)
  const { position, normal } = g.attributes
  const v = new Vector3(), w = new Vector3()
  for (const [a, b] of seams) {
    v.fromBufferAttribute(normal, a).add(w.fromBufferAttribute(normal, b)).normalize()
    for (const i of [a, b]) normal.setXYZ(i, v.x, v.y, v.z)
  }
  const heads = new Float32Array(positions.length)
  for (let i = 0; i < position.count; i++) {
    const p = creekAt(position.getX(i), position.getZ(i))
    heads.set([p.level, p.lift, p.depth], 3 * i)
  }
  g.setAttribute('woodWater', new Float32BufferAttribute(heads, 3))
  return g
}

export function deadfall(env) {
  // Wood grain and split forks survive small adjustments to the bed.
  const seeds = [43082, 105652, 148212, 186399, 225175]
  const pieces = wood.map((log, i) => {
    const g = timber(log, rng(seeds[i]))
    const shape = rockShape(g, 0, 0, 0, 1, 0)
    const dx = log.bx - log.ax, dz = log.bz - log.az
    env.colliders.push({
      x: (log.ax + log.bx) / 2, z: (log.az + log.bz) / 2, a: Math.atan2(-dz, dx),
      rx: .5 * hypot(dx, dz) + log.r, rz: 1.42 * log.r,
      bottom: shape.bounds.min.y, top: shape.bounds.max.y, shape, kind: 'wood', upper: true,
    })
    return g
  })
  // Visibility tiles the merged draw. Each contact scan keeps the
  // original triangle order independent of that camera-dependent index.
  const material = env.material('ficus', ['WOOD', 'DOUBLE', 'LOCAL_COLOR', 'RIVER_WOOD'])
  const mesh = env.add(mergeGeometries(pieces), material)
  mesh.name = 'Lodged creek wood'
  mesh.userData.surveyedWater = true
}
