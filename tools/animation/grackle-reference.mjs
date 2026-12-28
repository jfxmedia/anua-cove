// Private Blender input. Export the unposed model in island metres, including
// the actual wing pivots and a rigid rest mesh for each section.
import { Scene, Vector3 } from 'three'
import { grackleRig } from '../../src/grackle.js'

const { root } = grackleRig(new Scene(), {})
root.updateMatrixWorld(true)
const chains = ['Wing shoulder', 'Secondary feathers', 'Primary feathers']
const parts = []
const p = new Vector3()
root.traverse((o) => {
  if (!o.isMesh || !o.visible) return
  const { position } = o.geometry.attributes
  const pivot = o.parent.getWorldPosition(p).toArray()
  const joint = chains.indexOf(o.name)
  const vertices = []
  for (let i = 0; i < position.count; i++) {
    vertices.push(p.fromBufferAttribute(position, i).applyMatrix4(o.matrixWorld).toArray())
  }
  const triangles = Array.from(o.geometry.index.array)
  parts.push({ name: o.name, joint, pivot, vertices, triangles })
})
process.stdout.write(JSON.stringify(parts))
