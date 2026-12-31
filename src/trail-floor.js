import { moistureAt } from './forest-climate.js'
import { creekAt } from './jungle-creek.js'
// Two moving grids of stable terrain cells. Only upload new instance data when visible membership changes.
import {
  Vector3,
  Matrix4,
  Quaternion,
  Box3,
  InstancedMesh,
  InstancedBufferAttribute,
  Sphere,
} from 'three'
import { smooth, rng } from './coast.js'
import { changedItems } from './dynamic-attributes.js'
import { nearestTrail } from './mountain.js'
import { aroid, litter, fernBrake, standVigor } from './trail-plants.js'
import { sunlight } from './clearings.js'
function interval(axis, value) {
  let low = 0,
    high = axis.length - 1
  for (; high - low > 1;) {
    const i = (high + low) >> 1
    if (axis[i] <= value) {
      low = i
    } else {
      high = i
    }
  }
  return low
}
export function floorSample(patches, x, z) {
  for (const { x: s, z: i, points: o, sample } of patches) {
    if (sample) {
      const result = sample(x, z)
      if (result) return result
      continue
    }
    if (x < s[0] || z < i[0] || x > s.at(-1) || z > i.at(-1)) continue
    const A = interval(s, x),
      r = interval(i, z),
      a = s.length,
      Q = r * a + A,
      D = s[A + 1] - s[A],
      P = i[r + 1] - i[r],
      c = (x - s[A]) / D,
      l = (z - i[r]) / P,
      U = o.getY(Q + 1),
      h = o.getY(Q + a),
      g = c + l > 1,
      f = o.getY(g ? Q + a + 1 : Q),
      u = (g ? f - h : U - f) / D,
      w = (g ? f - U : h - f) / P
    return {
      y: f + D * (g ? c - 1 : c) * u + P * (g ? l - 1 : l) * w,
      slopeX: u,
      slopeZ: w,
    }
  }
  return null
}
const radius = 4
const divisions = 7
const cells = (2 * radius + 1) ** 2
const up = new Vector3(0, 1, 0)
export function floorCell(patches, col, row, ferns = false) {
  const size = ferns ? 7 : 3,
    items = [],
    x0 = col * size,
    z0 = row * size
  if ((z0 + size < 30 && x0 + size < 59) || (ferns && x0 + size < 62 && z0 + size < 55)) return items
  const seed = Math.imul(col, 73856093) ^ Math.imul(row, 19349663) ^ 146157,
    random = rng(seed),
    retention = rng(seed ^ 76503239),
    yaw = new Quaternion(),
    tilt = new Quaternion(),
    uphill = new Vector3(),
    anchor = new Vector3(),
    scale = new Vector3()
  for (let h = 0; h < divisions * divisions; h++) {
    function place(id, width, rise, depth, sink, tiltWeight, color) {
      anchor.set(worldX, height - sink, worldZ)
      uphill.set(-tiltWeight * slopeX, 1, -tiltWeight * slopeZ).normalize()
      yaw.setFromAxisAngle(up, random() * 2 * Math.PI)
      // Consume the original yaw before thinning a patch. This keeps every
      // later root in the same place as the surveyed stand.
      if (tiltWeight === 1) {
        // Litter lodges on gentler slopes, even just beneath an exposed crest.
        if (hold > (0.56 + 0.44 * vigor) * (1 - 0.78 * smooth(0.48, 1.25, grade))) return
      } else {
        const grass = id.startsWith('grass')
        if (hold > (grass ? 0.36 + 0.64 * vigor : vigor)) return
        const growth = 0.26 + 0.74 * vigor
        width *= growth
        rise *= growth
        depth *= growth
      }
      yaw.premultiply(tilt.setFromUnitVectors(up, uphill))
      scale.set(width, rise, depth)
      items.push({ id, matrix: new Matrix4().compose(anchor, yaw, scale), color })
    }
    const worldX = x0 + (((h % divisions) + random()) * size) / divisions,
      worldZ = z0 + ((Math.floor(h / divisions) + random()) * size) / divisions,
      density = Math.max(smooth(30, 35, worldZ), smooth(59, 66, worldX))
    if (!density || random() > density) continue
    const sample = floorSample(patches, worldX, worldZ)
    if (!sample || sample.y < 1.8 || creekAt(worldX, worldZ)?.bank < 0.21) continue
    const { y: height, slopeX, slopeZ } = sample,
      grade = Math.hypot(slopeX, slopeZ)
    if (grade > 1.6) continue
    const vigor = standVigor(worldX, worldZ, height, grade),
      hold = retention(),
      distance = nearestTrail(worldX, worldZ)?.distance ?? 6,
      edge =
        distance +
        0.09 * Math.sin(1.7 * worldX + 0.68 * worldZ) +
        0.058 * Math.sin(2.1 * worldZ - 1.1 * worldX),
      margin = smooth(0.57, 0.9, edge),
      cover =
        0.49 +
        0.23 * Math.sin(1.3 * worldX + 0.52 * worldZ) +
        0.21 * Math.cos(1.48 * worldZ - 0.81 * worldX) +
        0.1 * Math.sin(4.1 * worldX + 2.4 * worldZ),
      light = sunlight(worldX, worldZ),
      tone = 0.74 + 0.29 * random()
    if (ferns) {
      if (distance > 1.1 && random() > 0.27 * light + 0.21 * (1 - cover)) {
        const L = 0.72 + 1.12 * random(),
          G = 0.81 + random() * 0.72,
          F = 'brake' + Math.floor(3 * random()),
          R = G * (0.8 + 0.39 * random()),
          S = 1.1 * Math.max(G, R) + 0.62 * L * 0.31 * grade,
          Y = Math.min(1, (distance - 0.36) / S)
        place(F, G * Y, L * Y, R * Y, 0.038, 0.31, [tone * 0.71, tone * 0.81, tone * 0.62])
      }
      continue
    }
    const variant = () => Math.floor(4 * random()),
      verge = smooth(0.38, 0.81, edge) * (1 - smooth(1.02, 1.95, edge)),
      chance = (0.13 * margin + 0.57 * verge) * (0.57 + 0.96 * cover),
      draw = random()
    if (distance > 0.44 && draw < chance) {
      const L = 0.61 + 0.65 * random()
      place('drift' + variant(), L, 0.75 + 1.19 * random(), L * (0.65 + 0.52 * random()), 0.003, 1, [
        tone,
        0.77 + 0.31 * random(),
        0.73 + 0.29 * random(),
      ])
    } else if (draw < chance + 0.084 + 0.31 * smooth(0.18, 0.72, edge)) {
      const L = 0.31 + 0.68 * random()
      place('leaf' + variant(), L, L, L * (0.64 + 0.66 * random()), 0.004, 1, [
        tone + 0.21,
        tone,
        tone * 0.84,
      ])
    }
    if (!(distance < 0.57)) {
      if (random() < 0.039 + 0.13 * verge) {
        const L = random() < 0.48,
          G = L ? 0.17 + 0.54 * random() : 0.12 + 0.4 * random(),
          F = L ? 'stick' + Math.floor(3 * random()) : 'chip' + Math.floor(2 * random())
        place(F, G * (0.46 + 0.38 * random()), G * 0.59, G, 0, 1, [
          0.98 * tone,
          0.83 * tone,
          0.65 * tone,
        ])
      }
      if (random() < margin * (0.36 + 0.76 * cover + 0.28 * light)) {
        const L =
            (0.24 + 0.48 * random() + 0.44 * cover + 0.28 * light) *
            (0.33 + 0.67 * smooth(0.62, 1.55, edge)),
          G = (0.56 + L * 0.65) * (0.4 + 0.6 * smooth(0.58, 1.25, edge)),
          F = 0.63 + 0.45 * random() + 0.31 * light
        place('grass' + variant(), G, L, G * (0.66 + 0.54 * random()), 0.013, 0.24, [
          F * (0.79 + 0.29 * random()),
          F * (0.78 + 0.25 * random()),
          F * (0.69 + 0.31 * random()),
        ])
      }
      if (distance > 1.01 && random() < (0.13 + 0.25 * (1 - cover)) * (1 - 0.8 * light)) {
        const L = random() < 0.55 ? 'fern' : random() < 0.5 ? 'calathea' : 'arum',
          G = L !== 'fern' && cover > 0.48 && moistureAt(worldX, worldZ) > 0.54 ? 'quequeste' : L,
          F = (0.41 + 0.86 * random()) * smooth(0.7, 1.54, distance)
        place(G, F, F * (0.52 + 0.56 * random()), F * (0.72 + 0.51 * random()), 0.027, 0.17, [
          tone * 0.7,
          tone,
          0.69 * tone,
        ])
      }
    }
  }
  return items
}
export function trailFloor(world, env) {
  const litter = floorLayer(world, env, false),
    ferns = floorLayer(world, env, true)
  return (origin, volume) => {
    litter(origin, volume)
    ferns(origin, volume)
  }
}
function floorLayer(world, env, ferns) {
  const size = ferns ? 7 : 3,
    batches = new Map(),
    eye = new Vector3(),
    capacity = cells * divisions * divisions
  function register(id, geometry, texture, flags) {
    const f = env.material(texture, ['DOUBLE', 'FLOOR_PATCH', ...flags])
    for (const w of [f, f.sunPass])
      w.uniforms.floorEye = {
        value: eye,
      }
    const u = new InstancedMesh(geometry, f, capacity)
    u.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3)
    u.count = 0
    u.visible = false
    u.frustumCulled = false
    u.name = 'Trail floor ' + id
    u.userData.moving = true
    u.layers.enable(1)
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    // floorVertex fades by the rest origin of the whole instance. Keep a
    // small margin for Float32 placement and distance rounding on the GPU.
    const foliage = f.defines.FOLIAGE
    const end = ferns ? 27.9 : foliage ? 11.92 : 7.8
    batches.set(id, {
      mesh: u,
      reach2: (end + 0.025) ** 2,
      padding: foliage ? 0.1 : 0.001,
      resident: [],
      added: [],
      first: capacity,
      end: 0,
    })
    world.add(u)
  }
  if (ferns)
    for (let l = 0; l < 3; l++)
      register('brake' + l, fernBrake(l), 'fern', ['LOCAL_COLOR', 'FOLIAGE', 'COMPOUND', 'BRAKE'])
  else {
    for (const l of ['leaf', 'drift', 'grass'])
      for (let U = 0; U < 4; U++) {
        const h = ['LOCAL_COLOR']
        if (l === 'grass') {
          h.push('FOLIAGE', 'COMPOUND')
        }
        register(l + U, litter(l, U), 'sward', h)
      }
    for (const l of ['stick0', 'stick1', 'stick2', 'chip0', 'chip1'])
      register(l, env.meshes[l], l.slice(0, -1), ['WOOD'])
    register('quequeste', aroid(false, 0), 'quequeste', ['FOLIAGE', 'LOCAL_COLOR'])
    for (const l of ['fern', 'arum', 'calathea']) register(l, env.meshes[l + '-lo'], l, ['FOLIAGE'])
  }
  const cache = new Map(),
    range = new Sphere(eye, size * radius),
    anchor = new Vector3()
  function generate(i, j) {
    const items = floorCell(env.floorPatches, i, j, ferns)
    const bounds = new Box3()
    for (const item of items) {
      const batch = batches.get(item.id)
      item.batch = batch
      item.seen = -1
      item.bounds = batch.mesh.geometry.boundingBox.clone().applyMatrix4(item.matrix)
      item.bounds.expandByScalar(batch.padding)
      bounds.union(item.bounds).expandByPoint(anchor.setFromMatrixPosition(item.matrix))
    }
    return { i, j, items, bounds }
  }
  // Keep the slot of each surviving plant. Fill gaps with new arrivals
  // or the last surviving item, so a single deletion needn't shift a bed.
  function write(batch, i, item) {
    batch.resident[i] = item
    batch.mesh.setMatrixAt(i, item.matrix)
    batch.mesh.instanceColor.setXYZ(i, ...item.color)
    batch.first = Math.min(batch.first, i)
    batch.end = Math.max(batch.end, i + 1)
  }
  let lastX, lastZ
  let frame = 0
  function update(origin, volume) {
    eye.copy(origin)
    const cx = Math.floor(eye.x / size),
      cz = Math.floor(eye.z / size)
    if (cx !== lastX || cz !== lastZ) {
      lastX = cx
      lastZ = cz
      for (const [key, cell] of cache)
        if (Math.abs(cell.i - cx) > radius || Math.abs(cell.j - cz) > radius) cache.delete(key)
      for (let i = cx - radius; i <= cx + radius; i++)
        for (let j = cz - radius; j <= cz + radius; j++) {
          const key = i + 4096 * j
          if (!cache.has(key)) cache.set(key, generate(i, j))
        }
    }

    // The eye and moving sun share these instance streams. Keep offscreen
    // leaves whose shadows can reach the view, even across a cell boundary.
    frame++
    for (const { bounds, items } of cache.values()) {
      if (!items.length || !range.intersectsBox(bounds) || !volume.intersectsBox(bounds)) continue
      for (const item of items) {
        const batch = item.batch
        if (anchor.setFromMatrixPosition(item.matrix).distanceToSquared(eye) > batch.reach2) continue
        if (!volume.intersectsBox(item.bounds)) continue
        if (item.seen !== frame - 1) batch.added.push(item)
        item.seen = frame
      }
    }
    for (const batch of batches.values()) {
      const { mesh, resident, added } = batch
      for (let i = resident.length - 1; i >= 0; i--) {
        if (resident[i].seen === frame) continue
        if (added.length) write(batch, i, added.pop())
        else {
          const last = resident.pop()
          if (i < resident.length) write(batch, i, last)
        }
      }
      for (const item of added) write(batch, resident.length, item)
      added.length = 0
      mesh.count = resident.length
      mesh.visible = mesh.count > 0
      if (batch.end) {
        changedItems(mesh.instanceMatrix, batch.end, batch.first)
        changedItems(mesh.instanceColor, batch.end, batch.first)
        batch.first = capacity
        batch.end = 0
      }
    }
  }
  return update
}
