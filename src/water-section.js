import { Box3, Matrix3, Matrix4, Vector3 } from 'three'
import { land, rng, smooth } from './coast.js'
import { surveyIndex, nearbySources } from './shore-pages.js'
import { releaseContact } from './surface-contact.js'

// Slice the triangles once along the dominant horizontal tangent. A face
// contributes short segments at fixed stations, not a convex footprint.
// Separate posts, open doors and both sides of an arch remain separate.
export function sectionLines(geometry, pitch, up, u, v) {
  const p = geometry.attributes.position
  const index = geometry.index
  const lines = []
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3()
  const normal = new Vector3(),
    edge = new Vector3()
  const ends = [new Vector3(), new Vector3()]
  let axis, cut, count
  function cross(u, v) {
    if (u[axis] <= cut === v[axis] <= cut) return
    ends[count++].lerpVectors(u, v, (cut - u[axis]) / (v[axis] - u[axis]))
  }
  const start = geometry.drawRange.start
  const end = Math.min(index?.count ?? p.count, start + geometry.drawRange.count)
  for (let i = start; i + 2 < end; i += 3) {
    a.fromBufferAttribute(p, index ? index.getX(i) : i)
    b.fromBufferAttribute(p, index ? index.getX(i + 1) : i + 1)
    c.fromBufferAttribute(p, index ? index.getX(i + 2) : i + 2)
    normal.subVectors(b, a).cross(edge.subVectors(c, a)).normalize()
    if (!(normal.lengthSq() > 0) || Math.abs(normal[up]) > 0.995) continue
    axis = Math.abs(normal[v]) > Math.abs(normal[u]) ? u : v
    const low = Math.min(a[axis], b[axis], c[axis])
    const high = Math.max(a[axis], b[axis], c[axis])
    for (let j = Math.ceil(low / pitch - 0.5); (j + 0.5) * pitch < high; j++) {
      cut = (j + 0.5) * pitch
      count = 0
      cross(a, b)
      cross(b, c)
      cross(c, a)
      if (count !== 2 || ends[0].distanceToSquared(ends[1]) < 1e-12) continue
      lines.push({ a: ends[0].clone(), b: ends[1].clone(), normal: normal.clone() })
    }
  }
  return lines
}

// Sample the shared simulated level, including local basins. Pad the grid
// for both the foam outlet and the incoming wave probe.
export function waveGrid(shore) {
  const heights = new Float32Array(13 * 13)
  let left, south, dx, dz, min, max
  function fill(box, time) {
    min = Infinity
    max = -Infinity
    left = box.min.x - 0.25
    south = box.min.z - 0.25
    dx = (box.max.x + 0.25 - left) / 12
    dz = (box.max.z + 0.25 - south) / 12
    for (let j = 0; j <= 12; j++)
      for (let i = 0; i <= 12; i++) {
        const y = (heights[j * 13 + i] = shore.level(left + i * dx, south + j * dz, time))
        min = Math.min(min, y)
        max = Math.max(max, y)
      }
  }
  function sample(x, z) {
    const u = Math.max(0, Math.min(12, (x - left) / dx))
    const v = Math.max(0, Math.min(12, (z - south) / dz))
    const i = Math.min(11, u | 0),
      j = Math.min(11, v | 0)
    const k = j * 13 + i,
      f = u - i,
      g = v - j
    return (
      (1 - g) * ((1 - f) * heights[k] + f * heights[k + 1]) +
      g * ((1 - f) * heights[k + 13] + f * heights[k + 14])
    )
  }
  return {
    fill,
    sample,
    get min() {
      return min
    },
    get max() {
      return max
    },
  }
}

