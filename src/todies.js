import { Group } from 'three'
import { birdBatches } from './bird-batches.js'
import { sanderlingPlumage } from './sanderling-plumage.js'
import { todyModel, poseTody } from './tody-model.js'
import { todySites, todySights } from './tody-sites.js'
import { todyPair } from './tody-pair.js'
import { todyCalls } from './tody-calls.js'

const tick = 1 / 60

export function createTodies(world, u, env, habitat, swash) {
  const crossesLeaf = todySights(env, u)
  const sites = todySites(env, u, crossesLeaf)
  const pair = todyPair(sites, { ...habitat, crossesLeaf }, (x, z, t) => swash.level(x, z, t))
  const { birds } = pair
  const calls = todyCalls(birds)
  const group = new Group()
  const body = sanderlingPlumage(u, false, true)
  const wing = sanderlingPlumage(u, true, true)
  const rigs = birds.map(b => todyModel(group, body, b))
  const batches = birdBatches(world, rigs, body, wing, 'Tody-flycatcher', [0, -0.024])
  const xs = sites.map(s => s.x), zs = sites.map(s => s.z)
  const left = Math.min(...xs) - 55, right = Math.max(...xs) + 55
  const near = Math.min(...zs) - 55, far = Math.max(...zs) + 55
  let last = null
  function reset() {
    last = null
    batches.hide()
    calls.reset()
    for (const b of birds) b.active = false
  }
  function step(t, player, hour) {
    const { x, z } = player
    if (!birds.length || x < left || x > right || z < near || z > far) {
      if (last !== null) reset()
      return
    }
    if (last === null || t < last - 1e-7 || t - last > 1) {
      pair.reset(t)
      calls.reset(t)
      last = t - tick
    }
    if (last + tick > t + 1e-7) return
    while (last + tick <= t + 1e-7) {
      last += tick
      pair.step(last, tick, player, hour)
      calls.step(last, player, hour)
    }
    let visible = false
    for (const b of birds) {
      const rig = rigs[b.id]
      rig.root.visible = (b.x - x) ** 2 + (b.z - z) ** 2 < 34 ** 2
      if (!rig.root.visible) continue
      poseTody(rig, b, last)
      rig.root.updateMatrixWorld(true)
      visible = true
    }
    if (visible) batches.draw(birds)
    else batches.hide()
  }
  return {
    birds, step, reset, visible: (a, b, t) => !crossesLeaf(a, b, t),
    get active() { return last !== null },
  }
}
