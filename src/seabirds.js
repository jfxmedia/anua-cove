import { Group } from 'three'
import { birdBatches } from './bird-batches.js'
import { sanderlingPlumage } from './sanderling-plumage.js'
import { pelicanModel } from './pelican-model.js'
import { posePelican } from './pelican-pose.js'
import { frigatebirdModel } from './frigatebird-model.js'
import { poseFrigatebird } from './frigatebird-pose.js'
import { seabirdFlight } from './seabird-flight.js'

export function createSeabirds(world, u, posts, water, showcase = true) {
  const flock = seabirdFlight(posts, water, showcase)
  const { birds } = flock
  const group = new Group()
  const body = sanderlingPlumage(u, false)
  const wing = sanderlingPlumage(u, true)
  const rigs = [pelicanModel(group, body), frigatebirdModel(group, body)]
  const pose = [posePelican, poseFrigatebird]
  const batches = birdBatches(world, rigs, body, wing, 'Seabird', [0, 0])
  let drawn = false
  function hide() {
    if (drawn) batches.hide()
    drawn = false
  }
  function reset(firstVisit = showcase) {
    hide()
    flock.reset(firstVisit)
  }
  function step(t, player, hour) {
    if (!flock.step(t, player, hour)) return
    let visible = false
    for (let i = 0; i < birds.length; i++) {
      const b = birds[i], rig = rigs[i]
      rig.root.visible = (b.x - player.x) ** 2 + (b.z - player.z) ** 2 < 310 ** 2
      if (!rig.root.visible) continue
      pose[i](rig, b, t)
      rig.root.updateMatrixWorld(true)
      visible = true
    }
    if (visible) {
      batches.draw(birds)
      drawn = true
    } else hide()
  }
  return { birds, step, reset, disturb: flock.disturb }
}
