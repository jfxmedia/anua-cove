import { Vector3 } from 'three'
import { clamp, land } from './coast.js'
import { nearby } from './collisions.js'
import { cliffX } from './headland.js'

// Two stands on the planted eastern slope. Leave the long stretch of trail
// between the lower clearing and the upper strangler figs undisturbed.
function range(x, z) {
  if (x > 200 && x < 280 && z > 86 && z < 130) return 'tanager'
  if (x > 510 && z > 32 && z < 91 && x < cliffX(z)) return 'trogon'
}

// Keep the original shallow resting face and look for a second exposed
// section of wood. Cache the local geometry once per scan. The longest
// triangle edge sets the direction in which both feet can move.
function fork(mesh) {
  const position = mesh.attributes.position
  const a = new Vector3(), b = new Vector3(), c = new Vector3()
  const tangent = new Vector3(), normal = new Vector3()
  const faces = []
  let best, score = 0
  for (let i = 0; i < mesh.index.count; i += 3) {
    a.fromBufferAttribute(position, mesh.index.getX(i))
    b.fromBufferAttribute(position, mesh.index.getX(i + 1))
    c.fromBufferAttribute(position, mesh.index.getX(i + 2))
    normal.subVectors(b, a).cross(tangent.subVectors(c, a)).normalize()
    if (normal.y < 0.72) continue
    const centre = a.clone().add(b).add(c).divideScalar(3)
    if (Math.hypot(centre.x, centre.z) < 0.115) continue
    const ab = a.distanceToSquared(b), bc = b.distanceToSquared(c), ac = a.distanceToSquared(c)
    const longest = Math.max(ab, bc, ac)
    if (longest < 0.0025) continue
    if (longest === ab) tangent.subVectors(b, a)
    else if (longest === bc) tangent.subVectors(c, b)
    else tangent.subVectors(c, a)
    const value = normal.y - Math.abs(tangent.y) / Math.sqrt(longest) * 0.25
    const face = { centre, along: tangent.clone(), value }
    faces.push(face)
    if (normal.y >= 0.74 && value > score) {
      best = face
      score = value
    }
  }
  if (!best) return
  let other
  for (const face of faces) {
    if (face.centre.distanceToSquared(best.centre) < 0.08 ** 2) continue
    if (!other || face.value > other.value) other = face
  }
  return { best, other }
}

const cell = n => Math.floor(n / 6)

// The western shelf ends at the rise to the eastern trail. Use ground
// elevation, not the height of a grip: a tall tree is still lowland habitat.
// Ignore isolated patches beyond the ridge on the far side of the island.
function low(x, ground) {
  return x < 200 && ground >= 0.3 && ground <= 8.5
}

