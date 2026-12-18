import * as T from 'three'
import { smooth } from './coast.js'
import { changedItems } from './dynamic-attributes.js'

// A batch is the skin pushed out in ONE 30 Hz pressure solve. Neighbours
// can share a film across cell boundaries, never across different impacts.
// Only the thin surface layer is tracked here. The depth solver still owns
// the entire water column and its momentum, including the jump at contact.
const gravity = 9.81
const batches = 10
const particles = 512
const capacity = particles * batches
const { min, max, sqrt } = Math

class Skin {
  constructor() {
    this.t = -Infinity
    this.xyz = new Float32Array(3 * particles)
    this.velocity = new Float32Array(3 * particles)
    this.air = new Float32Array(particles)
    this.faces = new Uint16Array(6 * particles)
    this.count = this.end = 0
  }
  join(a, b, c, d) {
    const f = this.faces
    f[this.end++] = a
    f[this.end++] = c
    f[this.end++] = b
    f[this.end++] = b
    f[this.end++] = c
    f[this.end++] = d
  }
}

class BreakingFront {
  constructor(pool) {
    this.pool = pool
    this.cells = new Int16Array(pool.model.n)
    this.layers = Array.from({ length: batches }, () => new Skin())
    this.reset()
  }
  reset() {
    for (const layer of this.layers) layer.t = -Infinity
    this.next = 0
    this.layer = null
  }
  launch(i, nx, nz, jump, incoming, ahead, speed, side, strength) {
    const { time, dx, w, bounds, model } = this.pool
    // Available head from the falling face and kinetic energy lost when
    // two currents mix. Uniform translation or old foam supplies neither.
    const opposition = incoming * max(0, -ahead)
    const drive = min(1.42, sqrt(2 * (gravity * jump + opposition)))
    if (strength < 0.055 || drive < 0.51) return
    if (time !== this.layer?.t) {
      this.cells.fill(-1)
      const layer = (this.layer = this.layers[this.next])
      this.next = (this.next + 1) % batches
      layer.t = time
      layer.end = layer.count = 0
    }
    const layer = this.layer
    if (layer.count === particles) return
    const j = layer.count
    const { xyz, velocity, air } = layer
    const x = bounds.left + ((i % w) + 0.5) * dx
    const z = bounds.south + (Math.floor(i / w) + 0.5) * dx
    const level = model.bed[i] + model.depth[i]
    const fill = smooth(0.055, 0.32, strength)
    // Partition the available energy among unresolved eddies. Perturb
    // velocity only at launch, with a repeatable seed per solved cell.
    // The upper flow rides over the slow foot of the wave.
    let seed = Math.imul(i + 1, 2654435761) ^ Math.imul(Math.round(time * 30), 2246822519)
    for (let k = 0; k < 4; k++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const a = (k & 1 ? 1 : -1) * 0.25
      const b = (k & 2 ? 1 : -1) * 0.25
      const slope = a * nx + b * nz
      const along = ((seed & 255) / 255 - 0.5) * 0.48
      const across = (((seed >>> 8) & 255) / 255 - 0.5) * 0.48
      const up =
        drive * sqrt(1 - along * along - across * across) * (0.64 + (0.36 * (seed >>> 16)) / 65535)
      const carry = speed + drive * along - slope * (incoming - ahead)
      const lateral = side + drive * across
      const at = 3 * (j + k)
      xyz[at] = x + dx * a
      xyz[at + 1] = level - 0.5 * slope * jump
      xyz[at + 2] = z + dx * b
      velocity[at] = nx * carry - nz * lateral
      velocity[at + 1] = up
      velocity[at + 2] = nz * carry + nx * lateral
      air[j + k] = fill
    }
    // Row-major solver order. Join only particles with a continuous
    // supply under them. Never span a dry patch, rock or quiet interval.
    const l = this.cells[i - 1],
      s = this.cells[i - w],
      d = this.cells[i - w - 1]
    layer.join(j, j + 1, j + 2, j + 3)
    if (l >= 0) layer.join(l + 1, j, l + 3, j + 2)
    if (s >= 0) layer.join(s + 2, s + 3, j, j + 1)
    if (l >= 0 && s >= 0 && d >= 0) layer.join(d + 3, s + 2, l + 1, j)
    this.cells[i] = j
    layer.count += 4
  }
}

function distance2(p, a, b) {
  return (p[a] - p[b]) ** 2 + (p[a + 1] - p[b + 1]) ** 2 + (p[a + 2] - p[b + 2]) ** 2
}

