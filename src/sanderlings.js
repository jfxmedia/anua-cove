import * as T from 'three'
import { birdBatches } from './bird-batches.js'
import { sanderlingFlock } from './sanderling-flock.js'
import { sanderlingShore } from './sanderling-shore.js'
import { sanderlingModel } from './sanderling-model.js'
import { sanderlingPlumage } from './sanderling-plumage.js'
import { poseSanderling } from './sanderling-pose.js'

// Pose the individual skeletons off scene. A single draw per distinct
// geometry covers the flock, including both sides of each pair of legs.
export function createSanderlings(world, u, swash, grackle) {
  const shore = sanderlingShore(swash, grackle.habitat)
  const flock = sanderlingFlock(shore, grackle.habitat, grackle.birds)
  const body = sanderlingPlumage(u, false), wing = sanderlingPlumage(u, true)
  const group = new T.Group()
  const rigs = flock.birds.map(({ id }) => sanderlingModel(group, body, id))
  const tones = [-0.04, 0.05, -0.086, 0.012, 0.074, -0.015]
  const { draw, hide } = birdBatches(world, rigs, body, wing, 'Sanderling', tones)
  function step(t, player, hour) {
    if (!flock.advance(t, player, hour)) {
      if (!flock.active) hide()
      return
    }
    for (const b of flock.birds) {
      const rig = rigs[b.id]
      poseSanderling(rig, b, t, flock.bed)
      rig.root.updateMatrixWorld(true)
    }
    draw(flock.birds)
  }
  function reset() {
    flock.reset()
    hide()
  }
  return { step, reset, birds: flock.birds, shore, get active() { return flock.active } }
}
