import { Group } from 'three'
import { canopyFlock } from './canopy-flock.js'
import { canopyFood } from './canopy-food.js'
import { birdBatches } from './bird-batches.js'
import { sanderlingPlumage } from './sanderling-plumage.js'
import { canopyBirdModel } from './canopy-bird-model.js'
import { poseCanopyBird } from './canopy-bird-pose.js'

const tick = 1 / 60

export function createCanopyBirds(world, u, habitat) {
  const flock = canopyFlock(habitat)
  const { birds } = flock
  const group = new Group()
  const body = sanderlingPlumage(u, false, true)
  const wing = sanderlingPlumage(u, true, true)
  const rigs = birds.map(b => canopyBirdModel(group, body, b))
  const tones = [0.016, -0.05, 0, 0.023]
  const batches = birdBatches(world, rigs, body, wing, 'Canopy bird', birds.map(b => tones[b.id % 4]))
  const food = canopyFood(world, body, flock.crop, birds, rigs)
  // Include the furthest audible note from each stand or lowland pair.
  const ranges = [habitat.tanager, habitat.trogon]
  // Both western species share a region, including their reservations.
  if (birds.length > 4) ranges.push(habitat.lowland)
  const stands = ranges.map((sites, i) => {
    const xs = sites.map(p => p.x), zs = sites.map(p => p.z)
    return { first: i * 2, end: i === 2 ? birds.length : i * 2 + 2,
      left: Math.min(...xs) - 94, right: Math.max(...xs) + 94,
      near: Math.min(...zs) - 94, far: Math.max(...zs) + 94 }
  })
  let last = null, drawn = false
  function hide() {
    batches.hide()
    food.hide()
    drawn = false
  }
  function reset() {
    last = null
    hide()
    flock.reset()
  }
  function step(t, player, hour) {
    const { x, z } = player
    const restart = last === null || t < last - 1e-7 || t - last > 1
    let any = false
    for (const r of stands) {
      const active = x > r.left && x < r.right && z > r.near && z < r.far
      if (active) {
        if (restart || !birds[r.first].active)
          flock.reset(t, !restart || last === null || t > last, r.first, r.end)
        any = true
      } else if (birds[r.first].active) {
        for (let i = r.first; i < r.end; i++) {
          const b = birds[i]
          b.active = false
          b.voice = null
          b.state = 'sleep'
          b.blink = 1
        }
      }
    }
    if (!any) {
      if (last !== null) hide()
      last = null
      return
    }
    if (restart) last = t - tick
    if (last + tick > t + 1e-7) return
    while (last + tick <= t + 1e-7) {
      last += tick
      flock.step(last, tick, player, hour)
    }
    let visible = false
    for (const b of birds) {
      const rig = rigs[b.id]
      rig.root.visible = b.active && (b.x - x) ** 2 + (b.z - z) ** 2 < 58 ** 2
      if (!rig.root.visible) continue
      poseCanopyBird(rig, b, last)
      rig.root.updateMatrixWorld(true)
      visible = true
    }
    if (visible) {
      batches.draw(birds)
      drawn = true
    } else if (drawn) hide()
    if (visible || birds[0].active || birds[2].active) food.draw(last, player)
    else food.hide()
  }
  return { birds, step, reset, visible: habitat.visible, get active() { return last !== null } }
}
