// Neutral joint hierarchy and model for a new private Blender take.
import { Scene, MeshBasicMaterial } from 'three'
import { sanderlingModel } from '../../src/sanderling-model.js'

const model = sanderlingModel(new Scene(), new MeshBasicMaterial(), 0)
const names = new Map([[model.root, 'Sanderling']])
for (const { s, shoulder, hand, fold } of model.wings) {
  fold(1)
  const side = s > 0 ? '.R' : '.L'
  names.set(shoulder, 'Shoulder' + side)
  names.set(hand, 'Hand' + side)
}
for (const { s, thigh, shin, foot } of model.legs) {
  const side = s > 0 ? '.R' : '.L'
  names.set(thigh, 'Thigh' + side)
  names.set(shin, 'Shin' + side)
  names.set(foot, 'Foot' + side)
}

function bind(o) {
  const part = {
    name: names.get(o) ?? (o.name || 'Pivot'),
    position: o.position.toArray(),
    children: o.children.filter(c => c.visible).map(bind),
  }
  if (o.isMesh) {
    const { attributes: { position }, index } = o.geometry
    part.vertices = Array.from(position.array)
    part.triangles = index ? Array.from(index.array) : Array.from({ length: position.count }, (_, i) => i)
  }
  return part
}
process.stdout.write(JSON.stringify(bind(model.root)))
