import * as T from 'three'
import { land, clamp, smooth } from './coast.js'
import {
  historySlots,
  portablePatchLimit,
  verticesPerPatch,
  patchRate,
  patchStride,
  trianglesPerPatch,
} from '../gpu/breaker-kernel.js'

const perPatch = 3 * trianglesPerPatch

export function breakerPatches(renderer, scene, swash, material) {
  const { maxBreakers } = renderer.capabilities
  let patchLimit = maxBreakers
  const capacity = maxBreakers * verticesPerPatch
  const attribute = () => new T.BufferAttribute(new Float32Array(capacity * 3), 3)
  const xyz = attribute(),
    film = attribute()
  const sheet = new T.Mesh(new T.BufferGeometry(), material)
  sheet.geometry.setAttribute('position', xyz)
  sheet.geometry.setAttribute('film', film)
  sheet.geometry.setIndex(new T.BufferAttribute(new Uint32Array(maxBreakers * perPatch), 1))
  sheet.renderOrder = 1
  sheet.frustumCulled = false
  sheet.visible = false
  scene.add(sheet)
  const kernel = renderer.breakers([xyz, film], sheet.geometry.index)
  const slots = new Array(historySlots).fill(null)
  const pools = [swash.pool, swash.spring].filter(Boolean)
  const data = new Float32Array(maxBreakers * patchStride)
  const bounds = new T.Sphere()
  let eye,
    time = -Infinity,
    last = -Infinity,
    count = 0,
    previousMask = 0

  function reset() {
    slots.fill(null)
    sheet.visible = false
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
    const { incoming, returning, power, wall, up = 0 } = hit
    if (wall || !(incoming > 0 && returning > 0 && power >= 0.18)) return false
    return launch(hit, time, Math.min(1.42, Math.sqrt(2 * incoming * returning) + 0.9 * up))
  }
  function launch(hit, t, speed) {
    const { x, z, incoming, returning, up = 0, drift = 0, along = 0, roll = 0 } = hit
    // Crossing events can also come from the shared surf atlas. Keep
    // triangular collision sheets out of both fixed and moving beaches.
    if (swash.local(x, z)?.roller) return false
    if ((x - eye.x) ** 2 + (z - eye.z) ** 2 > 25) return false
    // Both sheets must close on the moving seam. The measured rise can
    // reinforce a collision, but cannot lift a lone advancing crest.
    if (drift >= incoming || drift <= -returning) return false
    // Ignore less than 5 mm of head.
    if (speed < Math.sqrt(19.62 * 0.005)) return false
    const y = swash.level(x, z, time)
    const depth = y - land(x, z)
    // Fix the pitch at birth, so a changing depth cannot remap the APIC
    // affine velocities. Resolve thin sheets down to 20 mm. Keep 40 mm
    // in deep water and widen for a tall jet or a fast incoming bank.
    const scale = clamp(
      Math.max(
        Math.sqrt(clamp(depth / 0.12)),
        speed / Math.sqrt(19.62 * 0.072),
        (incoming - drift) / 1.8,
        (returning + drift) / 1.8,
      ),
      0.5,
      1.2,
    )
    const i = slots.indexOf(null)
    if (i < 0) return false
    let spills = 0
    for (const s of slots) {
      if (!s) continue
      if (s.returning <= 0) spills++
      if (returning <= 0 && spills >= 4) return false
      const age = t - s.t
      const spacing = 0.09 * (s.scale + scale)
      if ((x - s.x - s.vx * age) ** 2 + (z - s.z - s.vz * age) ** 2 < spacing ** 2) return false
    }
    const length = Math.hypot(hit.nx, hit.nz)
    const rock = swash.rocks.at(x, z)
    if (length < 0.1 || depth < 0.009 || (rock && rock[0] < y && rock[1] > y - 0.025))
      return false
    const nx = hit.nx / length,
      nz = hit.nz / length
    // Snapshot the solved contact. Its source can reuse the event object.
    slots[i] = {
      x, y, z, nx, nz, t,
      speed, scale, incoming, returning, up, drift, along, roll,
      vx: nx * drift - nz * along,
      vz: nz * drift + nx * along,
    }
    return true
  }

  function draw(view, camera, pixels) {
    // Opposing strikes arrive first. Use remaining space for up to four
    // travelling spills. Consume the solved time once, even after culling.
    if (time > last) {
      const since = Math.max(last, time - 0.125)
      for (const pool of pools) {
        const front = pool.churn
        if (!front?.layer || front.layer.t <= since) continue
        for (const { t, spill } of front.layers) {
          if (t > since && t <= time && spill.power) launch(spill, t, spill.drive)
        }
      }
    }
    let mask = 0
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i]
      if (!s) continue
      const age = time - s.t
      bounds.center.set(s.x + age * s.vx, s.y, s.z + age * s.vz)
      bounds.radius = 0.52 * s.scale * Math.max(1, s.scale)
      if (view && !view.intersectsSphere(bounds)) continue
      // A stable per-impact sample thins sheets whose columns would blend together.
      if (camera) {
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
      const { x, z, nx, nz } = s
      const tick = Math.fround((time - s.t) * patchRate)
      const u = x + (s.vx * tick) / patchRate
      const v = z + (s.vz * tick) / patchRate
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
          x, z, s.scale, s.speed,
          nx, nz, s.roll, Math.abs(Math.round(x * 1471 + z * 3011)) % 65536,
          i, s.tick ?? -1, tick, s.drift,
          level, slope(nx, nz), slope(-nz, nx), depth,
          s.incoming, s.returning, s.along, s.up,
        ],
        count * patchStride,
      )
      s.tick = Math.floor(tick)
      count++
    }
    sheet.visible = count > 0
    if (!count) return
    sheet.geometry.setDrawRange(0, count * perPatch)
    kernel.update(data, count)
  }
  return {
    sheet,
    begin,
    collide,
    draw,
    reset,
    dispose: kernel.dispose,
    // Keep the time and all histories across automatic quality changes.
    // A paused view can still need a new dispatch for the same mask.
    setFullDetail(full) {
      const limit = full ? maxBreakers : Math.min(portablePatchLimit, maxBreakers)
      if (patchLimit !== limit) previousMask = -1
      patchLimit = limit
      return limit
    },
    get count() {
      return count
    },
  }
}
