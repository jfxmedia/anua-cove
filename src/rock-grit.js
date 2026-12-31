import * as T from 'three'
import { changedItems } from './dynamic-attributes.js'
import { locate } from './climb-route.js'
import { land, smooth } from './coast.js'

// A pair of identical targets is a locked hold. The final stance can be
// a single key. Ignore the approach, arm swings and intermediate reaches.
function contacts(route) {
  const hits = []
  for (let limb = 1; limb <= 4; limb++) {
    const keys = route.tracks[limb]
    for (let i = 1; i < keys.length; i++) {
      const key = keys[i],
        prev = keys[i - 1],
        next = keys[i + 1]
      const same = (k) => k[1] === key[1] && k[2] === key[2] && k[3] === key[3]
      if (key[5] < 1 || key[2] <= 0.074 || same(prev) || (next && !same(next))) continue
      hits.push({ at: key[0], limb, key })
    }
  }
  return hits.sort((a, b) => a.at - b.at)
}

// One small dynamic batch shares the beach pebbles' scan and lighting.
// Only cosmetic randomness belongs here. Physics and route selection
// never read the chips and the island placement seed is untouched.
export function rockGrit(world, geometry, material, actor, random = Math.random) {
  const chips = Array.from({ length: 16 }, () => ({ life: 0 }))
  const mesh = new T.InstancedMesh(geometry, material, chips.length)
  mesh.name = 'Loose stone'
  mesh.visible = false
  mesh.count = 0
  mesh.frustumCulled = false
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  const tint = new T.Color(),
    transform = new T.Object3D()
  mesh.setColorAt(0, tint)
  mesh.instanceColor.setUsage(T.DynamicDrawUsage)
  world.add(mesh)
  const limbs = ['HandL', 'HandR', 'FootL', 'FootR'].map((id) => actor.getObjectByName(id))
  const joint = new T.Vector3()
  const prints = [null, null]
  let route,
    events,
    cursor,
    last = -Infinity,
    slot = 0

  function shed(shape, x, y, z, dx, dz, wall, foot, chance) {
    if (random() >= chance) return
    mesh.visible = true
    const amount = 1 + Number(random() < 0.52) + Number(foot && random() < 0.23)
    for (let i = 0; i < amount; i++) {
      const c = chips[slot]
      slot = (slot + 1) % chips.length
      const across = (random() - 0.5) * 0.96,
        out = (wall ? 0.14 : 0.29) + random() * 0.49
      c.x = x - dx * 0.019
      c.z = z - dz * 0.019
      c.y = y + 0.012
      c.shape = shape
      c.vx = -dx * out - dz * across
      c.vz = -dz * out + dx * across
      c.vy = wall ? random() * 0.38 - 0.31 : 0.31 + random() * 0.43
      c.size = 0.008 + random() ** 1.5 * (foot ? 0.017 : 0.013)
      c.spin = 7 + random() * 18
      c.angle = random() * 6.28
      c.tone = 0.6 + random() * 0.85
      c.life = 0.68 + random() * 0.32
      c.bounces = 0
    }
  }

  function touch(r, { limb, key }) {
    const [, depth, h, side] = key,
      foot = limb > 2
    const wall = h < r.rise - 0.09
    // IK targets are wrists and ankles. Trace the last few centimetres
    // to the actual face or shelf, rejecting a hand still out of reach.
    const d = wall ? r.face(h, side) : depth
    const y = r.base + (wall ? h : r.height(depth, side))
    if (!Number.isFinite(d + y)) return
    const [x, z] = locate(r, d, side)
    joint.setFromMatrixPosition(limbs[limb - 1].matrixWorld)
    if (Math.hypot(x - joint.x, y - joint.y, z - joint.z) > (foot ? 0.285 : 0.205)) return
    shed(r.rock.shape, x, y, z, r.dx, r.dz, wall, foot, wall ? 0.61 : 0.47)
  }

  function reset() {
    route = null
    prints.fill(null)
    last = -Infinity
    for (const c of chips) c.life = 0
    mesh.visible = false
    mesh.count = 0
  }
  function update(p, time) {
    if (time < last || (time - last > 0.4 && Number.isFinite(last))) reset()
    const dt = Number.isFinite(last) ? time - last : 0
    last = time
    const r = p.climb?.stem || p.climb?.kind === 'vault' || p.climb?.rock?.kind === 'wood' ? null : p.climb
    if (route !== r) {
      route = r
      events = r ? contacts(r) : null
      cursor = 0
    }
    if (r && !r.reverse) {
      while (cursor < events.length && events[cursor].at <= r.clipTime) {
        const hit = events[cursor++]
        if (r.clipTime - hit.at < 0.14) touch(r, hit)
      }
    }
    // Rock landings can set both prints in one physics substep.
    for (let i = 0; i < 2; i++) {
      const print = p.plants[i]
      if (prints[i] === print) continue
      prints[i] = print
      if (!print || r || p.airborne || !p.support?.shape || p.support.kind === 'wood') continue
      const { x, z, heading } = print
      const shape = p.support.shape,
        y = shape.height(x, z)
      if (Math.abs(y - p.supportY) < 0.22)
        shed(
          shape,
          x,
          y,
          z,
          -Math.sin(heading),
          -Math.cos(heading),
          false,
          true,
          p.landedAgo < 0.12 ? 0.54 : 0.09,
        )
    }
    if (!mesh.visible) return
    let n = 0
    for (const c of chips) {
      if (c.life <= 0) continue
      c.life -= dt
      const prev = c.y
      c.x += c.vx * dt
      c.z += c.vz * dt
      c.y += dt * (c.vy - 4.905 * dt)
      c.vy -= 9.81 * dt
      c.angle += c.spin * dt
      // Suppress chips that fall into water. Only collide with an upward
      // surface crossed from above so an overhang cannot pull them up.
      if (c.y < p.surface(c.x, c.z, time)) {
        c.life = 0
        continue
      }
      const top = c.shape.height(c.x, c.z)
      const floor = Math.max(land(c.x, c.z), top <= prev + 0.024 ? top : -Infinity)
      if (c.y <= floor && c.vy < 0) {
        c.y = floor + 0.002
        c.vy = Math.min(1.06, -c.vy * 0.24)
        c.vx *= 0.57
        c.vz *= 0.57
        c.spin *= 0.53
        if (++c.bounces > 1) c.life = Math.min(c.life, 0.115)
      }
      if (c.life <= 0) continue
      transform.position.set(c.x, c.y, c.z)
      transform.rotation.set(c.angle, c.spin, c.angle * 0.72)
      const size = c.size * smooth(0, 0.12, c.life)
      transform.scale.set(size, size * 1.34, size * 0.82)
      transform.updateMatrix()
      mesh.setMatrixAt(n, transform.matrix)
      mesh.setColorAt(n++, tint.setScalar(c.tone))
    }
    mesh.count = n
    mesh.visible = n > 0
    changedItems(mesh.instanceMatrix, n)
    changedItems(mesh.instanceColor, n)
  }
  return { update, reset }
}
