import { land, pigments, shore } from './coast.js'
import { crabBatches } from './ghost-crab-model.js'

// Caribbean Costa Rica: doi:10.22458/rb.v37i1.6662. Keep the sanderling
// feeding fan open. Survey the upper sand on the flanks and validate the
// whole escape route, not just the mouth of each burrow.
const bands = [[-6.3, -7.8], [4.65, 3.65], [-12.35, -13.6]]
const distance2 = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2
function site(left, right, habitat) {
  const step = Math.sign(right - left) * .24
  function open(x, z, y) {
    return y > .024 && y < .56 && habitat.clearGround(x, z, y) &&
      !habitat.blocked?.(x, y + .04, z) && pigments(x, z, y)[0] < .18
  }
  for (let x = left; (right - x) * step >= 0; x += step) {
    for (let d = 3.25; d > 1.3; d -= .25) {
      const z = shore(x) + d, y = land(x, z)
      if (y < .31 || y > .46 || !open(x, z, y)) continue
      const runs = []
      for (const lateral of [-.63, .28, .85]) {
        const dx = lateral * Math.sign(x)
        const dz = shore(x + dx) + .38 - z
        const length = Math.hypot(dx, dz)
        let last = y
        for (let s = .1; s < length; s += .1) {
          const px = x + s * dx / length, pz = z + s * dz / length, h = land(px, pz)
          if (Math.abs(h - last) > .032 || !open(px, pz, h) ||
              !open(px - .06, pz, land(px - .06, pz)) || !open(px + .06, pz, land(px + .06, pz))) break
          last = h
          if (s > .7 && h < .17) {
            runs.push({ x: px, z: pz, y: h, dx: dx / length, dz: dz / length, length: s })
            break
          }
        }
      }
      if (runs.length) return { x, z, y, runs }
    }
  }
}

function start(b, t, outside) {
  const run = b.home.runs[b.visit % b.home.runs.length]
  b.run = run
  b.yaw = Math.atan2(-run.dz, run.dx)
  b.mode = outside ? 'probe' : 'hidden'
  b.exposed = outside ? 1 : 0
  b.s = outside ? run.length * (.59 + .12 * Math.sin(b.id * 2)) : 0
  b.x = b.home.x + b.s * run.dx
  b.z = b.home.z + b.s * run.dz
  b.y = land(b.x, b.z)
  b.nod = b.stride = 0
  b.check = t
  b.until = t + 1.8 + b.id * .49
}

