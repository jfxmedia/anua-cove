// Only the primary perspective view. A test must cover *every* ray to
// the moving bounds, before the plant, with room for depth quantisation.
import * as T from 'three'

const identity = new T.Matrix4()

// Verified against both normalized meshes of each closed scan in the
// asset test. The instance transform is rotation times nonuniform scale.
export function stoneCore(name, box, transform) {
  if (!/^(granite|tor|reef|shard)(-lo)?$/.test(name)) return null
  const scale = new T.Vector3().setFromMatrixScale(transform)
  const radius = (name.startsWith('tor') ? 0.26 : 0.15) * Math.min(scale.x, scale.y, scale.z) - 0.04
  if (radius < 0.12) return null
  return { box, center: box.getCenter(new T.Vector3()), radius, offset: new T.Vector3() }
}

// Index the real nonuniform survey, not an approximation to land().
// Round outwards to eighths of a metre, then to full mesh cells. Every
// coarse triangle stays in an aligned rectangle of step × step cells.
function axis(n, coord, step) {
  const start = coord(0), end = coord(n - 1)
  const lower = new Uint16Array(Math.ceil((end - start) * 8) + 1)
  let cell = 0
  for (let i = 0; i < lower.length; i++) {
    while (cell + step < n - 1 && coord(cell + step) <= start + i / 8) cell += step
    lower[i] = cell
  }
  return { start, end, lower, last: n - 1 }
}

function survey(mesh, step) {
  const home = mesh.userData.homeGridSize
  const [columns, rows] = home || mesh.userData.gridSize
  const p = mesh.geometry.attributes.position
  step ??= home ? 1 : 2
  const x = axis(columns, i => p.getX(i), step)
  const z = axis(rows, j => p.getZ(j * columns), step)
  return { x, z, columns, p, step }
}

// Include every possible triangle vertex under this rectangle, even
// across a diagonal or a coarse fan. Keep the plant on any uncertainty.
function separated(s, a, b, c, d, y, above) {
  const { x, z, columns, p, step } = s
  if (a <= x.start || b >= x.end || c <= z.start || d >= z.end) return false
  const left = x.lower[Math.floor((a - x.start) * 8)]
  const right = Math.min(x.last, x.lower[Math.ceil((b - x.start) * 8)] + step)
  const first = z.lower[Math.floor((c - z.start) * 8)]
  const last = Math.min(z.last, z.lower[Math.ceil((d - z.start) * 8)] + step)
  if ((last - first) * (right - left) > 256) return false
  for (let j = first; j <= last; j++)
    for (let i = j * columns + left; i <= j * columns + right; i++) {
      const h = p.getY(i)
      if (above ? !(h < y) : !(h > y)) return false
    }
  return true
}

