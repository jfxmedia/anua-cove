import { flowFraction } from './rain-cycle.js'
import { clamp, land, rng, smooth } from './coast.js'
import { creekAt } from './jungle-creek.js'
import { drawMollies } from './creek-fish-model.js'

// Two spring bends and the slow side of the plunge pool. These are
// feeding grounds, not paths. A fish can leave its shoal under pressure.
const reaches = [
  { x: 5.3, z: 8.9 },
  { x: 7.2, z: 12.6 },
  { x: 11.3, z: 21.9 },
]
const { atan2, cos, exp, hypot, max, min, sin } = Math
const tau = 2 * Math.PI

function molly(id) {
  const random = rng(7458 + 4973 * id)
  return {
    id, home: reaches[Math.floor(id / 5)], active: false, returnAt: -Infinity,
    length: 0.039 + random() * 0.024, tone: 0.3 + random() * 0.7,
    draft: (id % 5 < 3 ? 0.039 : 0.075) + random() * 0.012, phase: random() * tau, jitter: random() * tau,
    x: 0, y: 0, z: 0, vx: 0, vz: 0, heading: random() * tau, pitch: 0,
    bank: 0, stroke: 0.02, graze: 0, alarm: 0, runX: 0, runZ: 0, flowX: 0, flowZ: 0,
  }
}

