import { Vector3 } from 'three'
import { land } from './coast.js'
import { crownClosure } from './crown-cover.js'
import { intersectLeaf, poseLeaf, sampleLeaf } from './leaf-surface.js'

// The lower creek, first trail and lianas joining them. Grip dimensions
// and height limits are tuning for the small flycatcher's feet and reach.
const local = (x, z) => x > -5 && x < 13 && z > 12 && z < 26
const dry = { x: 0, y: 0 }
const vertex = (p, k) => new Vector3(
  Math.fround(p[k * 3]), Math.fround(p[k * 3 + 1]), Math.fround(p[k * 3 + 2]))

function support(kind, radius, { x, y, z }, tangent) {
  const yaw = Math.atan2(tangent.z, -tangent.x)
  const slope = tangent.y / Math.hypot(tangent.x, tangent.z)
  return { x, y, z, yaw, slope, radius, kind }
}

// Save just the supporting edges, never the generator's temporary arrays.
function edge(env, plant, kind, radius, a, b) {
  const tangent = b.sub(a)
  if (Math.abs(tangent.y) > .61 * Math.hypot(tangent.x, tangent.z)) return
  const center = a.addScaledVector(tangent, .5)
  const grips = env.todyGrips ??= []
  grips.push({ plant, kind, radius, center, tangent })
}

export function todyStem(env, axis, p, k, length) {
  if (!local(axis.x, axis.z) || length < .24) return
  // Centre the toes along the petiole, halfway between its two sides.
  const a = vertex(p, k), b = vertex(p, k + 2)
  const radius = .5 * a.distanceTo(vertex(p, k + 1))
  edge(env, axis, 'stem', radius, a.lerp(vertex(p, k + 1), .5), b.lerp(vertex(p, k + 3), .5))
}

export function todyVine(env, p, rings, sides, radius, taper) {
  const first = p.length / 3 - rings * sides
  const plant = {}
  for (let i = 1; i < rings; i++) {
    const start = first + (i - 1) * sides
    if (!local(p[start * 3], p[start * 3 + 2])) continue
    const r = radius * (1 - taper * (i - .5) / (rings - 1))
    if (r < .003 || r > .017) continue
    // Follow the highest longitudinal seam. A cylinder approximation
    // would leave daylight above triangular and four-sided vines.
    let k = start
    const height = j => p[j * 3 + 1] + p[(j + sides) * 3 + 1]
    for (let j = start + 1; j < start + sides; j++) if (height(j) > height(k)) k = j
    edge(env, plant, 'vine', r, vertex(p, k), vertex(p, k + sides))
  }
}

const center = new Vector3(), tangent = new Vector3()
function followStem({ center: rest, tangent: axis, radius }, hinge) {
  return () => {
    const { pivot, rotation } = hinge
    center.copy(rest).sub(pivot).applyQuaternion(rotation).add(pivot)
    tangent.copy(axis).applyQuaternion(rotation)
    return support('stem', radius, center, tangent)
  }
}

function followLeaf(leaf, v, brush, u) {
  return t => {
    poseLeaf(leaf, brush, t, u.rainState?.value ?? dry, u.ridgeCover?.value)
    sampleLeaf(leaf, .5, v, center, undefined, tangent)
    return support('leaf', .004, center, tangent)
  }
}

// Test only local rosettes and bananas. Their rest bounds include gusts
// and rain. A bent hinge can swing outside its cells, so check touched
// blades separately until they spring back into place.
export function todySights(env, u = {}) {
  const { brush } = env
  const cells = new Map(), blades = new Map(), hit = {}
  for (const leaf of env.leaves ?? []) {
    const { x, z, dx, dz, margin } = leaf
    const left = x - dx - margin, right = x + dx + margin
    const near = z - dz - margin, far = z + dz + margin
    if (left > 15 || right < -7 || near > 28 || far < 10) continue
    const entry = { leaf, stamp: 0 }
    blades.set(leaf.id, entry)
    for (let j = Math.floor(near); j <= far; j++) for (let i = Math.floor(left); i <= right; i++) {
      const key = i + 64 * j
      if (!cells.has(key)) cells.set(key, [])
      cells.get(key).push(entry)
    }
  }
  const from = new Vector3(), to = new Vector3()
  let stamp = 0
  function crosses(entry, t) {
    if (entry.stamp === stamp) return false
    entry.stamp = stamp
    const { leaf } = entry
    if (brush.hinges[leaf.id].rotation.w === 1) {
      if (Math.min(from.y, to.y) > leaf.y + leaf.dy + leaf.margin ||
          Math.max(from.y, to.y) < leaf.y - leaf.dy - leaf.margin) return false
    }
    poseLeaf(leaf, brush, t, u.rainState?.value ?? dry, u.ridgeCover?.value)
    return intersectLeaf(leaf, from, to, hit)
  }
  return (a, b, t) => {
    stamp++
    from.copy(a)
    to.copy(b)
    const left = Math.floor(Math.min(from.x, to.x)), right = Math.max(from.x, to.x)
    const near = Math.floor(Math.min(from.z, to.z)), far = Math.max(from.z, to.z)
    for (let j = near; j <= far; j++) for (let i = left; i <= right; i++) {
      const bucket = cells.get(i + 64 * j)
      if (bucket) for (const entry of bucket) if (crosses(entry, t)) return true
    }
    if (brush?.active) for (const hinge of brush.active) {
      const entry = blades.get(hinge.id)
      if (entry && crosses(entry, t)) return true
    }
    return false
  }
}

export function todySites(env, u = {}, crossesLeaf = todySights(env, u)) {
  const sites = [], plants = new Map()
  function accept(site, plant) {
    const { x, y, z, slope } = site
    if (!local(x, z) || !(Math.abs(slope) <= .61)) return
    const height = y - land(x, z)
    if (height < .42 || height > 3.85 || (env.canopy && !env.canopy.clear(x, y + .05, z, .085))) return
    if (crossesLeaf({ x, y: y + .012, z }, { x, y: y + .085, z }, 0)) return
    if (!plants.has(plant)) plants.set(plant, plants.size)
    site.plant = plants.get(plant)
    site.cover = crownClosure(u.ridgeCover?.value, x, y, z)
    sites.push(site)
    return site
  }
  for (const grip of env.todyGrips ?? []) {
    const { plant, kind, radius, center, tangent } = grip
    const site = accept(support(kind, radius, center, tangent), plant)
    const hinge = env.brush?.hinges?.[plant.id]
    if (site && hinge) site.sample = followStem(grip, hinge)
  }
  // Ginger and taro blades share their exact triangle, wind, wet load
  // and contact pose with the island's droplets. Group by root so a
  // sideways hop can reach the next independently hinged leaf.
  for (const leaf of env.leaves ?? []) {
    if (leaf.type > 1 || !local(leaf.x, leaf.z) || leaf.length < .26 || leaf.width < .05) continue
    const { position, begin, steps, spans, id } = leaf
    const pivot = env.brush.hinges[id].pivot
    const plant = pivot.x + '/' + pivot.z
    const first = Math.floor(steps * .28)
    const last = leaf.length > .54 ? Math.floor(steps * .5) : first
    for (const row of first === last ? [first] : [first, last]) {
      const k = begin + row * (spans + 1) + spans / 2
      center.fromBufferAttribute(position, k)
      tangent.fromBufferAttribute(position, k + spans + 1).sub(center)
      center.addScaledVector(tangent, .5)
      const site = accept(support('leaf', .004, center, tangent), plant)
      if (site) site.sample = followLeaf(leaf, (row + .5) / steps, env.brush, u)
    }
  }
  return sites
}
