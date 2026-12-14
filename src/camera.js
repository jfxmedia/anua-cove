import { nearby } from './collisions.js'
import * as T from 'three'
import { land, clamp, smooth } from './coast.js'
import { tide } from './surf.js'

// Trace the shoulder boom through the same obstacle footprints used for walking.
// Retract immediately on contact and damp the return to avoid a hard pop.
export function clearance(start, end, colliders, time, surface = tide, swim = false) {
  const count = Math.ceil(start.distanceTo(end) / 0.054)
  for (let i = 1; i <= count; i++) {
    const t = i / count
    const x = start.x + t * (end.x - start.x),
      y = start.y + t * (end.y - start.y),
      z = start.z + t * (end.z - start.z)
    if (y < land(x, z) + 0.24 || (!swim && y < surface(x, z, time) + 0.24)) return (i - 1) / count
    for (const o of nearby(colliders, x, z)) {
      if (y > o.top + 0.2) continue
      const X = x - o.x,
        Z = z - o.z
      const pad = o.kind === 'rock' ? 0.27 : 0.14
      if (Math.max(Math.abs(X), Math.abs(Z)) > Math.max(o.rx, o.rz) + pad) continue
      const c = Math.cos(o.a),
        s = Math.sin(o.a)
      if (((X * c - Z * s) / (o.rx + pad)) ** 2 + ((Z * c + X * s) / (o.rz + pad)) ** 2 < 1)
        return (i - 1) / count
    }
  }
  return 1
}
export function followCamera(camera, u) {
  const anchor = new T.Vector3(),
    wanted = new T.Vector3()
  let fraction = 1,
    previous = -1,
    height = 0,
    lastFrame = -1,
    lens = 1,
    desiredLens = 1,
    reachScale = 1,
    desiredReach = 1
  function ease(current, target, alpha) {
    const next = current + (target - current) * alpha
    return Math.abs(next - target) < 0.0001 ? target : next
  }
  return {
    // Positive steps pull back. Keep independent settings so a switch
    // doesn't move the eye or change the other camera's framing.
    zoom(steps, third) {
      const ratio = Math.exp(steps * 0.14)
      if (third) desiredReach = clamp(desiredReach * ratio, 0.46, 1.85)
      else desiredLens = clamp(desiredLens / ratio, 0.77, 2.35)
    },
    reset() {
      lastFrame = previous = -1
      fraction = lens = desiredLens = reachScale = desiredReach = 1
    },
    update(player, time) {
      const { x, y, z, yaw, pitch, third } = player
      const delta = time - lastFrame
      const alpha = lastFrame < 0 || delta < 0 ? 1 : 1 - Math.exp(-16 * delta)
      lastFrame = time
      lens = ease(lens, desiredLens, alpha)
      reachScale = ease(reachScale, desiredReach, alpha)
      const magnification = third ? 1 : lens
      if (camera.zoom !== magnification) {
        camera.zoom = magnification
        camera.updateProjectionMatrix()
      }
      if (!third) {
        camera.position.set(x, y, z)
        camera.rotation.set(pitch, yaw, 0, 'YXZ')
        previous = -1
        u.focus.value.w = 0
        return false
      }
      const dt = time - previous,
        restart = previous < 0 || dt < 0 || dt > 0.5
      previous = time
      // Smooth out individual heel strikes without delaying orbit input.
      const swim = player.swimBlend
      const standing = land(x, z) + 1.44 + 0.73 * player.lift - 0.045 * player.landing
      const seat = standing * (1 - swim) + (y - 0.095) * swim
      height = restart ? seat : height + (seat - height) * (1 - Math.exp(-14 * dt))
      anchor.set(x, height, z)
      const tilt = clamp(pitch - 0.069, -1.36, 0.52)
      const boom = ((camera.aspect < 1 ? 2.84 : 3.34) - 0.64 * swim) * reachScale
      const side = 0.57 * smooth(0.3, 1.6, camera.aspect) * Math.min(1, reachScale)
      const reach = boom * Math.cos(tilt)
      const c = Math.cos(yaw),
        s = Math.sin(yaw)
      wanted.set(x + s * reach + c * side, height - boom * Math.sin(tilt), z + c * reach - s * side)
      if (swim > 0.01) {
        const depth = player.waterY - y
        const dive = smooth(-0.03, 0.57, depth)
        const sea = player.surface(wanted.x, wanted.z, time)
        const high = Math.max(wanted.y, sea + 0.37)
        const low = clamp(
          wanted.y,
          Math.max(land(wanted.x, wanted.z) + 0.34, height - 0.72),
          Math.min(height + 0.52, sea - 0.19),
        )
        wanted.y += (high + (low - high) * dive - wanted.y) * swim
      }
      const limit = clearance(anchor, wanted, player.colliders, time, player.surface, swim > 0.01)
      fraction = restart
        ? limit
        : Math.min(limit, fraction + (limit - fraction) * (1 - Math.exp(-5.8 * dt)))
      const distance = fraction * boom
      const crowded = 1 - smooth(0.52, 1.82, distance)
      camera.position.lerpVectors(anchor, wanted, fraction)
      camera.position.y += 0.16 * crowded
      camera.rotation.set(tilt + crowded * (pitch - tilt), yaw, 0, 'YXZ')
      u.focus.value.set(x, height - 0.29, z, 1)
      return distance > 0.68
    },
  }
}
