import * as T from 'three'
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
  const parts = new Map(), group = new T.Group()
  const rigs = flock.birds.map(({ id }) => {
    const rig = sanderlingModel(group, body, id)
    rig.root.traverse((part) => {
      if (!part.isMesh) return
      if (!parts.has(part.geometry)) parts.set(part.geometry, [])
      parts.get(part.geometry).push({ part, id })
    })
    return rig
  })
  const batches = []
  for (const [geometry, instances] of parts) {
    const material = geometry.attributes.foldedPosition ? wing : body
    const mesh = new T.InstancedMesh(geometry, material, instances.length)
    mesh.name = 'Sanderling ' + instances[0].part.name
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(3 * instances.length), 3)
      .setUsage(T.DynamicDrawUsage)
    mesh.layers.enable(1)
    mesh.layers.enable(2)
    mesh.userData.moving = true
    // The whole feeding corridor plus the offshore arc of a flush.
    mesh.boundingSphere = new T.Sphere(new T.Vector3(-2.3, 0.65, 0.35), 6.1)
    mesh.visible = false
    world.add(mesh)
    batches.push({ mesh, instances })
  }
  const tones = [-0.04, 0.05, -0.086, 0.012, 0.074, -0.015]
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
    for (const { mesh, instances } of batches) {
      let count = 0
      for (const { part, id } of instances) {
        if (!part.visible) continue
        mesh.setMatrixAt(count, part.matrixWorld)
        mesh.instanceColor.setXYZ(count, part.userData.spread ?? 0, tones[id], flock.birds[id].wet)
        count++
      }
      mesh.count = count
      mesh.visible = count > 0
      if (!count) continue
      mesh.instanceMatrix.needsUpdate = true
      mesh.instanceColor.needsUpdate = true
    }
  }
  function hide() {
    for (const { mesh } of batches) mesh.visible = false
  }
  function reset() {
    flock.reset()
    hide()
  }
  return { step, reset, birds: flock.birds, shore }
}