export function meshSection(shore, lines, pitch, bounds, strength, u, v) {
  const previous = new Matrix4(),
    normals = new Matrix3()
  const worldA = new Vector3(),
    worldB = new Vector3(),
    n = new Vector3()
  const local = new Vector3(),
    point = new Vector3(),
    old = new Vector3()
  const box = new Box3()
  const patches = new Map()
  let last = -Infinity,
    random,
    fixed,
    serial = 0
  const fixedBox = new Box3(),
    fixedPose = new Matrix4()
  // Preserve exact horizontal coordinates, including signed zero. All
  // endpoint levels read the same committed water surface during a step.
  const negativeZero = Symbol()
  function key(value) {
    return Object.is(value, -0) ? negativeZero : value
  }
  function bake(matrix) {
    const byX = new Map(), cache = []
    const creek = shore.fixedLevel && shore.creek
    normals.getNormalMatrix(matrix)
    function endpoint(p) {
      const x = key(p.x), z = key(p.z)
      let byZ = byX.get(x)
      if (!byZ) byX.set(x, (byZ = new Map()))
      let at = byZ.get(z)
      if (!at) {
        at = { x: p.x, z: p.z, serial: -1, level: shore.fixedLevel?.(p.x, p.z),
          rest: creek?.sectionRest?.(p.x, p.z) ?? NaN }
        byZ.set(z, at)
      }
      return at
    }
    for (const line of lines) {
      const a = worldA.copy(line.a).applyMatrix4(matrix)
      const b = worldB.copy(line.b).applyMatrix4(matrix)
      if (Math.min(a.y, b.y) > 1.1 || Math.max(a.y, b.y) < -0.65) continue
      n.copy(line.normal).applyNormalMatrix(normals)
      const len = Math.hypot(n.x, n.z)
      if (len < 0.15) continue
      const atA = endpoint(a), atB = endpoint(b)
      const da = a.y - atA.rest, db = b.y - atB.rest
      cache.push({ line, a: a.clone(), b: b.clone(), x: a.x, z: a.z, atA, atB,
        nx: n.x / len, nz: n.z / len, low: Math.min(da, db), high: Math.max(da, db) })
    }
    fixed = { creek, cache, nearby: nearbySources(cache, 18.001) }
    fixedPose.copy(matrix)
    fixedBox.copy(bounds).applyMatrix4(matrix)
  }
  function fixedSample(at, time) {
    if (at.serial === serial) return at.value
    at.serial = serial
    return (at.value = at.level ? at.level(time) : shore.level(at.x, at.z, time))
  }
  function reset() {
    last = -Infinity
    patches.clear()
  }
  function step(matrix, t, wake, emit, grid, player) {
    if (t === last) return
    const dt = t - last
    if (dt < 0 || dt > 0.35) reset()
    if (!Number.isFinite(last)) random = rng(753)
    serial++
    if (grid) {
      box.copy(bounds).applyMatrix4(matrix)
      grid.fill(box, t)
      normals.getNormalMatrix(matrix)
    } else {
      // The static mesh's original section order matters for patch
      // ownership. Bake only fixed rigid poses; moving props still follow
      // the original grid and world transforms.
      if (!fixed || fixed.creek !== (shore.fixedLevel && shore.creek) || !fixedPose.equals(matrix)) bake(matrix)
      box.copy(fixedBox)
    }
    const top = grid?.max ?? 1.1,
      bottom = grid?.min ?? -0.65
    const sample = grid?.sample ?? ((x, z) => shore.level(x, z, t))
    const candidates = grid ? lines : player ? fixed.nearby(player) : fixed.cache
    const range = grid ? null : fixed.creek?.sectionRange
    for (const record of candidates) {
      // Both endpoints are strictly dry or both strictly submerged.
      // A missing stencil makes both bounds NaN, retaining the exact
      // sampler alongside all possible crossings and equality cases.
      if (range && (record.low > range.max || record.high < range.min)) continue
      const line = grid ? record : record.line
      const a = grid ? worldA.copy(line.a).applyMatrix4(matrix) : record.a
      const b = grid ? worldB.copy(line.b).applyMatrix4(matrix) : record.b
      if (grid && (Math.min(a.y, b.y) > top || Math.max(a.y, b.y) < bottom)) continue
      if (player && (Math.abs(a.x - player.x) > 18 || Math.abs(a.z - player.z) > 18)) continue
      const da = a.y - (grid ? sample(a.x, a.z) : fixedSample(record.atA, t)),
        db = b.y - (grid ? sample(b.x, b.z) : fixedSample(record.atB, t))
      if (!Number.isFinite(da + db) || da > 0 === db > 0) continue
      const f = da / (da - db)
      local.lerpVectors(line.a, line.b, f)
      point.lerpVectors(a, b, f)
      let nx = record.nx, nz = record.nz
      if (grid) {
        n.copy(line.normal).applyNormalMatrix(normals)
        const len = Math.hypot(n.x, n.z)
        if (len < 0.15) continue
        nx = n.x / len
        nz = n.z / len
      }
      const x = point.x + nx * 0.058,
        z = point.z + nz * 0.058
      const i = surveyIndex(x, z, shore.w, shore.pages)
      const pool = shore.local?.(x, z)
      const j = pool?.model && pool.time !== null ? pool.index(x, z) : -1
      const weight = j < 0 ? 0 : pool.weight[j]
      if (weight && (pool.solid[j] || pool.model.depth[j] < 0.002)) continue
      // Keep history on the object, independent of which triangle the
      // water currently cuts. Merge seams and overlapping thin details.
      const key = Math.floor(local[u] / pitch) + 65536 * Math.floor(local[v] / pitch)
      let patch = patches.get(key)
      if (patch?.time === t) continue
      const y = sample(x, z)
      const bed = land(x, z)
      if (!(y > bed + 0.004)) continue
      if (!patch) {
        patch = { air: 0, armed: true, wakeSite: patches.size % 3 === 0 }
        patches.set(key, patch)
      } else {
        // Transform the same material point twice. Water sliding along
        // a sloping plank is not horizontal motion of the plank itself.
        old.copy(local).applyMatrix4(previous)
        // Use the same solved current as the foam, including beyond
        // the survey. Fade back to the wider current at the grid rim.
        // Open ocean still has the moving waterline and relative hull
        // motion for the wake even where neither current grid reaches.
        const ux = i < 0 ? 0 : shore.velocityX[i]
        const uz = i < 0 ? 0 : shore.velocityZ[i]
        const bodyX = (point.x - old.x) / dt, bodyZ = (point.z - old.z) / dt
        const vx = (weight ? ux + weight * (pool.model.u[j] - ux) : ux) - bodyX
        const vz = (weight ? uz + weight * (pool.model.v[j] - uz) : uz) - bodyZ
        const lift = (y - patch.y) / dt
        const rise = lift - (point.y - old.y) / dt
        const immersion = y - Math.max(box.min.y, bed)
        const wet = smooth(0.004, 0.1, immersion) * smooth(0, 0.04, box.max.y - y)
        if (weight && wet) {
          // Block only the incoming normal component over the fraction
          // of a cell swept by the face. Leave the tangent, volume and
          // air intact so the next water step can carry them around it.
          const { u, v } = pool.model
          const closing = (bodyX - u[j]) * nx + (bodyZ - v[j]) * nz
          if (closing > 0) {
            const speed = Math.min(2.45, closing)
            const drag = 1 - Math.exp(-dt * speed * strength * wet * weight / pool.dx)
            const impulse = speed * drag
            const nextX = u[j] + nx * impulse, nextZ = v[j] + nz * impulse
            const scale = 2.45 / Math.max(2.45, Math.hypot(nextX, nextZ))
            u[j] = nextX * scale
            v[j] = nextZ * scale
          }
        }
        releaseContact(shore, wake, emit, random, sample, patch, {
          t,
          dt,
          x,
          z,
          y,
          nx,
          nz,
          vx,
          vz,
          lift,
          rise,
          immersion,
          wet,
          strength,
        })
      }
      patch.time = t
      patch.y = y
    }
    for (const [key, patch] of patches) if (patch.time !== t) patches.delete(key)
    previous.copy(matrix)
    last = t
  }
  return { step, reset }
}
