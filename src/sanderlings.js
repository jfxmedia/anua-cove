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
  const shore = sanderlingShore(swash)
  const flock = sanderlingFlock(shore, grackle.habitat, grackle.birds)
  const body = sanderlingPlumage(u, false), wing = sanderlingPlumage(u, true)
  const group = new T.Group()
  const rigs = flock.birds.map(({ id }) => sanderlingModel(group, body, id))
  const bounds = new T.Sphere(new T.Vector3(-2.3, 0.65, 0.35), 6.1)
  const tones = [-0.04, 0.05, -0.086, 0.012, 0.074, -0.015]
  const { draw, hide } = birdBatches(world, rigs, body, wing, 'Sanderling', tones, bounds)
  function step(t, player) {
    if (!flock.advance(t, player)) {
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
  return { step, reset, birds: flock.birds, shore }
}
