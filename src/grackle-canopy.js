// Sight rays and clearance tests share the planted geometry. Wind changes
// vertex positions, never the cell membership or the placement RNG.
import { Ray, Triangle, Vector3 } from 'three'
import { gust } from './palm-perch.js'

const cell = (v) => Math.floor(v / 0.75)
const key = (x, y, z) => x + 128 * (z + 128 * y)
const pad = 0.235

// The resting position is enough to index a frond. The bounds must include
// its full displacement at every phase of the wind, including the tip.
export function canopyIndex(parts) {
  const cells = new Map()
  for (const part of parts) {
    const { a, b, c = a, radius = 0 } = part
    const bend = Math.max(a.bend || 0, b.bend || 0, c.bend || 0)
    const x = radius + 0.21 * bend,
      y = radius + 0.31 * bend,
      z = radius + 0.13 * bend
    const bounds = {
      part,
      x0: Math.min(a.x, b.x, c.x) - x,
      x1: Math.max(a.x, b.x, c.x) + x,
      y0: Math.min(a.y, b.y, c.y) - y,
      y1: Math.max(a.y, b.y, c.y) + y,
      z0: Math.min(a.z, b.z, c.z) - z,
      z1: Math.max(a.z, b.z, c.z) + z,
    }
    for (let i = cell(bounds.x0 - pad); i <= cell(bounds.x1 + pad); i++)
      for (let j = cell(bounds.y0 - pad); j <= cell(bounds.y1 + pad); j++)
        for (let k = cell(bounds.z0 - pad); k <= cell(bounds.z1 + pad); k++) {
          const id = key(i, j, k)
          let group = cells.get(id)
          if (!group) cells.set(id, (group = []))
          group.push(bounds)
        }
  }
  const tri = new Triangle(),
    p = new Vector3(),
    q = new Vector3(),
    line = new Ray()
  const v = new Vector3(),
    w = new Vector3()
  function vertex(out, src, t) {
    if (src.bend) gust(src, Math.fround(t), out)
    else out.copy(src)
  }
  function pose(part, t) {
    vertex(tri.a, part.a, t)
    vertex(tri.b, part.b, t)
    if (part.c) vertex(tri.c, part.c, t)
  }
  function outside(o, x, y, z, r) {
    return x < o.x0 - r || x > o.x1 + r || y < o.y0 - r || y > o.y1 + r || z < o.z0 - r || z > o.z1 + r
  }
  // Exact double-sided leaf intersections. Only the short line segments
  // used for broad-phase enumeration are sampled, never the surface itself.
  function occluded(a, b, t) {
    line.origin.copy(a)
    line.direction.subVectors(b, a)
    const length = line.direction.length()
    if (length < 1e-6) return false
    line.direction.divideScalar(length)
    const count = Math.ceil(length / (2 * pad))
    for (let i = 0; i < count; i++) {
      p.copy(a).addScaledVector(line.direction, (length * (i + 0.5)) / count)
      const group = cells.get(key(cell(p.x), cell(p.y), cell(p.z)))
      if (!group) continue
      for (const o of group) {
        if (outside(o, p.x, p.y, p.z, pad)) continue
        const { part } = o
        pose(part, t)
        if (part.c) {
          if (!line.intersectTriangle(tri.a, tri.b, tri.c, false, q)) continue
        } else if (line.distanceSqToSegment(tri.a, tri.b, q) > (part.radius || 0) ** 2) continue
        if (line.origin.distanceToSquared(q) < length * length) return true
        // The closest point on the infinite ray may be past its end.
        if (!part.c) {
          v.subVectors(tri.b, tri.a)
          const u = w.subVectors(b, tri.a).dot(v) / (v.lengthSq() || 1)
          q.copy(tri.a).addScaledVector(v, Math.max(0, Math.min(1, u)))
          if (q.distanceToSquared(b) <= (part.radius || 0) ** 2) return true
        }
      }
    }
    return false
  }

  // Distance from the bird centre to a blade or the outside of a stem.
  // Only the supporting frond under the feet may touch during grip/release.
  function clearance(x, y, z, t, support = null, limit = pad) {
    limit = Math.min(limit, pad)
    const group = cells.get(key(cell(x), cell(y), cell(z)))
    if (!group) return limit
    p.set(x, y, z)
    let best = limit
    for (const o of group) {
      if (outside(o, x, y, z, best)) continue
      const { part } = o
      if (
        support?.crown &&
        support.crown === part.crown &&
        part.frond !== undefined &&
        part.frond === support.frond
      )
        continue
      pose(part, t)
      if (part.c) tri.closestPointToPoint(p, q)
      else {
        v.subVectors(tri.b, tri.a)
        const u = w.subVectors(p, tri.a).dot(v) / (v.lengthSq() || 1)
        q.copy(tri.a).addScaledVector(v, Math.max(0, Math.min(1, u)))
      }
      best = Math.min(best, p.distanceTo(q) - (part.radius || 0))
      if (best <= 0) return 0
    }
    return best
  }
  return { occluded, clearance }
}
