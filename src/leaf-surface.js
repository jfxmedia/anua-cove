import { Quaternion, Ray, Triangle, Vector3 } from 'three'
import { clamp, land } from './coast.js'
import { crownClosure } from './crown-cover.js'
import { tipRain } from './leaf-rain.js'
import { flutter } from './leaf-wind.js'

const a = new Vector3(), b = new Vector3(), centre = new Vector3()
const low = new Vector3(), high = new Vector3()

// Reference the mesh's Float32 attributes. Do not keep the generator's
// temporary arrays, duplicate its random draws or approximate a blade by a disk.
export function bindLeaves(env, geometry, blades) {
  const leaves = env.leaves ??= []
  const { position, breeze, uv } = geometry.attributes
  for (const leaf of blades) {
    const { begin, steps, spans, rows } = leaf
    const stride = spans + 1
    const count = (rows ? rows[steps - 1] + 2 : steps + 1) * stride
    low.setScalar(Infinity)
    high.setScalar(-Infinity)
    let width = 0, length = 0, wind = 0
    for (let i = 0; i < count; i++) {
      const k = begin + i
      a.fromBufferAttribute(position, k)
      low.min(a)
      high.max(a)
      wind = Math.max(wind, breeze.getX(k))
      if (i % stride === spans)
        width = Math.max(width, a.distanceTo(b.fromBufferAttribute(position, k - spans)))
      if (i >= stride && i % stride === spans / 2)
        length += a.distanceTo(b.fromBufferAttribute(position, k - stride))
    }
    centre.addVectors(low, high).multiplyScalar(.5)
    const { x, y, z } = centre
    const gain = rows ? .133 : .08
    if (steps * spans > 12) {
      // Rest-space strip bounds survive every pose. Include both banks
      // of an individual panel, never the extra row across its tear.
      const bounds = leaf.bounds = new Float32Array(steps * 6)
      for (let j = 0; j < steps; j++) {
        const first = begin + (rows ? rows[j] : j) * stride
        a.setScalar(Infinity)
        b.setScalar(-Infinity)
        let pad = 1e-5
        for (let k = first; k < first + 2 * stride; k++) {
          centre.fromBufferAttribute(position, k)
          a.min(centre)
          b.max(centre)
          pad = Math.max(pad, gain * breeze.getX(k))
        }
        a.addScalar(-pad).toArray(bounds, 6 * j)
        b.addScalar(pad).toArray(bounds, 6 * j + 3)
      }
    }
    Object.assign(leaf, {
      x, y, z, length, width, floor: land(x, z), radius: high.distanceTo(low) * .5,
      dx: high.x - x, dy: high.y - y, dz: high.z - z,
      // Maximum wind pulse, including MUSA's extra travelling wave,
      // plus the maximum wet bend. Contact is handled separately.
      margin: wind * gain,
      position, breeze, uv,
    })
    leaves.push(leaf)
  }
}

// Only construct points for touched triangles. Repeated samples and
// intersections share those points until the clock, hinge or rain changes.
export function poseLeaf(leaf, brush, t, rain, crowns) {
  const hinge = brush.hinges[leaf.id], q = hinge?.rotation
  const film = brush.leafRain
  const pose = leaf.pose ??= { points: [], stamp: 0 }
  if (pose.t === t && pose.x === rain.x && pose.y === rain.y && pose.crowns === crowns &&
      pose.film === film && pose.version === film?.version &&
      pose.qx === q?.x && pose.qy === q?.y && pose.qz === q?.z && pose.qw === q?.w) return
  pose.stamp++
  pose.hinge = hinge
  pose.t = t
  pose.rain = rain
  pose.x = rain.x
  pose.y = rain.y
  pose.crowns = crowns
  pose.film = film
  pose.live = film?.live(leaf.id)
  pose.version = film?.version
  pose.qx = q?.x
  pose.qy = q?.y
  pose.qz = q?.z
  pose.qw = q?.w
}

const hit = {}
function vertex(leaf, index) {
  const { pose, id, rows, uv } = leaf
  const point = pose.points[index] ??= new Vector3()
  if (point.stamp === pose.stamp) return point
  point.stamp = pose.stamp
  const k = leaf.begin + index
  const { x, y, z } = point.fromBufferAttribute(leaf.position, k)
  const wind = leaf.breeze.getX(k)
  const { hinge, t, film } = pose
  if (hinge && hinge.rotation.w !== 1)
    point.sub(hinge.pivot).applyQuaternion(hinge.rotation).add(hinge.pivot)
  let pulse = wind * flutter(id, x, z, t)
  if (rows) pulse *= 1.8 + .65 * Math.sin(6 * uv.getY(k) - 4.2 * t + id)
  point.x += .76 * pulse
  point.y += .63 * pulse
  point.z += .27 * pulse
  if (!pose.live && pose.x + pose.y === 0) return point
  if (point.crowns !== pose.crowns || point.cover === undefined) {
    point.crowns = pose.crowns
    point.cover = crownClosure(pose.crowns, x, y, z)
  }
  if (pose.live) {
    const u = rows ? ((4 * uv.getX(k)) % 1 - .016) / .968 : (index % (leaf.spans + 1)) / leaf.spans
    const v = rows ? (uv.getY(k) - .008) / .984 : Math.floor(index / (leaf.spans + 1)) / leaf.steps
    point.y -= film.bend(id, wind, u, v, pose.y * (1 - .58 * point.cover))
  } else {
    tipRain(id, t, point.cover, pose.rain, hit)
    const side = 2 * ((uv.getX(k) * 2) % 1) - 1
    const twist = rows ? 1 : 1 - .23 * Math.max(0, side * (2 * ((id * .375) % 1) - 1))
    point.y -= wind * twist * hit.bend
  }
  return point
}