export function breakingFront(scene, shore, material) {
  const sources = [shore.sand, shore.roaming]
    .filter((pool) => pool?.roller)
    .map((pool) => (pool.roller.front = new BreakingFront(pool)))
  const geometry = new T.BufferGeometry()
  const attribute = () =>
    new T.BufferAttribute(new Float32Array(3 * capacity), 3).setUsage(T.DynamicDrawUsage)
  const pos = attribute(),
    film = attribute()
  const index = new T.BufferAttribute(new Uint16Array(6 * capacity), 1).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('position', pos)
  geometry.setAttribute('film', film)
  geometry.setIndex(index)
  const mesh = new T.Mesh(geometry, material)
  mesh.frustumCulled = mesh.visible = false
  mesh.renderOrder = 1
  scene.add(mesh)
  const linked = new Uint8Array(particles)
  const light = new Float32Array(particles)
  const area = new Float32Array(particles)
  const sun = material.uniforms?.sun?.value ?? { x: 0, y: 1, z: 0 }
  function step(t, eye, emit) {
    let count = 0,
      end = 0
    for (const { pool, layers } of sources) {
      const { dx, solid, waterline, model } = pool
      const strain2 = (1.04 * dx) ** 2
      for (const layer of layers) {
        const age = t - layer.t
        if (age <= 0 || age >= batches / 30 || !layer.end || count + layer.count > capacity) continue
        const { xyz, velocity, air, faces } = layer
        linked.fill(0, 0, layer.count)
        light.fill(0, 0, layer.count)
        area.fill(0, 0, layer.count)
        for (let j = 0; j < layer.count; j++) {
          if (!air[j]) continue
          const k = j * 3
          const x = xyz[k] + velocity[k] * age
          const y = xyz[k + 1] + age * (velocity[k + 1] - 0.5 * gravity * age)
          const z = xyz[k + 2] + velocity[k + 2] * age
          const i = pool.index(x, z)
          const r2 = (x - eye.x) ** 2 + (z - eye.z) ** 2
          if (i < 0 || solid[i] || model.depth[i] < 0.004 || r2 > 49) {
            air[j] = 0
            continue
          }
          const gap = y - pool.sample(waterline, x, z)
          if (gap <= 0) {
            air[j] = 0
            continue
          }
          pos.setXYZ(count + j, x, y, z)
          const alpha = air[j] * smooth(0, 0.018, gap) * (1 - smooth(25, 49, r2))
          film.setXYZ(count + j, smooth(0, 0.052, gap), alpha, 0)
        }
        // A broken bond cannot rejoin as the particles fall. Retire
        // triangles in place, then pass free beads to the normal spray
        // collision path with their exact instantaneous velocities.
        let keep = 0
        for (let k = 0; k < layer.end; k += 3) {
          const a = faces[k],
            b = faces[k + 1],
            c = faces[k + 2]
          if (!air[a] || !air[b] || !air[c]) continue
          const u = 3 * (count + a),
            v = 3 * (count + b),
            w = 3 * (count + c)
          if (
            distance2(pos.array, u, v) > strain2 ||
            distance2(pos.array, u, w) > strain2 ||
            distance2(pos.array, v, w) > strain2
          )
            continue
          faces[keep++] = a
          faces[keep++] = b
          faces[keep++] = c
          // Share incident light by triangle area. A single overturned
          // face should not put a hard triangular shadow across the foam.
          const p = pos.array
          const ax = p[v] - p[u],
            ay = p[v + 1] - p[u + 1],
            az = p[v + 2] - p[u + 2]
          const bx = p[w] - p[u],
            by = p[w + 1] - p[u + 1],
            bz = p[w + 2] - p[u + 2]
          const nx = ay * bz - az * by,
            ny = az * bx - ax * bz,
            nz = ax * by - ay * bx
          const size = sqrt(nx * nx + ny * ny + nz * nz)
          const facing = nx * (eye.x - p[u]) + ny * (eye.y - p[u + 1]) + nz * (eye.z - p[u + 2])
          const direct = max(0, (facing < 0 ? -1 : 1) * (nx * sun.x + ny * sun.y + nz * sun.z))
          light[a] += direct
          light[b] += direct
          light[c] += direct
          area[a] += size
          area[b] += size
          area[c] += size
          linked[a]++
          linked[b]++
          linked[c]++
          index.array[end++] = count + a
          index.array[end++] = count + b
          index.array[end++] = count + c
        }
        layer.end = keep
        for (let j = 0; j < layer.count; j++) {
          if (!air[j]) continue
          if (linked[j]) {
            // Taper the exposed fringe as it loses its neighbours.
            const at = count + j
            film.setY(at, film.getY(at) * smooth(0, 4, linked[j]))
            film.setZ(at, 12 + light[j] / max(1e-10, area[j]))
            continue
          }
          const k = 3 * j
          if (air[j] > 0.45 && film.getX(count + j) > 0.32) {
            emit({
              x: pos.getX(count + j),
              y: pos.getY(count + j),
              z: pos.getZ(count + j),
              t,
              vx: velocity[k],
              vy: velocity[k + 1] - gravity * age,
              vz: velocity[k + 2],
              r: 0.002 + air[j] * 0.0026,
              natural: true,
            })
          }
          air[j] = 0
        }
        count += layer.count
      }
    }
    mesh.visible = end > 0
    geometry.setDrawRange(0, end)
    if (!end) return
    changedItems(pos, count)
    changedItems(film, count)
    index.needsUpdate = true
  }
  function reset() {
    for (const front of sources) front.reset()
    mesh.visible = false
  }
  return { step, reset }
}
