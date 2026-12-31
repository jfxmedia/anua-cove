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
  const batches = birdBatches(world, rigs, body, wing, 'Canopy bird', [0.016, -0.05, 0, 0.023])
  const food = canopyFood(world, body, flock.crop, birds, rigs)
  // Include the furthest audible note. Using the two habitat bounds also
  // lets the entire forest sleep on the beaches and along the creek.
  const ranges = [habitat.tanager, habitat.trogon].map(sites => {
    const xs = sites.map(p => p.x), zs = sites.map(p => p.z)
    return { left: Math.min(...xs) - 94, right: Math.max(...xs) + 94,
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
    if (!ranges.some(r => x > r.left && x < r.right && z > r.near && z < r.far)) {
      if (last !== null) {
        last = null
        for (const b of birds) b.voice = null
        hide()
      }
      return
    }
    if (last === null || t < last - 1e-7 || t - last > 1) {
      flock.reset(t, last === null || t > last)
      last = t - tick
    }
    if (last + tick > t + 1e-7) return
    while (last + tick <= t + 1e-7) {
      last += tick
      flock.step(last, tick, player, hour)
    }
    let visible = false
    for (const b of birds) {
      const rig = rigs[b.id]
      rig.root.visible = (b.x - x) ** 2 + (b.z - z) ** 2 < 58 ** 2
      if (!rig.root.visible) continue
      poseCanopyBird(rig, b, last)
      rig.root.updateMatrixWorld(true)
      visible = true
    }
    if (visible) {
      batches.draw(birds)
      drawn = true
    } else if (drawn) hide()
    food.draw(last, player)
  }
  return { birds, step, reset, visible: habitat.visible }
}
