import { Box3, Line3, Vector3 } from 'three'
import { connectedParts } from './fronds.js'
import { inRange } from './grackle-range.js'

// Each disconnected wood mesh in the Pachira scan is a single bough.
// Slice along its longest axis and fit a chain of capsules through the
// cross-sections, including the upper forks above the walker colliders.
const models = new WeakMap()

function branches(geometry) {
  const parts = []
  const v = geometry.attributes.position
  const box = new Box3(),
    size = new Vector3(),
    q = new Vector3()
  for (const indices of connectedParts(geometry)) {
    const points = indices.map((i) => new Vector3().fromBufferAttribute(v, i))
    box.setFromPoints(points).getSize(size)
    const axis = size.x > size.y && size.x > size.z ? 'x' : size.y > size.z ? 'y' : 'z'
    const n = Math.ceil(size[axis] / 0.1)
    if (!n) continue
    const slices = Array.from({ length: n + 1 }, () => [])
    for (const p of points) slices[Math.round((n * (p[axis] - box.min[axis])) / size[axis])].push(p)
    const nodes = slices
      .filter((slice) => slice.length)
      .map((slice) => ({
        p: box.setFromPoints(slice).getCenter(new Vector3()),
        slice,
        radius: 0,
      }))
    const segments = nodes.slice(1).map(({ p }, i) => new Line3(nodes[i].p, p))
    for (const [i, node] of nodes.entries()) {
      for (const v of node.slice) {
        let distance = Infinity
        for (const line of [segments[i - 1], segments[i]]) {
          if (line) distance = Math.min(distance, v.distanceTo(line.closestPointToPoint(v, true, q)))
        }
        node.radius = Math.max(node.radius, distance)
      }
    }
    for (const [i, line] of segments.entries()) {
      parts.push({
        a: line.start,
        b: line.end,
        radius: Math.max(nodes[i].radius, nodes[i + 1].radius),
        kind: 'wood',
      })
    }
  }
  return parts
}

// A Pachira spray is a square grid tapering into one wood socket. Follow
// its roll and tilt rather than filling the gaps between adjacent sprays.
function sprays(geometry) {
  const v = geometry.attributes.position
  return connectedParts(geometry).map((indices) => {
    const n = Math.sqrt(indices.length)
    const at = (i) => new Vector3().fromBufferAttribute(v, indices[i])
    const a = at((n - 1) / 2)
    const b = at(indices.length - n)
    const c = at(indices.length - 1)
    return { a, b, c, kind: 'leaf' }
  })
}

export function broadleafCanopy(env, id, x, y, z, s, angle) {
  if (!inRange(x, z, -s)) return
  const bark = env.meshes?.['tree' + id],
    leaves = env.meshes?.['leaves' + id]
  if (!bark || !leaves) return
  if (!models.has(leaves)) models.set(leaves, [...branches(bark), ...sprays(leaves)])
  const cos = Math.cos(angle),
    sin = Math.sin(angle)
  const crown = { x, y: y + s, z }
  const world = (p) => ({
    x: x + s * (p.x * cos + p.z * sin),
    y: y + s * p.y,
    z: z + s * (p.z * cos - p.x * sin),
  })
  const shapes = (env.birdCanopy ??= [])
  for (const p of models.get(leaves)) {
    const a = world(p.a),
      b = world(p.b),
      c = p.c && world(p.c)
    const radius = c ? 0.035 : s * p.radius
    if (!inRange(a.x, a.z, -radius) && !inRange(b.x, b.z, -radius) && !(c && inRange(c.x, c.z, -radius)))
      continue
    shapes.push({ a, b, c, radius, kind: p.kind, crown })
  }
}
