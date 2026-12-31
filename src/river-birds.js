import * as T from 'three'
import { smooth } from './coast.js'
import { isNight } from './day.js'
import { kingfisher } from './kingfisher.js'
import { kiskadees, kiskadeeInsects } from './kiskadees.js'
import { creekFish } from './creek-fish.js'
import { birdBatches } from './bird-batches.js'
import { sanderlingPlumage } from './sanderling-plumage.js'
import { riverBirdModel } from './river-bird-model.js'
import { poseRiverBird } from './river-bird-pose.js'

const tick = 1 / 60
export function createRiverBirds(world, u, perches, swash, habitat) {
  const { hunting, lookouts } = perches
  for (const p of habitat.perches) {
    if (p.x > 3 && p.x < 12 && p.z > 5 && p.z < 18 && p.y < 3 && p.y > 0.68)
      lookouts.push(p)
  }
  const king = kingfisher(hunting, habitat)
  const pair = kiskadees(lookouts, habitat)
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
    fish: school.fish, catchFish: school.catchFish,
    level: (x, z, t) => swash.level(x, z, t),
    impact(x, z, t, power, body) {
      river.splash = { x, y: swash.level(x, z, t), z, at: t, power }
      habitat.impact?.(x, z, t, power, body)
      school.disturb(x, z, power)
    },
  }
  let last = null
  function reset() {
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
    if (Math.hypot(player.x - 8, player.z - 15) > 34) {
      if (last !== null) reset()
      return
    }
    if (last !== null && (t < last - 1e-7 || t - last > 1)) reset()
    if (last === null) {
      king.reset(t, player)
      last = t - tick
    }
    if (last + tick > t + 1e-7) return
    const day = !isNight(hour)
    // Decisions, fish escapes and contact share a clock. Upload poses just
    // once, even when a slower display needs several advances per frame.
    while (last + tick <= t + 1e-7) {
      last += tick
      school.advance(last, player, birds)
      king.step(last, tick, player, day, hunt)
      pair.step(last, tick, player, king.bird, day, hunt)
    }
    pose(last)
  }
  const river = { birds, fish: school.fish, step, reset, splash: null, disturb: school.disturb }
  return river
}
