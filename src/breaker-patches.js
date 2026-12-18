import * as T from 'three'
import { land, clamp, smooth } from './coast.js'
import {
  baseLip,
  historySlots,
  patchLimit,
  particlesPerPatch,
  patchRate,
  patchStride,
  trianglesPerPatch,
} from '../gpu/breaker-kernel.js'

const perPatch = 3 * trianglesPerPatch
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
  // The same compute pass that moves the particles rebuilds the attached
  // skin and the rim wrapping down onto the second layer.
  sheet.geometry.setIndex(new T.BufferAttribute(new Uint32Array(patchLimit * perPatch), 1))
  sheet.renderOrder = 1
  const drops = new T.Points(new T.BufferGeometry(), dropMaterial)
  drops.geometry.setAttribute('position', xyz)
  drops.geometry.setAttribute('flight', flight)
  drops.geometry.setAttribute('radius', radius)
  drops.renderOrder = 2
  sheet.frustumCulled = drops.frustumCulled = false
  sheet.visible = drops.visible = false
  scene.add(sheet, drops)
  const kernel = renderer.breakers([xyz, film, flight, radius], sheet.geometry.index)
  const slots = new Array(historySlots).fill(null)
  const data = new Float32Array(patchLimit * patchStride)
  const bounds = new T.Sphere(new T.Vector3(), 0.52)
  let eye,
    time = -Infinity,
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
    eye = player
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i]
      if (s && (t - s.t >= 0.26 * s.scale || (s.x - player.x) ** 2 + (s.z - player.z) ** 2 > 49))
        slots[i] = null
    }
  }
  function collide(hit) {
    const { x, z, y, nx, nz, incoming: a, returning: b, power, wall, up = 0, drift = 0 } = hit
    if (wall || !(a > 0 && b > 0) || power < 0.18 || (x - eye.x) ** 2 + (z - eye.z) ** 2 > 25)
      return false
    // Feed the resolved meeting straight to the pressure solve, even when
    // neither sheet has developed a detached, falling lip. The local rise
    // and the normal velocities bound the head available to the jet.
    const speed = Math.min(1.42, Math.sqrt(2 * a * b) + 0.9 * up)
    const height = (speed * speed) / 19.62
    if (height < 0.005) return false
    return release(x, z, height, nx, nz, power, y, drift, hit)
  }
  function release(x, z, height, nx, nz, fold, tipY, carry, contact) {
    if (!contact && height < 0.028) return false
    const i = slots.indexOf(null)
    if (i < 0) return false
    const scale = Math.sqrt(Math.max(1, height / baseLip))
    for (const s of slots) {
      if (!s) continue
      const run = (time - s.t) * s.carry
      const spacing = (contact ? 0.18 : 0.245) * (s.scale + scale) * 0.5
      if ((x - s.x - s.nx * run) ** 2 + (z - s.z - s.nz * run) ** 2 < spacing ** 2) return false
    }
    const length = Math.hypot(nx, nz)
    const y = swash.level(x, z, time)
    const rock = swash.rocks.at(x, z)
    if (
      length < 0.1 ||
      y - land(x, z) < (contact ? 0.009 : 0.025) ||
      (rock && rock[0] < y && rock[1] > y - 0.025)
    )
      return false
    const lift = clamp(tipY - y, 0, 1.5 * height)
    slots[i] = {
      x,
      y: y + lift,
      z,
      t: time,
      height,
      nx: nx / length,
      nz: nz / length,
      fold,
      carry,
      scale,
      contact,
    }
    return true
  }

  function draw(view, camera, pixels) {
    let mask = 0
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i]
      if (!s) continue
      bounds.center.set(s.x, s.y, s.z)
      bounds.radius = 0.52 * s.scale * s.scale
      if (view && !view.intersectsSphere(bounds)) continue
      // Each group has a fixed 128 lanes. Thin the groups when their
      // sixteen columns of bubbles would blend together on screen.
      // A stable per-impact sample keeps the selection fixed across ticks.
      if (s.contact && camera) {
        const width =
          (0.11 * s.scale * pixels * camera.projectionMatrix.elements[5]) /
          Math.max(0.1, camera.position.distanceTo(bounds.center))
        const sample = Math.abs((s.x * 19.37 + s.z * 3.17 + s.t * 13.7) % 1)
        if (sample >= smooth(6, 22, width)) continue
      }
      mask |= 1 << i
    }
    if (time === last && mask === previousMask) return
    last = time
    previousMask = mask
    count = 0
    for (let i = 0; i < slots.length; i++) {
      if (count === patchLimit) break
      if (!(mask & (1 << i))) continue
      const s = slots[i]
      const { x, y, z, nx, nz, carry, contact } = s
      const tick = Math.fround((time - s.t) * patchRate)
      const along = contact?.along ?? 0
      const u = x + ((nx * carry - nz * along) * tick) / patchRate
      const v = z + ((nz * carry + nx * along) * tick) / patchRate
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
          contact ? (contact.roll ?? 0) : s.fold,
          Math.abs(Math.round(x * 1471 + z * 3011)) % 65536,
          i,
          s.tick ?? -1,
          tick,
          carry,
          level,
          slope(nx, nz),
          slope(-nz, nx),
          depth,
          contact?.incoming ?? 0,
          contact?.returning ?? 0,
          along,
          contact?.up ?? 0,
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
    collide,
    release,
    draw,
    reset,
    dispose: kernel.dispose,
    get count() {
      return count
    },
  }
}
