import { Vector3 } from 'three'
import { clamp, land, rng, smooth } from './coast.js'
import { crownClosure } from './crown-cover.js'
import { poseLeaf, sampleLeaf, intersectLeaf, leafTear } from './leaf-surface.js'

// Liquid mass is in milligrams. One milligram occupies one cubic millimetre.
// The simulation only follows resolvable beads. The fine mist and continuous
// cuticle film are handled by the existing rain and foliage passes.
const hz = 30, dt = 1 / hz
const radius = mg => .001 * Math.cbrt(.75 * mg / Math.PI)
const key = (x, z) => Math.floor(x) + 4096 * Math.floor(z)
const drive = (slope, threshold) => Math.sign(slope) * Math.max(0, Math.abs(slope) - threshold)
const empty = {
  rainHits: 0, transfers: 0, smaller: 0, chained: 0, merged: 0, tipDrips: 0,
  released: 0, landed: 0, shaken: 0, inAir: 0, attached: 0, sliding: 0,
  supplied: 0, held: 0, dried: 0, drained: 0,
}

export function leafFlow(leaves, brush, crowns, deposit, seed = 42319) {
  const response = brush.leafRain
  response.setup(leaves)
  const grid = new Map(), slots = new Map(), wet = new Set()
  const air = [], pool = []
  const maxBeads = 5
  const limit = 128 + Math.min(2048, leaves.length * 2)
  const stats = { ...empty }
  const survey = leaves.map(leaf => {
    const { x, y, z, radius, length, width, id } = leaf
    const state = { leaf, beads: [], touch: false, stamp: 0,
      cover: crownClosure(crowns, x, y, z),
      rate: Math.min(6, .46 + 6 * Math.sqrt(length * width)),
    }
    slots.set(id, state)
    // Pad for flutter and horizontal flight in one tick. Brush-deflected
    // leaves get a separate test even outside their planting cell.
    const r = radius + leaf.margin + .12
    for (let i = Math.floor(x - r); i <= x + r; i++)
      for (let j = Math.floor(z - r); j <= z + r; j++) {
        const k = key(i, j)
        if (!grid.has(k)) grid.set(k, [])
        grid.get(k).push(state)
      }
    return state
  })

  let tick, stamp = 0, nearest, fraction, u, v, random
  const hit = {}, from = new Vector3(), to = new Vector3(), center = new Vector3()
  const du = new Vector3(), dv = new Vector3(), point = new Vector3()
  function reset() {
    tick = undefined
    air.length = 0
    for (const s of wet) {
      s.beads.length = 0
      s.touch = false
    }
    wet.clear()
    pool.length = 0
    random = rng(seed)
    response.reset()
    Object.assign(stats, empty)
  }
  reset()

  function launch(p, vx, vy, vz, mass, source = null, hops = 0) {
    const d = pool.pop() ?? { p: new Vector3(), velocity: new Vector3() }
    d.p.copy(p)
    d.velocity.set(vx, vy, vz)
    d.mass = mass
    d.source = source
    d.hops = hops
    d.bed = -Infinity
    air.push(d)
    stats.supplied += mass
    stats.held += mass
    stats.inAir = air.length
  }

  // Condensation on the original showcase tips shares the collision
  // path, even after the storm. Keep its physical diameter bounded.
  function shed(id, p, velocity, r) {
    const s = slots.get(id)
    if (!s || air.length >= limit) return false
    const mg = (4 * Math.PI / 3) * Math.min(2.2, .42 * r * 1000) ** 3
    launch(p, velocity.x, Math.min(-.12, velocity.y), velocity.z, mg, s, 1)
    return true
  }
  function anchor(id, t, rain, out) {
    const { leaf } = slots.get(id)
    poseLeaf(leaf, brush, t, rain, crowns)
    return sampleLeaf(leaf, .5, 1, out)
  }

  // Sample incident flux by blade area. Start above the candidate with a
  // free trajectory. A nearer blade can steal its rain, or it can move
  // out of the way. No receiver is assigned until the segment crosses it.
  function shower(t, rain, wind, player) {
    const along = wind?.x ?? 1, across = wind?.y ?? 0
    for (const s of survey) {
      if (air.length >= limit) break
      const flow = rain.x * (1 - .84 * s.cover) + .14 * s.cover * rain.y
      if (random() >= dt * s.rate * flow) continue
      // Resolve the last few metres around the player, independent of
      // view direction and graphics profile. Existing beads keep moving
      // to their final destination even after the player walks away.
      if (player) {
        const l = s.leaf
        const dist = Math.hypot(l.x - player.x, l.z - player.z) - l.radius
        if (dist >= 6 || (dist > 3 && random() < smooth(3, 6, dist))) continue
      }
      poseLeaf(s.leaf, brush, t, rain, crowns)
      sampleLeaf(s.leaf, .09 + .82 * random(), .12 + .84 * random(), point, du, dv)
      // Incidence falls toward zero on a blade parallel to the rain.
      const diameter = .88 + (.56 + 2.54 * Math.sqrt(flow)) * Math.sqrt(random())
      const speed = 9.65 - 10.3 * Math.exp(-.6 * diameter)
      const drift = (1 - .73 * s.cover) * (1.31 - .12 * diameter)
      const vx = (.94 * along + .34 * across) * drift
      const vz = (.94 * across - .34 * along) * drift
      const n = du.cross(dv).normalize()
      if (random() > Math.abs(n.y - (vx * n.x + vz * n.z) / speed)) continue
      const time = .044 + .033 * random()
      point.x -= vx * time
      point.y += speed * time
      point.z -= vz * time
      launch(point, vx, -speed, vz, Math.PI / 6 * diameter ** 3)
    }
  }

  function candidate(s, d, t, rain) {
    if (!s || s.stamp === stamp || s === d.source) return
    s.stamp = stamp
    const leaf = s.leaf
    center.set(leaf.x, leaf.y, leaf.z)
    const hinge = brush.hinges[leaf.id]
    if (hinge?.angle.lengthSq()) center.sub(hinge.pivot).applyQuaternion(hinge.rotation).add(hinge.pivot)
    const r = leaf.radius + leaf.margin
    if (center.y - r > from.y || center.y + r < to.y ||
        Math.abs(center.x - to.x) > r + .09 || Math.abs(center.z - to.z) > r + .09) return
    poseLeaf(leaf, brush, t, rain, crowns)
    if (!intersectLeaf(leaf, from, to, hit) || hit.fraction >= fraction) return
    nearest = s
    fraction = hit.fraction
    u = hit.u
    v = hit.v
  }

  function catchDrop(d, t) {
    const { leaf, beads } = nearest
    const speed = -d.velocity.y
    response.hit(leaf.id, speed, d.mass, u, v)
    if (d.source) {
      stats.transfers++
      if (leaf.length * leaf.width < d.source.leaf.length * d.source.leaf.width) stats.smaller++
      if (d.hops > 1) stats.chained++
    } else stats.rainHits++
    wet.add(nearest)
    nearest.strike = t
    nearest.hitU = u
    nearest.hitV = v
    nearest.hitSize = radius(d.mass)
    // Only coalesce along the same wet track. A saturated blade sheds
    // excess rain at contact instead of moving it to a distant bead.
    let best = Infinity, into
    for (const b of beads) {
      const gap = b.p.distanceToSquared(d.p)
      if (gap < best) { best = gap; into = b }
    }
    if (into && best < .0004) {
      into.mass += d.mass
      into.hops = Math.max(into.hops, d.hops)
      stats.merged++
      pool.push(d)
      return
    }
    if (beads.length >= maxBeads) {
      d.source = nearest
      d.hops++
      d.velocity.multiplyScalar(.21)
      air.push(d)
      stats.released++
      return
    }
    d.u = u
    d.v = v
    d.along = d.across = 0
    d.velocity.setScalar(0)
    beads.push(d)
  }

  // Sweep both simulation ticks and the residual display time. A
  // subframe can show an approaching drop without firing an impact early.
  function sweep(d, t, rain, elapsed) {
    from.copy(d.p)
    to.copy(from).addScaledVector(d.velocity, elapsed)
    to.y -= 4.905 * elapsed * elapsed
    nearest = null
    fraction = 1 + 1e-8
    stamp++
    const cell = grid.get(key(to.x, to.z))
    if (cell) for (const s of cell) candidate(s, d, t, rain)
    for (const h of brush.active) candidate(slots.get(h.id), d, t, rain)
    if (nearest) to.lerpVectors(from, to, fraction)
    return to
  }
  function fall(t, rain) {
    for (let i = air.length - 1; i >= 0; i--) {
      const d = air[i]
      sweep(d, t, rain, dt)
      d.velocity.y -= 9.81 * dt
      d.p.copy(to)
      // Above a known blade use its surveyed floor. A missed drop
      // continues to the actual bed, sampled again on final approach.
      if (d.bed === -Infinity || to.y < d.bed + .12 || nearest)
        d.bed = nearest && to.y > nearest.leaf.floor + .45 ? nearest.leaf.floor : land(to.x, to.z)
      if (!nearest && to.y > d.bed) continue
      air[i] = air[air.length - 1]
      air.pop()
      if (to.y > d.bed) catchDrop(d, t)
      else {
        stats.landed++
        stats.drained += d.mass
        deposit(to.x, to.z, radius(d.mass), t)
        pool.push(d)
      }
    }
  }

  // The two local tangent slopes split downhill acceleration into motion
  // along the veins and slower cross-vein motion. A light bead pins until
  // coalescence or a steeper patch overcomes surface tension.
  function slide(s, t, rain) {
    const { leaf, beads } = s
    const touch = brush.hinges[leaf.id]?.angle.lengthSq() > .003
    const shaken = touch && !s.touch
    s.touch = touch
    poseLeaf(leaf, brush, t, rain, crowns)
    let load = 0
    for (let i = beads.length - 1; i >= 0; i--) {
      const d = beads[i]
      const loss = Math.min(d.mass, dt * (.055 + .75 * (1 - rain.y)))
      stats.dried += loss
      d.mass -= loss
      if (d.mass <= 0) {
        pool.push(d)
        beads.splice(i, 1)
        continue
      }
      sampleLeaf(leaf, d.u, d.v, point, du, dv)
      const span = Math.max(.024, du.length()), reach = Math.max(.04, dv.length())
      const threshold = (leaf.type === 1 ? .24 : .36) / Math.cbrt(d.mass * d.mass)
      d.along = .78 * d.along + .25 * drive(-dv.y / reach, threshold)
      d.across = .69 * d.across + .066 * drive(-du.y / span, threshold)
      const next = clamp(d.v + d.along * dt / reach)
      const tear = leaf.type === 4 && leafTear(leaf, d.u, d.v, next)
      d.u = clamp(d.u + d.across * dt / span)
      d.v = tear || next
      sampleLeaf(leaf, d.u, d.v, point)
      d.velocity.lerp(from.subVectors(point, d.p).multiplyScalar(hz), .45)
      d.p.copy(point)
      const tip = d.v >= .999
      const rim = tip || d.v < .001 || d.u < .001 || d.u > .999
      const enough = d.mass >= (tip ? 8 : 15) * (leaf.type === 1 ? .8 : 1)
      if ((tear || (rim && enough) || (shaken && d.mass > 3)) && air.length < limit) {
        d.velocity.clampLength(0, .64)
        d.velocity.y = Math.min(-.12, d.velocity.y)
        d.source = s
        d.bed = land(point.x, point.z)
        d.hops++
        air.push(d)
        stats.released++
        if (tip) stats.tipDrips++
        if (shaken) stats.shaken++
        beads.splice(i, 1)
        continue
      }
      load += d.mass
      if (Math.abs(d.along) + Math.abs(d.across) > .025) stats.sliding++
    }
    response.setLoad(leaf.id, Math.min(1, load / (25 + 65 * leaf.width)))
    stats.held += load
    stats.attached += beads.length
    if (!beads.length && t - s.strike >= .1) wet.delete(s)
  }

  function step(t, rain, wind, player) {
    const target = Math.floor(t * hz + 1e-6)
    if (target === tick) return
    if (tick !== undefined && (target < tick || target - tick > hz / 2)) reset()
    if (tick === undefined) tick = target - (rain.x ? 3 : 1)
    while (tick < target) {
      const time = ++tick / hz
      if (rain.x || rain.y) shower(time, rain, wind, player)
      if (air.length) fall(time, rain)
      stats.sliding = stats.attached = stats.held = 0
      for (const s of wet) slide(s, time, rain)
      for (const d of air) stats.held += d.mass
      stats.inAir = air.length
      response.step(time)
    }
  }
  function draw(t, emit, rain) {
    const elapsed = t - tick / hz
    for (const d of air) {
      const r = radius(d.mass)
      const p = elapsed > 1e-6 ? sweep(d, t, rain, elapsed) : d.p
      if (p.y > d.bed) emit(p.x, p.y, p.z, r * 1.32, 1 + Math.min(2.2, -.3 * d.velocity.y), .97)
    }
    for (const s of wet) {
      // Reattach after the current impact has bent the blade. The
      // displayed pose can lie between two fixed water ticks.
      poseLeaf(s.leaf, brush, t, rain, crowns)
      const age = t - s.strike
      if (age < .1) {
        const p = sampleLeaf(s.leaf, s.hitU, s.hitV, point)
        const y = p.y + s.hitSize + age * (.62 - 4.905 * age)
        for (const side of [-1, 1])
          emit(p.x + side * age * .27, y, p.z + side * age * .14, .62 * s.hitSize, 1, .9 - 9 * age)
      }
      for (const d of s.beads) {
        const r = radius(d.mass), p = sampleLeaf(s.leaf, d.u, d.v, point)
        const hanging = d.v > .995 || d.u <= 0 || d.u >= 1
        emit(p.x, p.y + (hanging ? -.59 : .68) * r, p.z, 1.54 * r, hanging ? 1.49 : 1, .99)
        if (d.velocity.lengthSq() > .0025) {
          // A short, tapering thread clings to the same curved blade.
          const delta = .011 / Math.max(.11, d.velocity.length())
          emit(p.x - d.velocity.x * delta, p.y + r * .43 - d.velocity.y * delta,
            p.z - d.velocity.z * delta, r, 1, .64)
        }
      }
    }
  }
  const capacity = limit + leaves.length * (2 * maxBeads + 2)
  return { stats, step, draw, reset, launch, shed, anchor, capacity }
}