export function creekFish(world, u, swash, habitat) {
  const fish = Array.from({ length: reaches.length * 5 }, (_, id) => molly(id))
  const draw = drawMollies(world, u, fish)
  const { spring, creek } = swash
  const ground = habitat.surface ?? habitat.bed ?? land
  let last = null

  function level(x, z, t) {
    return z > 18 && creek ? creek.level(x, z, 0) : swash.level(x, z, t)
  }

  // The player's fallen branch raises the spring solver's bed without
  // changing the fixed terrain. Take the higher of the two surfaces.
  function bed(x, z) {
    const y = ground(x, z)
    return z > 18 || !spring?.model ? y : max(y, spring.sample(spring.model.bed, x, z))
  }

  function free(x, z, surface, floor = bed(x, z)) {
    if (surface - floor < 0.063 || habitat.blocked?.(x, surface - 0.05, z)) return false
    if (z > 18) return !creek?.boil || creek.boil(x, z) < 0.32
    return !spring?.solid?.[spring.index(x, z)]
  }

  // A new fish swims in at the fringe after a capture. Never put it
  // straight back at the strike or in the bill holding the previous one.
  function enter(b, t, player) {
    const returning = Number.isFinite(b.returnAt)
    for (let i = 0; i < 14; i++) {
      const a = 2.4 * (b.id + i + t * 0.17)
      const radius = (returning ? 0.73 : 0.1 + 0.085 * (b.id % 5)) + i * 0.019
      const x = b.home.x + radius * cos(a), z = b.home.z + radius * sin(a)
      const surface = level(x, z, t)
      if (!free(x, z, surface) || (returning && hypot(x - player.x, z - player.z) < 1)) continue
      if (fish.some(q => q.active && hypot(q.x - x, q.z - z) < 0.1)) continue
      b.x = x
      b.z = z
      b.y = max(bed(x, z) + 0.026, surface - b.draft * (returning ? 2 : 1))
      b.immersion = surface - b.y
      b.vx = b.vz = b.alarm = b.pitch = b.bank = 0
      b.heading = a + Math.PI
      b.active = true
      return
    }
    b.returnAt = t + 0.8
  }

  function disturb(x, z, power) {
    if (!(power > 0)) return
    const radius = 0.22 + min(1, power) * 1.32
    for (const b of fish) {
      if (!b.active) continue
      const dx = b.x - x, dz = b.z - z, d = hypot(dx, dz)
      const alarm = (1 - smooth(0.09, radius, d)) * min(1, 0.33 + power)
      if (alarm <= b.alarm) continue
      b.alarm = alarm
      b.escapeX = b.runX = d ? dx / d : cos(b.heading)
      b.escapeZ = b.runZ = d ? dz / d : sin(b.heading)
    }
  }

  function catchFish(id) {
    const b = fish[id]
    if (!b?.active) return false
    b.active = false
    b.returnAt = last + 28 + 12 * b.tone
    return true
  }

  function steer(b, t, dt, player, birds) {
    // Face the flow to hold station. The lower channel is the live
    // shallow-water solution. Above it we use the creek's base current.
    if (b.z > 18) {
      const current = creekAt(b.x, b.z)
      const scale = flowFraction(t)
      b.flowX = (current?.vx ?? 0) * scale
      b.flowZ = (current?.vz ?? 0) * scale
    } else if (spring?.model) {
      b.flowX = spring.sample(spring.model.u, b.x, b.z)
      b.flowZ = spring.sample(spring.model.v, b.x, b.z)
    }
    const age = t * 0.9 + b.jitter
    const phase = t * 0.58 + b.home.x
    const dx = b.home.x - b.x, dz = b.home.z - b.z
    let vx = dx * 0.43 + 0.15 * cos(phase) + 0.063 * sin(age) + 0.07 * b.flowX
    let vz = dz * 0.39 + 0.19 * sin(phase * 0.73) + 0.071 * cos(1.3 * age) + 0.07 * b.flowZ
    let alarm = 0, awayX = 0, awayZ = 0
    for (const q of fish) {
      if (q === b || !q.active || q.home !== b.home) continue
      const ax = b.x - q.x, az = b.z - q.z
      const d = max(0.001, hypot(ax, az))
      const repel = (1 - smooth(0.06, 0.25, d)) * 0.21 / d
      vx += repel * ax + 0.11 * q.vx
      vz += repel * az + 0.11 * q.vz
      // A near neighbor's startle carries less information than a
      // direct strike. Carry it one hop with a slight delay.
      if (d < 0.38 && q.alarm > 0.82 && q.alarm < 0.96 && alarm < 0.63) {
        alarm = 0.63
        awayX = q.runX
        awayZ = q.runZ
      }
    }
    const px = b.x - player.x, pz = b.z - player.z
    const walk = 1 - smooth(0.32, 1.02, hypot(px, pz))
    if (walk > alarm) {
      alarm = walk
      awayX = px
      awayZ = pz
    }
    // A scanning fish can see the approaching silhouette well before
    // contact. A distracted browser may register only the splash.
    const scan = smooth(0.15, 0.76, cos(0.92 * t + b.jitter)) * (1 - b.graze)
    for (const bird of birds) {
      const ax = b.x - bird.x, az = b.z - bird.z
      const attack = bird.state === 'dive' || bird.state === 'strike'
      const reach = attack ? 0.16 + 0.56 * scan : 0.16 + 0.16 * scan
      const danger = (attack ? 1 : 0.58) * (1 - smooth(0.075, reach,
        hypot(ax, az, max(0, bird.y - b.y))))
      if (danger > alarm) {
        alarm = danger
        awayX = ax
        awayZ = az
      }
    }
    const r = hypot(awayX, awayZ)
    if (r > 0 && alarm > b.alarm - 0.09) {
      b.escapeX = awayX / r
      b.escapeZ = awayZ / r
    }
    b.nextAlarm = max(0, b.alarm - dt * 1.5, alarm)
    const panic = b.nextAlarm
    // Deeper fish sometimes browse the gravel. Slow against the
    // current, tip toward the bed, then rejoin the passing group.
    b.graze = b.draft > 0.055 ? smooth(0.69, 0.96, cos(t * 0.53 + b.jitter)) * (1 - panic) : 0
    // Limit the impulse at the outer bend so persistent disturbance
    // cannot sweep a shoal all the way out to the sea.
    const speed = max(0.001, hypot(vx, vz))
    const cruise = min(1, (0.099 + 0.038 * b.tone) / speed)
    const forage = 1 - 0.79 * b.graze
    const dash = 0.48 * panic * (1 - smooth(0.6, 1.35, hypot(dx, dz)))
    b.desiredX = vx * cruise * forage + (b.escapeX ?? 0) * dash
    b.desiredZ = vz * cruise * forage + (b.escapeZ ?? 0) * dash
  }

  function swim(b, t, dt) {
    b.alarm = b.nextAlarm
    b.runX = b.escapeX ?? 0
    b.runZ = b.escapeZ ?? 0
    const accel = 1 - exp(-(4.6 + b.alarm * 16) * dt)
    b.vx += (b.desiredX - b.vx) * accel
    b.vz += (b.desiredZ - b.vz) * accel
    const x = b.x + b.vx * dt, z = b.z + b.vz * dt
    const speed = hypot(b.vx, b.vz)
    const reach = 0.045 / max(0.001, speed)
    const nx = x + reach * b.vx, nz = z + reach * b.vz
    let top = level(x, z, t), floor = bed(x, z)
    if (free(x, z, top, floor) && free(nx, nz, level(nx, nz, t))) {
      b.x = x
      b.z = z
    } else {
      b.vx *= -0.7
      b.vz *= -0.7
      top = level(b.x, b.z, t)
      floor = bed(b.x, b.z)
    }
    if (top - floor < 0.042) {
      b.active = false
      b.returnAt = t + 0.35
      return
    }
    const target = top - b.draft - b.alarm * 0.12 + 0.012 * sin(t * 2 + b.jitter)
    const goal = target + (floor + 0.028 - target) * b.graze
    const nextY = clamp(b.y + (goal - b.y) * accel, floor + 0.021, top - 0.021)
    const sx = b.vx - b.flowX, sz = b.vz - b.flowZ
    const effort = min(1, hypot(sx, sz) * 1.8)
    const heading = atan2(sz, sx) - b.heading
    const turn = atan2(sin(heading), cos(heading))
    b.heading += turn * accel
    const tip = b.graze * (0.45 + 0.12 * cos(12 * t + b.jitter))
    b.pitch += (clamp((nextY - b.y) / dt * 2 - tip, -0.56, 0.51) - b.pitch) * accel
    b.y = nextY
    b.immersion = top - nextY
    b.bank += (clamp(-0.5 * turn, -0.67, 0.67) - b.bank) * accel
    b.phase += tau * (2 + 4.4 * effort + 4.9 * b.alarm) * dt
    b.stroke = 0.023 + 0.056 * effort + 0.092 * b.alarm
  }

  function advance(t, player, birds = []) {
    if (last === t) return
    if (last !== null && (t < last || t - last > 1)) reset()
    const dt = last === null ? 0 : t - last
    last = t
    for (const b of fish) {
      if (!b.active && t >= b.returnAt && !birds.some(q => q.catchId === b.id)) enter(b, t, player)
      if (b.active && dt > 0) steer(b, t, dt, player, birds)
    }
    // Move only after all fish saw the same school.
    if (dt > 0) for (const b of fish) if (b.active) swim(b, t, dt)
  }

  function reset() {
    last = null
    for (let i = 0; i < fish.length; i++) fish[i] = molly(i)
    draw.hide()
  }

  return { fish, advance, reset, draw, catchFish, disturb }
}
