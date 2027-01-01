import * as T from 'three'
import { contour, surface } from './sanderling-model.js'
import { canopyReach } from './canopy-bird-pose.js'

// A short stalk reaches from the wood to the neck of the fig. Keep
// that end fixed as the fruit fills, then leave it behind at harvest.
function figGeometry(stem) {
  const g = surface()
  if (stem) {
    contour(g, [[-0.035, 0, 0, 0], [0, 1.6, -1.6, 1.6], [1, 1.1, -1.1, 1.1]],
      6, c => [0.11 + 0.04 * c, 0.14 + 0.04 * c, 0.027], 0)
  } else {
    contour(g, [[-10, 0, 0, 0], [-8, 4, -4, 4], [-5, 7, -7, 7], [1, 9, -9, 9],
      [6, 8, -8, 8], [9, 4.6, -4, 4], [9.4, 1.8, -2, 2], [8.5, 0, 0, 0]],
    10, (c, z) => z < -7 ? [0.24, 0.14, 0.026] : z > 9 ? [0.048, 0.009, 0.012]
      : [0.31 + 0.085 * c, 0.033 + 0.023 * c, 0.047 + 0.014 * c], 0.028)
  }
  return g.finish()
}

// A striped abdomen between a pair of roof-folded, leaf-green forewings.
// Separate long antennae and bent rear legs still read at bill distance.
function katydid() {
  const g = surface()
  contour(g, [[-14, 0, 0, 0], [-11, 2, -2, 1], [2, 3, -3, 2], [7, 2.6, -2, 3],
    [10, 2, -1, 2.2], [11, 0, 0, 0]], 7, c => [0.085, 0.18 + 0.046 * c, 0.014])
  for (const s of [-1, 1]) {
    contour(g, [[-19, 0, 0, 0], [-10, 1, -2, 2], [1, 2, -1, 3], [6, 0, 1, 1]],
      5, c => [0.17, 0.32 + 0.08 * c, 0.032], 0.06,
      ([x, y, z]) => [s * (1.7 + x - 0.4 * y), y + 1.6, z])
    contour(g, [[3, 0, 0, 0], [1, 1, -1, 1], [-7, 0.8, 5, 7], [-12, 0.25, -5, -4],
      [-15, 0, -6, -6]], 5, () => [0.20, 0.18, 0.022], 0,
      ([x, y, z]) => [s * (3 + x - z * 0.3), y, z])
    contour(g, [[8, 0.33, 1, 1.6], [14, 0.25, 4, 4.4], [27, 0, 5, 5]],
      4, () => [0.075, 0.05, 0.013], 0, ([x, y, z]) => [s * (x + z * 0.24), y, z])
  }
  return g.finish()
}

export function canopyFood(world, body, crop, birds, rigs) {
  function batch(g, count, name) {
    const m = new T.InstancedMesh(g, body, count)
    m.name = name
    m.visible = false
    m.layers.enable(1)
    m.layers.enable(2)
    m.userData.moving = true
    m.instanceMatrix.setUsage(T.DynamicDrawUsage)
    m.instanceColor = new T.InstancedBufferAttribute(new Float32Array(3 * count), 3)
    world.add(m)
    return m
  }
  const stems = batch(figGeometry(true), crop.fruit.size, 'Fig stems')
  const figs = batch(figGeometry(false), crop.fruit.size + birds.length, 'Ripe figs')
  const insects = batch(katydid(), birds.length, 'Forest katydids')
  const parts = [stems, figs, insects]
  const pose = new T.Object3D(), reach = new T.Vector3(), up = new T.Vector3(0, 1, 0)
  function hide() {
    for (const part of parts) part.visible = false
  }
  function drawFigs(t, player) {
    for (const site of crop.fruit.keys()) {
      if (Math.hypot(site.x - player.x, site.z - player.z) > 29) continue
      canopyReach(site.species, 0, reach).applyAxisAngle(up, site.yaw)
      pose.position.copy(site)
      pose.rotation.set(Math.atan2(-reach.y, Math.hypot(reach.x, reach.z)), site.yaw, 0, 'YXZ')
      pose.scale.set(1, 1, 1000 * reach.length())
      pose.updateMatrix()
      stems.setMatrixAt(stems.count++, pose.matrix)
      const ripe = crop.ripeness(site, t)
      if (!ripe) continue
      pose.scale.setScalar(0.23 + 0.77 * ripe)
      pose.position.add(reach)
      pose.updateMatrix()
      figs.setMatrixAt(figs.count++, pose.matrix)
    }
  }
  function draw(t, player) {
    for (const part of parts) part.count = 0
    // Only the eastern trees bear modelled figs. Avoid traversing all
    // their stems from the western lowlands, including at the falls.
    if (birds[0].active || birds[2].active) drawFigs(t, player)
    for (const b of birds) {
      const rig = rigs[b.id]
      if (!rig.root.visible) continue
      if (b.carry) {
        const part = b.carry === 'fig' ? figs : insects
        const size = 1 - b.gulp
        pose.scale.setScalar(size)
        pose.position.set(0, -0.002, -0.027 * b.gulp)
        pose.rotation.set(0, Math.PI * 0.5 * size, 0)
        pose.updateMatrix()
        pose.matrix.premultiply(rig.bill.matrixWorld)
        part.setMatrixAt(part.count++, pose.matrix)
      } else if (b.insect) {
        pose.position.copy(b.insect)
        pose.rotation.set(0.17, 1.8 + 0.26 * Math.sin(12 * t), 0.24 * Math.sin(32 * t))
        pose.scale.setScalar(1)
        pose.updateMatrix()
        insects.setMatrixAt(insects.count++, pose.matrix)
      }
    }
    for (const part of parts) {
      part.visible = part.count > 0
      if (!part.visible) continue
      part.instanceMatrix.needsUpdate = true
      part.computeBoundingSphere()
    }
  }
  return { draw, hide }
}