export function canopySites(colliders, branches) {
  const lowland = []
  const tanager = [], trogon = [], crowns = new Map(), forks = new Map()
  // Extra footholds are discovered independently of the seed perches.
  // A long bough does not change the number of birds or their initial draw.
  const grips = { tanager: [], trogon: [], lowland: [] }
  let twig = 0
  function add(p, dx, dy, dz, tree, fig, radius = 0, western = false, extra = false) {
    const species = western ? 'lowland' : range(p.x, p.z)
    const slope = dy / Math.hypot(dx, dz)
    if (!species || !Number.isFinite(slope) || Math.abs(slope) > 0.72) return
    // Project to an average face of the five-sided shoots on figs and
    // Cecropia, including the tilt. Scanned wood already sits on a face.
    const y = p.y + 0.91 * radius * Math.sqrt(1 + slope * slope)
    const site = { x: p.x, y, z: p.z, yaw: Math.atan2(dz, -dx), slope, species, tree, fig }
    if (fig) site.twig = twig
    const sites = extra ? grips[species] : western ? lowland : species === 'tanager' ? tanager : trogon
    sites.push(site)
    return site
  }

  function pachira(host, mesh, trail) {
    const { x, y, z, h, a, sx, sz } = host
    const western = branches && low(x, y + 0.059 * h)
    if (!mesh || (!western && !range(x, z))) return
    // Keep most perches by the trail, with occasional screened refuges
    // deeper in the stand. No random draws from the planting streams.
    if (!western && !trail && Math.sin(x * 2.37 + z * 1.92) < 0.81) return
    if (!forks.has(mesh)) forks.set(mesh, fork(mesh))
    const pick = forks.get(mesh)
    if (!pick) return
    const c = Math.cos(a), s = Math.sin(a)
    const world = p => new Vector3(p.x * sx * c + p.z * sz * s, p.y * h, p.z * sz * c - p.x * sx * s)
    const origin = new Vector3(x, y, z)
    const v = world(pick.best.along)
    const p = world(pick.best.centre).add(origin)
    const tree = 'pachira-' + Math.round(x * 100) + '-' + Math.round(z * 100)
    const rest = add(p, v.x, v.y, v.z, tree, false, 0, western)
    // A line through the centroid parallel to an edge stays on the face
    // for one third of that edge in each direction. Leave toe room at
    // both ends, including on nonuniformly scaled and rotated trees.
    const span = Math.hypot(v.x, v.z)
    const step = Math.min(0.36, span / 3 - 0.035)
    if (rest && step >= 0.16) {
      rest.twig = tree
      for (const side of [-1, 1]) {
        const q = p.clone().addScaledVector(v, side * step / span)
        const grip = add(q, v.x, v.y, v.z, tree, false, 0, western, true)
        if (grip) grip.twig = tree
      }
    }
    if (pick.other) {
      const q = world(pick.other.centre).add(origin)
      const u = world(pick.other.along)
      if (q.distanceToSquared(p) > 0.74 ** 2 && Math.hypot(u.x, u.z) > 0.11)
        add(q, u.x, u.y, u.z, tree, false, 0, western, true)
    }
  }
  function western(x, y, z, h, a, mesh) {
    if (!branches || !mesh) return
    pachira({ x, y, z, h, a, sx: h, sz: h }, mesh, true)
    crown(x, z, y + 1.06 * h, 0.42 * h)
  }
  function fig(station, path) {
    if (!range(path[0].x, path[0].z)) return
    twig++
    for (const i of [1, 4]) {
      const a = path[i], b = path[i + 1]
      const r = 0.026 * (1 - 0.91 * (i + 0.5) / (path.length - 1))
      add(a.clone().lerp(b, 0.5), b.x - a.x, b.y - a.y, b.z - a.z, 'fig-' + station, true, r)
    }
  }
  function cecropia(x, a, b, width) {
    const western = branches && low(x, land(a.x, a.z))
    if (!western && !range(a.x, a.z)) return
    add(a.clone().lerp(b, 0.6), b.x - a.x, b.y - a.y, b.z - a.z, 'cecropia-' + x, false, width * 0.318, western)
  }

  // Broad envelopes based on the same mature crowns as the sky field.
  // Leaves screen a sight line but only terrain and solid stems veto flight.
  function crown(x, z, y, radius) {
    if (!range(x, z) && !(branches && x < 207 && y < 37)) return
    const volume = { x, z, y: y - 0.53 * radius, r: radius * 0.68 }
    for (let i = cell(x - radius); i <= cell(x + radius); i++)
      for (let j = cell(z - radius); j <= cell(z + radius); j++) {
        const key = i + 256 * j
        if (!crowns.has(key)) crowns.set(key, [])
        crowns.get(key).push(volume)
      }
  }
  function cover(x, y, z) {
    let density = 0
    const group = crowns.get(cell(x) + 256 * cell(z))
    if (!group) return 0
    for (const p of group) {
      const d = (x - p.x) ** 2 + (z - p.z) ** 2 + 2 * (y - p.y) ** 2
      density += Math.max(0, 1 - d / (p.r * p.r))
    }
    return clamp(density)
  }
  function clear(x, y, z, r = 0.12) {
    if (y <= land(x, z) + r) return false
    for (const o of nearby(colliders, x, z, r)) {
      if (y > o.top + r || (o.bottom != null && y < o.bottom - r)) continue
      if ((x - o.x) ** 2 + (z - o.z) ** 2 < (o.rx + r) ** 2) return false
    }
    return true
  }
  function visible(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z
    const n = Math.ceil(Math.hypot(dx, dy, dz) / 0.25)
    let leaves = 0
    for (let i = 1; i < n; i++) {
      const x = a.x + dx * (i / n), y = a.y + dy * (i / n), z = a.z + dz * (i / n)
      if (!clear(x, y, z, 0)) return false
      leaves += cover(x, y, z)
      if (leaves > 3) return false
    }
    return true
  }
  // Use the completed obstacle grid, including trees planted after these
  // branches. Keep one clearance margin around the landing and its wings.
  function finish() {
    // The sea-grape collector runs after the broadleaf pass. Keep its
    // measured woody grips but not moving palm ribs or grackle food state.
    for (const p of branches ?? []) {
      if (p.type !== 'branch' || p.species !== 'sea-grape' || Math.abs(p.slope) > 0.72) continue
      const { x, y, z, yaw, slope } = p
      lowland.push({ x, y, z, yaw, slope, tree: p.crown, scrub: true, species: 'lowland', fig: false })
    }
    for (const sites of [tanager, trogon, lowland, ...Object.values(grips)]) {
      let count = 0
      for (const p of sites) {
        if (!clear(p.x, p.y, p.z, 0.24)) continue
        p.cover = cover(p.x, p.y + 1.8, p.z)
        sites[count++] = p
      }
      sites.length = count
    }
  }
  return { tanager, trogon, lowland, grips, western, pachira, fig, cecropia, crown, finish, clear, visible }
}