// Pombo et al. (doi:10.1093/jcbiol/rux114) observed both day and night
// activity with a strong tidal influence. Use the game's actual local water
// level, not a second moon clock. Times and flight distances are tuning.
function advance(b, player, t, dt, night, swash) {
  const { run, home } = b
  const distanceSquared = Math.min(distance2(b, player), distance2(home, player))
  let dirty = false
  if (t + 1e-8 >= b.check) {
    b.check = t + .16
    const surge = swash.level(run.x, run.z, t) > run.y + .003 ||
      (b.s > .1 && swash.level(b.x, b.z, t) > b.y + .003)
    if (surge) b.avoidUntil = t + 1.5
    for (const print of b.tracks) {
      if (print.until && (print.until < t || (surge && swash.level(print.x, print.z, t) > print.y + .002))) {
        print.until = 0
        dirty = true
      }
    }
  }
  b.stride = b.nod = 0
  if (b.mode === 'hidden') {
    if (distanceSquared < 2.8 ** 2 || t < b.avoidUntil || t + 1e-8 < b.until) return dirty
    b.mode = 'out'
  }
  if (b.mode !== 'back') {
    if (t < b.avoidUntil) b.mode = 'back'
    else if (b.mode === 'freeze') {
      if (t + 1e-8 >= b.until) {
        b.mode = distanceSquared < 3.5 ** 2 ? 'back' : b.resume
        b.until = t + 1.3
      }
    } else if (distanceSquared < 2.55 ** 2) {
      b.resume = b.mode
      b.mode = 'freeze'
      b.until = t + (distanceSquared < 1 ? .09 : .26)
    }
  }
  if (b.mode === 'freeze') return dirty
  if (b.mode === 'probe') {
    b.nod = .16 * Math.max(0, Math.sin(8 * t + b.id)) ** 3
    if (t + 1e-8 < b.until) return dirty
    b.mode = 'back'
  }
  const backing = b.mode === 'back'
  if (!backing && b.exposed < 1) {
    b.exposed = Math.min(1, b.exposed + dt * 4)
    return dirty
  }
  if (backing && !b.s) {
    b.exposed = Math.max(0, b.exposed - dt * 7)
    if (!b.exposed) {
      b.visit++
      start(b, t, false)
      b.until = t + (night ? 2.2 : 8) + 2.7 * (1 + Math.sin(b.visit * 1.7 + b.id))
    }
    return dirty
  }
  const startled = distanceSquared < 3.5 ** 2 || t < b.avoidUntil
  const speed = backing ? (startled ? 1.42 : .51) : .39
  const s = Math.max(0, Math.min(run.length, b.s + (backing ? -1 : 1) * dt * speed))
  b.odometer += Math.abs(s - b.s)
  b.stride = 1
  b.s = s
  b.x = home.x + run.dx * s
  b.z = home.z + run.dz * s
  b.y = land(b.x, b.z)
  if (s === run.length) {
    b.mode = 'probe'
    b.until = t + (night ? 5 : 2) + Math.cos(b.visit + b.id)
  }
  if (s > .085 && b.odometer >= b.nextPrint && t >= b.avoidUntil) {
    b.nextPrint = b.odometer + .057 + .013 * Math.sin(b.odometer * 85)
    const track = b.tracks[b.cursor++ % b.tracks.length]
    track.x = b.x
    track.z = b.z
    track.y = b.y
    track.yaw = b.yaw + .1 * Math.sin(31 * b.odometer)
    track.scale = b.size * (.94 + .11 * Math.cos(83 * b.odometer))
    track.until = t + 16
    dirty = true
  }
  return dirty
}

export function createGhostCrabs(world, u, swash, habitat, patches) {
  const crabs = bands.map(([a, b]) => site(a, b, habitat)).filter(Boolean).map((home, id) => ({
    id, home, size: .94 + .08 * Math.cos(id * 2.5), wet: 0,
    tracks: Array.from({ length: 16 }, () => ({ until: 0 })),
  }))
  const batches = crabBatches(world, u, patches, crabs)
  let last
  // Fixed-clock strides and stamps independent of the display refresh.
  const tick = 1 / 60
  function reset() {
    for (const b of crabs) {
      b.cursor = b.odometer = b.nextPrint = b.avoidUntil = b.visit = 0
      b.near = false
      b.seen = -Infinity
      start(b, 0, false)
      for (const print of b.tracks) print.until = 0
    }
    last = undefined
    batches.hide()
  }
  reset()
  function step(t, player, hour = 8.5) {
    if (last !== undefined && (t < last - 1e-8 || t - last > .5)) reset()
    const initial = last === undefined
    if (initial) last = t
    const ticks = Math.floor((t - last + 1e-8) / tick)
    if (!initial && ticks < 1) return
    const night = hour < 5.75 || hour >= 18.25
    let dirty = false, active = false
    for (const b of crabs) {
      const d2 = distance2(b.home, player)
      const near = d2 < (b.near ? 6.3 : 5.6) ** 2
      if (near !== b.near) {
        b.near = near
        dirty = true
        if (near) {
          // A quick turn back must not pull a frightened animal out of
          // hiding or erase the prints it just left.
          if (last - b.seen > 16) {
            start(b, last, d2 > 2.7 ** 2 && (b.id % 2 === 0 || night))
            for (const track of b.tracks) track.until = 0
          } else b.check = last
        }
      }
      if (!near) continue
      active = true
      b.seen = t
      for (let i = 1; i <= ticks; i++) {
        if (advance(b, player, last + i * tick, tick, night, swash)) dirty = true
      }
    }
    last += ticks * tick
    if (active || dirty) batches.draw(dirty)
  }
  return { step, reset, crabs }
}
