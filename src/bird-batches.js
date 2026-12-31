import * as T from 'three'

// Off-scene skeletons share a draw for every distinct sculpted part.
// ids index the complete group, even when individual species number
// their birds independently. Compact blinking eyelids on each upload.
export function birdBatches(world, rigs, body, wing, label, tones, bounds) {
  const parts = new Map()
  rigs.forEach((rig, id) => {
    rig.root.traverse((part) => {
      if (!part.isMesh) return
      if (!parts.has(part.geometry)) parts.set(part.geometry, [])
      parts.get(part.geometry).push({ part, id })
    })
  })
  const batches = []
  for (const [geometry, instances] of parts) {
    const material = geometry.attributes.foldedPosition ? wing : body
    const mesh = new T.InstancedMesh(geometry, material, instances.length)
    mesh.name = label + ' ' + instances[0].part.name
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(3 * instances.length), 3)
      .setUsage(T.DynamicDrawUsage)
    mesh.layers.enable(1)
    mesh.layers.enable(2)
    mesh.userData.moving = true
    if (bounds) mesh.boundingSphere = bounds
    mesh.visible = false
    world.add(mesh)
    batches.push({ mesh, instances, wing: material === wing })
  }
  function draw(birds) {
    for (const { mesh, instances, wing } of batches) {
      // WebGPU tracks tint and transforms as separate streams. A moving
      // head rarely changes its plumage. Compare the packed destination
      // after compaction so hiding a bird cannot swap colours with a peer.
      const tint = mesh.instanceColor.array
      let changed = false
      let count = 0
      for (const { part, id } of instances) {
        if (!part.visible || !rigs[id].root.visible) continue
        mesh.setMatrixAt(count, part.matrixWorld)
        const j = count * 3
        const spread = wing ? Math.fround(part.userData.spread ?? 0) : 0
        const tone = Math.fround(tones[id]), wet = Math.fround(birds[id].wet)
        if (tint[j] !== spread || tint[j + 1] !== tone || tint[j + 2] !== wet) {
          mesh.instanceColor.setXYZ(count, spread, tone, wet)
          changed = true
        }
        count++
      }
      mesh.count = count
      mesh.visible = count > 0
      if (!count) continue
      if (!bounds) mesh.computeBoundingSphere()
      mesh.instanceMatrix.needsUpdate = true
      if (changed) mesh.instanceColor.needsUpdate = true
    }
  }
  function hide() {
    for (const { mesh } of batches) mesh.visible = false
  }
  return { draw, hide }
}
