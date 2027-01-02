import { standingHeight } from './rock-floor.js'
import { nearby } from './collisions.js'
import { trunkAt } from './trunk-path.js'
import * as T from 'three'
import { land, clamp, smooth } from './coast.js'
import { tide } from './surf.js'

// Trace the shoulder boom through the same obstacle footprints used for walking.
// Retract immediately on contact and damp the return to avoid a hard pop.
export function clearance(start, end, colliders, time, surface = tide, swim = false, player) {
  // Allow the boom to close progressively before crossing a lip on the
  // way down. Otherwise a fall retracts the entire arm in a single frame.
  const falling = player?.airborne && player.vy < 0 && (player.lift > 0.52 || player.vy < -3.35)
  const cushion = falling ? 0.2 + 1.69 * smooth(0.4, 2.7, -player.vy) : 0.2
  let safe = 1
  const count = Math.ceil(start.distanceTo(end) / 0.054)
  const stem = player?.climb?.stem || player?.kickStem
  const bark = stem && {}
  for (let i = 1; i <= count; i++) {
    const t = i / count
    const x = start.x + t * (end.x - start.x),
      y = start.y + t * (end.y - start.y),
      z = start.z + t * (end.z - start.z)
    if (y < land(x, z) + 0.24 || (!swim && y < surface(x, z, time) + 0.24))
      return Math.min(safe, (i - 1) / count)
    if (stem && y <= stem.top && y >= stem.bottom) {
      trunkAt(stem, y, bark)
      if (Math.hypot(x - bark.x, z - bark.z) < bark.r + 0.105) return Math.min(safe, (i - 1) / count)
    }
    for (const o of nearby(colliders, x, z)) {
      if (stem && o.stem === stem) continue
      if (y > o.top + cushion || y + 0.14 < o.bottom) continue
      if (o.shape && (o.cascade || falling || player?.climb || player?.support || player?.departed)) {
        const gap = y - o.shape.height(x, z)
        if (gap < 0.14) return Math.min(safe, (i - 1) / count)
        if (falling) safe = Math.min(safe, t + (1 - t) * smooth(0.14, cushion, gap))
        continue
      }
      const X = x - o.x,
        Z = z - o.z
      const pad = o.kind === 'rock' ? 0.27 : 0.14
      if (Math.max(Math.abs(X), Math.abs(Z)) > Math.max(o.rx, o.rz) + pad) continue
      const c = Math.cos(o.a),
        s = Math.sin(o.a)
      if (((X * c - Z * s) / (o.rx + pad)) ** 2 + ((Z * c + X * s) / (o.rz + pad)) ** 2 < 1)
        return Math.min(safe, (i - 1) / count)
    }
  }
  return safe
}
// Keep the inspector separate from both the Walker and the damped follow rig.
export function freeCamera(camera, third, freeLook = false) {
  const { x, y, z } = camera.position
  const yaw = camera.rotation.y
  const back = third ? 0 : 2.2
  return {
    x: x + back * Math.sin(yaw),
    y: y + back * 0.23,
    z: z + back * Math.cos(yaw),
    yaw,
    pitch: third ? camera.rotation.x : -0.4,
    freeLook,
    paused: !freeLook,
    effort: 0,
    dolly: 0,
    dirty: true,
    move({ forward, side, fast }, lift, dt) {
      if (forward || side || lift || this.dolly) {
        const step = (fast ? 18 : 4) * dt
        const ahead = forward * step + this.dolly
        const horizontal = ahead * Math.cos(this.pitch)
        const c = Math.cos(this.yaw),
          s = Math.sin(this.yaw)
        this.x += side * step * c - horizontal * s
        this.y += ahead * Math.sin(this.pitch) + lift * step
        this.z -= side * step * s + horizontal * c
        this.dolly = 0
        this.dirty = true
      }
      if (!this.dirty) return false
      this.dirty = false
      return true
    },
  }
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
      if (third) desiredReach = clamp(desiredReach * ratio, 0.62, 2.8)
      else desiredLens = clamp(desiredLens / ratio, 0.77, 2.35)
    },
    cut() {
      // Snap the follow height and clearance at the next pose, retaining zoom.
      previous = -1
    },
    reset() {
      lastFrame = previous = -1
      fraction = lens = desiredLens = reachScale = desiredReach = 1
    },
    update(player, time) {
      const { x, y, z, yaw, third } = player
      const eye = player.climb?.eye
      // Look a little farther along the slope. Leave input pitch intact
      // and fade the cue during an orbit or when looking sharply up/down.
      const grade = player.grade || 0
      const facing = Math.max(0, Math.cos(yaw - player.heading))
      const hill = clamp(grade * 0.18, -0.079, 0.079) * smooth(0.06, 0.2, Math.abs(grade))
      const pitch = player.pitch + hill * facing * (1 - smooth(0.5, 1, Math.abs(player.pitch)))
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
        if (eye) {
          camera.position.x += eye.x
          camera.position.z += eye.z
        }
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
      const standing = player.climb
        ? y - 0.22
        : standingHeight(player) +
          (player.eyeOffset || 0) +
          1.44 +
          player.lift -
          0.27 * Math.min(0.56, player.lift) -
          0.045 * player.landing
      const seat = standing * (1 - swim) + (y - 0.095) * swim
      height = restart ? seat : height + (seat - height) * (1 - Math.exp(-14 * dt))
      anchor.set(x, height, z)
      if (eye) {
        anchor.x += eye.x * 0.66
        anchor.z += eye.z * 0.66
      }
      const tilt = clamp(pitch - 0.069, -1.36, 0.52)
      const boom = ((camera.aspect < 1 ? 1.78 : 2.14) - 0.31 * swim) * reachScale
      const side = (0.135 + 0.285 * smooth(0.5, 1.6, camera.aspect)) * Math.min(1, reachScale)
      const reach = boom * Math.cos(tilt)
      const c = Math.cos(yaw),
        s = Math.sin(yaw)
      wanted.set(anchor.x + s * reach + c * side, height - boom * Math.sin(tilt), anchor.z + c * reach - s * side)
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
      const limit = clearance(
        anchor,
        wanted,
        player.colliders,
        time,
        player.surface,
        swim > 0.01,
        player,
      )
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