export function vegetationOcclusion() {
  const rocks = []
  const eye = new T.Vector3(), forward = new T.Vector3()
  let patch, near, enabled
  function ground(mesh, step) {
    if (!mesh.userData.gridSize && !mesh.userData.homeGridSize) return
    const s = survey(mesh, step)
    return () => {
      if (!enabled || patch || !mesh.visible || !mesh.material.visible ||
          !mesh.material.depthTest || !mesh.material.depthWrite || !mesh.matrixWorld.equals(identity)) return
      // The entire near plane must start above this same continuous patch.
      if (separated(s, eye.x - near, eye.x + near, eye.z - near, eye.z + near, eye.y - near, true))
        patch = s
    }
  }
  function begin(camera, reduced) {
    rocks.length = 0
    patch = null
    enabled = reduced && camera.isPerspectiveCamera && camera.near >= 0.03
    if (!enabled) return
    eye.setFromMatrixPosition(camera.matrixWorld)
    forward.setFromMatrixColumn(camera.matrixWorld, 2).negate()
    const p = camera.projectionMatrix.elements
    near = camera.near * (1 + (1 + Math.abs(p[8])) / p[0] + (1 + Math.abs(p[9])) / p[5]) + 0.04
    if (near >= 0.5) enabled = false
  }
  // Register only instances in the current eye stream. Bound CPU work
  // to the four largest angular cores. Omitting a blocker is always safe.
  function stone(core) {
    if (!enabled) return
    const d = core.offset.subVectors(core.center, eye)
    core.depth = d.dot(forward)
    if (core.depth <= near + core.radius || core.box.distanceToPoint(eye) <= near) return
    core.size = core.radius * core.radius / d.lengthSq()
    if (core.size < 0.001) return
    let i = rocks.length
    while (i && rocks[i - 1].size < core.size) i--
    if (i < 4) {
      for (let j = Math.min(3, rocks.length); j > i; j--) rocks[j] = rocks[j - 1]
      rocks[i] = core
    }
  }
  function under(s, min, max, t, pad = 0.04, lift = 0) {
    const y = eye.y + (max.y + lift - eye.y) * t + pad
    const a = eye.x + (min.x - eye.x) * t - pad, b = eye.x + (max.x - eye.x) * t + pad
    const c = eye.z + (min.z - eye.z) * t - pad, d = eye.z + (max.z - eye.z) * t + pad
    return separated(s, a, b, c, d, y, false)
  }
  function hidden({ min, max }) {
    if (!enabled || (!patch && !rocks.length)) return false
    const x = (max.x + min.x) * 0.5 - eye.x, y = (max.y + min.y) * 0.5 - eye.y
    const z = (max.z + min.z) * 0.5 - eye.z
    const dx = (max.x - min.x) * 0.5, dy = (max.y - min.y) * 0.5, dz = (max.z - min.z) * 0.5
    const depth = x * forward.x + y * forward.y + z * forward.z
    const extent = dx * Math.abs(forward.x) + dy * Math.abs(forward.y) + dz * Math.abs(forward.z)
    if (depth - extent < 2 || depth + extent > 150) return false
    // An intermediate rectangle below the minimum guarantees a crossing
    // for every ray, even over the saddle between two high vertices.
    if (patch && (under(patch, min, max, 0.5) || under(patch, min, max, 0.75) ||
        under(patch, min, max, 0.25) || under(patch, min, max, 0.875))) return true
    // A common fraction along all rays puts the entire interpolated
    // box inside a closed rock. The near plane starts outside its AABB.
    for (let i = 0; i < rocks.length; i++) {
      const rock = rocks[i], t = rock.depth / depth
      if (t > 0.9) continue
      const ax = Math.abs(x * t - rock.offset.x) + dx * t
      if (ax >= rock.radius) continue
      const ay = Math.abs(y * t - rock.offset.y) + dy * t
      const az = Math.abs(z * t - rock.offset.z) + dz * t
      if (ax * ax + ay * ay + az * az < rock.radius * rock.radius) return true
    }
    return false
  }
  // Water reads the opaque depth at this same pixel. For distant sea
  // tiles, test whether every ray to the tile passes beneath the terrain
  // before reaching the water. Sample in metres from the lens so even a
  // distant horizon tile can be rejected by a nearby rise. A missed ridge
  // just leaves more triangles to the regular depth test.
  function behindBank({ min, max }) {
    if (!patch || max.y > 1.1) return false
    const dx = Math.max(0, min.x - eye.x, eye.x - max.x)
    const dz = Math.max(0, min.z - eye.z, eye.z - max.z)
    const range = Math.max(dx, dz)
    if (range < 12) return false
    // Leave another metre above the ordinary ocean's padded wave bounds.
    // The elevated spring and the refined near-shore patches never qualify.
    for (let distance = 5; distance <= 20 && distance < .8 * range; distance += 3) {
      if (under(patch, min, max, distance / range, .08, 1)) return true
    }
    return false
  }
  // Only the immutable home survey from a low creek lens. High climbing
  // views see over the bank, so keep the faster plain frustum there.
  function bank() {
    if (patch && eye.z > 16 && eye.z < 28 && eye.x > 3 && eye.x < 21 && eye.y < 2.55)
      return patch.p
  }
  return { ground, begin, stone, hidden, behindBank, bank }
}
