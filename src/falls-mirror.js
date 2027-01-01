import { flowFraction } from './rain-cycle.js'
import { Vector3, Quaternion } from 'three'
import { falls, creekAt } from './jungle-creek.js'
import { land } from './coast.js'
import { nearby } from './collisions.js'
import { mirrorHeight } from './reflection.js'

const mid = falls.y + falls.drop / 2
const upper = (h) => h > mid
const interval = 0.12

// Score visible resting water, not the observer's feet or a moving wave.
// The same two polarizations used by the surface, for a flat interface.
function weight(c) {
  const n = 1.333,
    t = Math.sqrt(1 - (1 - c * c) / (n * n))
  return 0.5 * (((c - n * t) / (c + n * t)) ** 2 + ((n * c - t) / (n * c + t)) ** 2)
}

// Walk only as far as the creek. Reuse the existing surveyed sight ceiling
// strictly ABOVE both the terrain/rocks and the highest possible local water.
// Near a hit, use the real bank and stone surface even without that index.
function visibleLevel(eye, dir, obstacles, clear) {
  if (dir.y >= -0.005) return null
  for (let t = 0.04; t < 28; t += 0.18 + 0.032 * t) {
    const x = eye.x + t * dir.x,
      z = eye.z + t * dir.z,
      y = eye.y + t * dir.y
    if (x < 2 || x > 22 || z < 17.5 || z > 30) return null
    const top = x < falls.x ? falls.y : falls.y + falls.drop + 0.1
    if (y > top && clear?.(x, y, z)) continue
    let ground = land(x, z)
    for (const rock of nearby(obstacles, x, z)) {
      if (rock.shape && rock.top > y - 0.03) ground = Math.max(ground, rock.shape.height(x, z))
    }
    if (y > ground && y > top) continue
    const site = creekAt(x, z)
    if (!site || site.bank >= 0 || site.depth <= 0.012) {
      if (y <= ground) return null
      continue
    }
    if (y > Math.max(site.level, ground)) continue
    if (site.level <= ground + 0.012) return null
    // Recheck the actual intersection: a march sample can stride right
    // across the brink, or across a thin edge of a rock.
    const hit = (site.level - eye.y) / dir.y
    if (hit <= 0) return null
    const px = eye.x + hit * dir.x,
      pz = eye.z + hit * dir.z,
      at = creekAt(px, pz)
    if (
      !at ||
      at.bank >= 0 ||
      at.depth <= 0.01 ||
      upper(at.level) !== upper(site.level) ||
      at.level <= land(px, pz) + 0.01
    )
      return null
    for (const o of nearby(obstacles, px, pz)) {
      if (o.shape && o.top > at.level - 0.01 && o.shape.height(px, pz) >= at.level - 0.01) return null
    }
    return at.level
  }
  return null
}

export function fallsMirror(obstacles, clear) {
  const dir = new Vector3(),
    lastEye = new Vector3(),
    orientation = new Quaternion()
  let next = -Infinity,
    last = -Infinity,
    zoom,
    aspect,
    low,
    high,
    loWeight,
    hiWeight
  let pending,
    ready,
    phase = 'idle',
    rendered
  function probe(camera) {
    low = high = loWeight = hiWeight = 0
    for (let j = 0; j < 5; j++)
      for (let i = 0; i < 5; i++) {
        dir
          .set((i + 0.5) * 0.4 - 1, (j + 0.5) * 0.4 - 1, 0.5)
          .unproject(camera)
          .sub(camera.position)
          .normalize()
        const h = visibleLevel(camera.position, dir, obstacles, clear)
        if (h === null) continue
        if (upper(h)) {
          high++
          hiWeight += weight(-dir.y)
        } else {
          low++
          loWeight += weight(-dir.y)
        }
      }
    lastEye.copy(camera.position)
    orientation.copy(camera.quaternion)
    zoom = camera.zoom
    aspect = camera.aspect
  }
  function choose(base, held) {
    const up = upper(base),
      count = up ? low : high
    const a = up ? loWeight : hiWeight,
      b = up ? hiWeight : loWeight
    // Require both area and reflected energy. Ambiguous mixtures stay
    // local; retaining a chosen alternate needs less evidence than entry.
    if (
      count >= (held ? 2 : 5) &&
      count >= (held ? 0.55 : 0.65) * (low + high) &&
      a >= (held ? 3 : 6) * b
    )
      return up ? falls.y : falls.y + falls.drop
    if (!up && low >= 3 && Math.abs(base - falls.y) <= 0.22) return falls.y
    return base
  }
  return {
    height: 0,
    alpha: 1,
    force: false,
    reset() {
      next = last = -Infinity
      pending = rendered = undefined
      phase = 'idle'
      this.alpha = 1
      this.force = false
    },
    // Call only after the target is written. A late visibility answer or
    // skipped render must never fade an old texture into a new level.
    drawn() {
      rendered = this.height
      this.force = false
      if (phase === 'waiting') phase = 'in'
    },
    update(camera, observer, time, enabled = true) {
      const eye = camera.position
      const look = observer.x > 20 && observer.x < 252 && observer.z > 19 && observer.z < 63
        ? camera.getWorldDirection(dir) : null
      const base = mirrorHeight(observer.x, observer.z, look, observer.x > 17.1 && observer.z > 19 ? flowFraction(time) : 1)
      if (!enabled || eye.z < 18 || eye.z > 28 || eye.x < 6 || eye.x > 20 || eye.y <= falls.y) {
        const leaving = last !== -Infinity
        if (leaving) this.reset()
        this.force = leaving && enabled
        this.height = base
        return this
      }
      if (time < last || time - last > 0.5) this.reset()
      const first = last === -Infinity
      const dt = first ? 0 : Math.min(time - last, 0.05)
      last = time
      if (time >= next) {
        if (
          first ||
          lastEye.distanceToSquared(eye) > 0.025 ** 2 ||
          zoom !== camera.zoom ||
          aspect !== camera.aspect ||
          1 - Math.abs(orientation.dot(camera.quaternion)) > 0.000025
        )
          probe(camera)
        next = time + interval
      }
      const target = choose(base, !first && upper(base) !== upper(this.height))
      if (first) {
        this.height = target
        this.force = true
        return this
      }
      if (pending !== upper(target)) {
        pending = upper(target)
        ready = time + interval
      }
      if (phase === 'out') {
        this.alpha = Math.max(0, this.alpha - dt / interval)
        if (this.alpha < 1e-7) {
          this.alpha = 0
          this.height = target
          phase = 'waiting'
        }
      } else if (phase === 'in') {
        this.alpha = Math.min(1, this.alpha + dt / interval)
        if (this.alpha === 1) phase = 'idle'
      } else if (phase === 'idle') {
        if (upper(target) !== upper(this.height)) {
          if (time >= ready) phase = 'out'
        } else {
          this.height += Math.max(-0.42 * dt, Math.min(0.42 * dt, target - this.height))
        }
      }
      this.force =
        phase === 'waiting' || rendered === undefined || upper(rendered) !== upper(this.height)
      return this
    },
  }
}
