import * as T from 'three'
import { land, clamp } from './coast.js'
import { baseLip, patchLimit, particlesPerPatch, patchRate, patchStride } from '../gpu/breaker-kernel.js'

// The upper layer of a falling lip starts as a connected 16 x 4 skin.
// Let it fade to individual drops as the two layers spread apart.
const triangles = []
for (let j = 0; j < patchLimit; j++) {
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 15; col++) {
      const i = j * particlesPerPatch + row * 16 + col
      triangles.push(i, i + 16, i + 1, i + 1, i + 16, i + 17)
    }
  }
}
const perPatch = triangles.length / patchLimit
const capacity = patchLimit * particlesPerPatch
const attribute = (n) => new T.BufferAttribute(new Float32Array(capacity * n), n)

export function breakerPatches(renderer, scene, swash, lipMaterial, dropMaterial) {
  const xyz = attribute(3),
    film = attribute(3),
    flight = attribute(4),
    radius = attribute(1)
  const sheet = new T.Mesh(new T.BufferGeometry(), lipMaterial)
  sheet.geometry.setAttribute('position', xyz)
  sheet.geometry.setAttribute('film', film)
  sheet.geometry.setIndex(triangles)
  sheet.renderOrder = 1
  const drops = new T.Points(new T.BufferGeometry(), dropMaterial)
  drops.geometry.setAttribute('position', xyz)
  drops.geometry.setAttribute('flight', flight)
  drops.geometry.setAttribute('radius', radius)
  drops.renderOrder = 2
  sheet.frustumCulled = drops.frustumCulled = false
  sheet.visible = drops.visible = false
  scene.add(sheet, drops)
  const kernel = renderer.breakers([xyz, film, flight, radius])
  const slots = new Array(patchLimit).fill(null)
  const data = new Float32Array(patchLimit * patchStride)
  const bounds = new T.Sphere(new T.Vector3(), 0.52)
  let time = -Infinity,
    last = -Infinity,
    count = 0,
    previousMask = 0

  function reset() {
    slots.fill(null)
    sheet.visible = drops.visible = false
    count = previousMask = 0
    time = last = -Infinity
  }
  function begin(t, player) {
    if (t < time) reset()
    time = t
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i]
      if (s && (t - s.t >= 0.26 * s.scale || (s.x - player.x) ** 2 + (s.z - player.z) ** 2 > 49))
        slots[i] = null
    }
  }
  function release(x, z, height, nx, nz, fold, crest) {
    if (height < 0.034) return false
    const i = slots.indexOf(null)
    if (i < 0) return false
    const scale = Math.sqrt(Math.max(1, height / baseLip))
    for (const s of slots) {
      if (!s) continue
      const run = (time - s.t) * s.carry
      const spacing = 0.245 * (s.scale + scale) * 0.5
      if ((x - s.x - s.nx * run) ** 2 + (z - s.z - s.nz * run) ** 2 < spacing ** 2) return false
    }
    const length = Math.hypot(nx, nz)
    const y = swash.level(x, z, time)
    const rock = swash.rocks.at(x, z)
    if (length < 0.1 || y - land(x, z) < 0.025 || (rock && rock[0] < y && rock[1] > y - 0.025))
      return false
    const carry = 0.61 * Math.sqrt(19.62 * height)
    // On a steep face the toe can lie well below the overturning sheet.
    // Peel off the falling water before the advancing front engulfs it.
    const lift = clamp((crest ?? y) - y - 0.15 * height, 0, Math.max(0, height - baseLip))
    slots[i] = { x, y: y + lift, z, t: time, height, nx: nx / length, nz: nz / length, fold, carry, scale }
    return true
  }

  function draw(view) {
    let mask = 0
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i]
      if (!s) continue
      bounds.center.set(s.x, s.y, s.z)
      bounds.radius = 0.52 * s.scale * s.scale
      if (!view || view.intersectsSphere(bounds)) mask |= 1 << i
    }
    if (time === last && mask === previousMask) return
    last = time
    previousMask = mask
    count = 0
    for (let i = 0; i < slots.length; i++) {
      if (!(mask & (1 << i))) continue
      const s = slots[i]
      const { x, y, z, nx, nz, carry } = s
      const tick = Math.fround((time - s.t) * patchRate)
      const u = x + (nx * carry * tick) / patchRate
      const v = z + (nz * carry * tick) / patchRate
      // Follow the actual face as it moves under the airborne sheet.
      const level = swash.level(u, v, time)
      const depth = level - land(u, v)
      const rock = swash.rocks.at(u, v)
      if (depth <= 0.003 || (rock && rock[0] < level && rock[1] >= level)) {
        slots[i] = null
        continue
      }
      const slope = (dx, dz) =>
        clamp(
          (swash.level(u + dx * 0.06, v + dz * 0.06, time) -
            swash.level(u - dx * 0.06, v - dz * 0.06, time)) /
            0.12,
          -0.65,
          0.65,
        )
      data.set(
        [
          x,
          y,
          z,
          s.height,
          nx,
          nz,
          s.fold,
          Math.abs(Math.round(x * 1471 + z * 3011)) % 65536,
          i,
          s.tick ?? -1,
          tick,
          carry,
          level,
          slope(nx, nz),
          slope(-nz, nx),
          depth,
        ],
        count * patchStride,
      )
      s.tick = Math.floor(tick)
      count++
    }
    sheet.visible = drops.visible = count > 0
    if (!count) return
    sheet.geometry.setDrawRange(0, count * perPatch)
    drops.geometry.setDrawRange(0, count * particlesPerPatch)
    kernel.update(data, count)
  }
  return {
    begin,
    release,
    draw,
    reset,
    dispose: kernel.dispose,
    get count() {
      return count
    },
  }
}