// u goes across the blade, v along its midrib. Each triangle's right-angle
// corner and its two neighbours give both the exact point and the two
// surface tangents in metres per unit UV. Banana quads use the other diagonal.
export function sampleLeaf(leaf, u, v, out, du, dv) {
  const { rows, steps, spans } = leaf
  const x = clamp(u) * spans, y = clamp(v) * steps
  const i = Math.min(Math.floor(x), spans - 1), j = Math.min(Math.floor(y), steps - 1)
  const right = rows ? x - i + y - j > 1 : x - i > y - j
  const far = rows ? right : !right
  const stride = spans + 1
  const k = ((rows ? rows[j] : j) + Number(far)) * stride + i + Number(right)
  const origin = vertex(leaf, k)
  a.subVectors(vertex(leaf, k + (right ? -1 : 1)), origin)
  b.subVectors(vertex(leaf, k + (far ? -stride : stride)), origin)
  out.copy(origin)
    .addScaledVector(a, right ? i + 1 - x : x - i)
    .addScaledVector(b, far ? j + 1 - y : y - j)
  if (du) du.copy(a).multiplyScalar(right ? -spans : spans)
  if (dv) dv.copy(b).multiplyScalar(far ? -steps : steps)
  return out
}

// A torn row has two banks, still joined at the midrib. Release a bead
// only where the banks actually separate, never on the intact margin.
export function leafTear(leaf, u, fromV, toV) {
  const { rows, steps, spans } = leaf
  if (!rows) return 0
  const start = Math.floor(clamp(Math.min(fromV, toV)) * steps)
  const end = Math.min(steps - 1, Math.floor(clamp(Math.max(fromV, toV)) * steps))
  const direction = toV > fromV ? 1 : -1
  for (let j = direction > 0 ? start + 1 : end; j > start && j <= end; j += direction) {
    if (rows[j] === rows[j - 1] + 1) continue
    const x = clamp(u) * spans, i = Math.min(spans - 1, Math.floor(x))
    const k = rows[j] * (spans + 1) + i
    a.subVectors(vertex(leaf, k), vertex(leaf, k - spans - 1))
    b.subVectors(vertex(leaf, k + 1), vertex(leaf, k - spans))
    // Stay on the original bank when the caller samples the release point.
    if (a.lerp(b, x - i).lengthSq() > 1e-6) return j / steps - direction * 1e-8
  }
  return 0
}

const ray = new Ray(), crossing = new Vector3(), weights = new Vector3()
const inverse = new Quaternion()
// Swept, double-sided contact using Three's watertight ray test. A long
// frame can cross several folds. Report only the first wettable surface.
export function intersectLeaf(leaf, from, to, out) {
  const { rows, steps, spans, pose, margin, bounds } = leaf
  const hinge = pose.hinge
  a.copy(from)
  b.copy(to)
  if (hinge && hinge.rotation.w !== 1) {
    // Transform the segment back into the resting blade's tight bounds.
    const { pivot, rotation } = hinge
    inverse.copy(rotation).conjugate()
    a.sub(pivot).applyQuaternion(inverse).add(pivot)
    b.sub(pivot).applyQuaternion(inverse).add(pivot)
  }
  low.copy(a).min(b)
  high.copy(a).max(b)
  if (low.x > leaf.x + leaf.dx + margin || high.x < leaf.x - leaf.dx - margin ||
      low.z > leaf.z + leaf.dz + margin || high.z < leaf.z - leaf.dz - margin ||
      low.y > leaf.y + leaf.dy + margin || high.y < leaf.y - leaf.dy - margin) return false

  ray.origin.copy(from)
  const distance = ray.direction.subVectors(to, from).length()
  if (!distance) return false
  ray.direction.multiplyScalar(1 / distance)
  let nearest = Infinity
  const stride = spans + 1
  for (let j = 0; j < steps; j++) {
    const off = 6 * j
    if (bounds && (high.x < bounds[off] || low.x > bounds[off + 3] ||
      high.z < bounds[off + 2] || low.z > bounds[off + 5] ||
      high.y < bounds[off + 1] || low.y > bounds[off + 4])) continue
    const row = (rows ? rows[j] : j) * stride
    for (let i = 0; i < spans; i++) {
      for (let right = 0; right < 2; right++) {
        const far = rows ? right : 1 - right
        const k = row + i + right + far * stride
        const origin = vertex(leaf, k)
        const x = vertex(leaf, k + (right ? -1 : 1))
        const y = vertex(leaf, k + (far ? -stride : stride))
        if (!ray.intersectTriangle(origin, x, y, false, crossing)) continue
        const gap = from.distanceTo(crossing)
        if (gap >= nearest || gap > distance) continue
        if (!Triangle.getBarycoord(crossing, origin, x, y, weights)) continue
        nearest = gap
        out.fraction = gap / distance
        out.u = (i + (right ? 1 - weights.y : weights.y)) / spans
        out.v = (j + (far ? 1 - weights.z : weights.z)) / steps
      }
    }
  }
  return nearest < Infinity
}
