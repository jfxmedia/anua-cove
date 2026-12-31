import * as T from 'three'
import { rng, smooth } from './coast.js'
import { connectedParts } from './fronds.js'

// Use the scan's distribution of terminal leaves as a growth guide. Each
// group sprouts directly from the matching wood mesh, including its low LOD.
// Build two shared geometries at load. No stem search or mesh updates in play.
export function pachira(guide, wood, close) {
  const points = (g) =>
    Array.from({ length: g.attributes.position.count }, (_, i) =>
      new T.Vector3().fromBufferAttribute(g.attributes.position, i),
    )
  const leaves = points(guide),
    bark = points(wood)
  const random = rng(close ? 7092 : 4092)
  const p = [],
    uv = [],
    bend = [],
    colors = [],
    indices = []
  const { sin, cos, PI, atan2, hypot, abs, max, min } = Math
  const cols = close ? 4 : 2,
    rows = close ? 4 : 2
  const p0 = new T.Vector3(),
    q = new T.Vector3(),
    box = new T.Box3()
  for (const group of connectedParts(guide)) {
    box.setFromPoints(group.map((k) => leaves[k]))
    const end = box.getCenter(new T.Vector3())
    const span = box.getSize(new T.Vector3())
    // A palmate cluster in the source can span nearly half the tree.
    // Spend that space on two or three shoots with finer leaflets.
    const size = min(0.305, max(0.182, 0.874 * max(span.x, span.y, span.z)))
    let best = Infinity
    for (const v of bark) {
      const d = v.distanceToSquared(end)
      if (d < best) {
        best = d
        p0.copy(v)
      }
    }
    const delta = end.clone().sub(p0)
    const az = atan2(delta.z, delta.x)
    const angle = atan2(delta.y, max(0.04, hypot(delta.x, delta.z)))
    for (let shoot = 0; shoot < (close ? 3 : 2); shoot++) {
      const side = shoot === 2 ? 0 : shoot === 0 ? -1 : 1
      const a = az + side * (0.28 + 0.41 * random()) + 0.2 * (random() - 0.5)
      const A = cos(a),
        B = sin(a)
      const tilt = min(
        1.23,
        max(-0.39, angle * 0.58 + 0.39 + 0.53 * (random() - 0.5) + (shoot === 2 ? 0.45 : 0)),
      )
      // Compress only the longest shoots. Scale the blade width more
      // gently so palmately divided leaves still fill the outer crown.
      const reachToWood = max(1.26 * delta.length(), size * (0.9 + 0.23 * random()))
      const length = (reachToWood - 0.39 * max(0, reachToWood - 0.23)) * (close ? 0.92 : 1)
      const width = min(0.28, size) * (0.451 + random() * 0.126) * (close ? 0.88 : 1)
      const roll = (random() - 0.5) * 1.76
      const sweep = (random() - 0.5) * 0.074
      const panel = Math.floor(4 * random())
      // Fresh, paler growth stays folded around the leader. Older
      // sprays roll out towards the light on either side of the fork.
      const hue = 0.82 + 0.34 * random(),
        ageTint = random() ** 3,
        young = shoot === 2 ? 0.38 + 0.62 * ageTint : ageTint
      for (let j = 0; j <= rows; j++) {
        const t = j / rows,
          d = t * length
        const reach = d * cos(tilt) + 0.18 * d * t * sin(tilt)
        const y = d * (sin(tilt) - (0.46 - 0.24 * young) * t)
        const rollAt = roll * (1.12 - 0.42 * t) + side * 0.27 * t
        const curl = 0.28 + 0.33 * t - 0.86 * young
        const open = 1 - 0.12 * young * smooth(0, 0.72, t)
        for (let i = 0; i <= cols; i++) {
          const u = (2 * i) / cols - 1
          const across = u * width * open * (0.93 + 0.08 * t)
          const w = across * cos(rollAt) + sweep * t * t
          const fold = across * sin(rollAt) - u * u * width * curl
          const dx = reach - fold * sin(tilt)
          q.set(p0.x + A * dx - B * w, p0.y + y + fold * cos(tilt), p0.z + B * dx + A * w)
          const k = p.length / 3
          p.push(q.x, q.y, q.z)
          uv.push(0.5 * ((panel % 2) + 0.5 + 0.498 * u), 0.5 * ((panel >> 1) + 0.0005 + 0.998 * t))
          bend.push(t * (0.51 + 0.54 * t + 0.21 * abs(u)))
          const shade = hue * (0.74 + 0.36 * t + 0.04 * u)
          colors.push(shade * (1 + 0.25 * young), shade * (1 + 0.11 * young), shade * (1 - 0.09 * young))
          if (i && j) indices.push(k - cols - 2, k - 1, k, k, k - cols - 1, k - cols - 2)
        }
      }
    }
  }
  const g = new T.BufferGeometry()
  for (const [name, values, n] of [
    ['position', p, 3],
    ['uv', uv, 2],
    ['breeze', bend, 1],
    ['shade', colors, 3],
  ])
    g.setAttribute(name, new T.Float32BufferAttribute(values, n))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}
