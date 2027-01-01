import * as T from 'three'
import { smooth } from './coast.js'
import { isNight } from './day.js'
import { riverLedges } from './river-perches.js'
import { kingfisher } from './kingfisher.js'
import { kiskadees, kiskadeeInsects } from './kiskadees.js'
import { creekFish } from './creek-fish.js'
import { birdBatches } from './bird-batches.js'
import { sanderlingPlumage } from './sanderling-plumage.js'
import { riverBirdModel } from './river-bird-model.js'
import { poseRiverBird } from './river-bird-pose.js'

const tick = 1 / 60
export function createRiverBirds(world, u, perches, swash, habitat, neighbors = []) {
  const { hunting, lookouts, rocks } = perches
  const rests = riverLedges(rocks, habitat)
  const king = kingfisher([...hunting, ...rests], habitat)
  const pair = kiskadees([...lookouts, ...habitat.perches], habitat)
  const birds = [king.bird, ...pair.birds]
  const school = creekFish(world, u, swash, habitat)
  const body = sanderlingPlumage(u, false, true)
  const wing = sanderlingPlumage(u, true, true)
  const group = new T.Group()
  const rigs = birds.map(b => riverBirdModel(group, body, b.species))
  const batches = birdBatches(world, rigs, body, wing, 'Creek bird', [0, -0.035, 0.03])
  const insects = kiskadeeInsects(world, body, pair.birds)
  const scale = new T.Vector3()
  const onSide = new T.Matrix4().makeRotationX(Math.PI * 0.5)
  const hunt = {
    neighbors, pair: pair.birds, startle: null, fish: school.fish, catchFish: school.catchFish,
    level: (x, z, t) => swash.level(x, z, t),
    impact(x, z, t, power, body) {
      river.splash = { x, y: swash.level(x, z, t), z, at: t, power }
      habitat.impact?.(x, z, t, power, body)
      school.disturb(x, z, power)
    },
  }
  let last = null, leftAt = null
  // Only a heavy landing or a thrown stone startles the birds from
  // beyond the bank. Their own small splashes never feed back here.
  function disturb(x, z, power) {
    school.disturb(x, z, power)
    if (power >= 1 && last !== null)
      hunt.startle = { x, z, y: swash.level(x, z, last) }
  }
  function reset() {
    leftAt = null
    river.active = false
    hunt.startle = null
    last = null
    river.splash = null
    king.reset()
    pair.reset()
    school.reset()
    school.draw.hide()
    batches.hide()
    insects(0)
  }
  function pose(t) {
    for (let i = 0; i < birds.length; i++) {
      const b = birds[i], rig = rigs[i]
      poseRiverBird(rig, b, t)
      rig.root.updateMatrixWorld(true)
      if (b.catchId == null) continue
      // The actual prey stays crosswise in the grip until the head toss.
      // Its +X nose turns toward the throat in the bill's local frame.
      const m = b.preyMatrix ??= new T.Matrix4()
      const gulp = b.swallow
      m.makeRotationY(Math.PI * 0.5 * smooth(0, 0.5, gulp)).multiply(onSide)
      m.setPosition(0, -0.003, -0.054 * smooth(0.22, 1, gulp))
      m.scale(scale.setScalar(1 - 0.96 * smooth(0.62, 1, gulp)))
      m.premultiply(rig.bill.matrixWorld)
    }
    batches.draw(birds)
    insects(t)
    school.draw(t, birds)
  }
  function step(t, player, hour) {
    // A kiskadee can travel beyond the creek's update radius. Do not
    // reset its trip at the old boundary with the player still beside it.
    if (Math.hypot(player.x - 8, player.z - 15) > 34 &&
        !pair.birds.some(b => Math.hypot(player.x - b.x, player.z - b.z) < 30)) {
      if (last !== null) {
        // Leaving render range must not replenish a recently eaten shoal.
        // Keep just the return deadlines; a deliberate reset clears them.
        const arrivals = school.fish.map(f => f.active ? -Infinity : f.returnAt)
        reset()
        leftAt = t
        for (const fish of school.fish) fish.returnAt = arrivals[fish.id]
      }
      return
    }
    if (last !== null && (t < last - 1e-7 || t - last > 1)) reset()
    if (leftAt !== null && t < leftAt) reset()
    leftAt = null
    if (last === null) {
      king.reset(t)
      last = t - tick
    }
    river.active = true
    if (last + tick > t + 1e-7) return
    const day = !isNight(hour)
    hunt.dusk = day && hour >= 17.7
    // Decisions, fish escapes and contact share a clock. Upload poses just
    // once, even when a slower display needs several advances per frame.
    while (last + tick <= t + 1e-7) {
      last += tick
      school.advance(last, player, birds)
      king.step(last, tick, player, day, hunt)
      pair.step(last, tick, player, king.bird, day, hunt)
      hunt.startle = null
    }
    pose(last)
  }
  const river = { active: false, birds, fish: school.fish, step, reset, splash: null, disturb }
  return river
}
