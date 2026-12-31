// Send only the posed bones and neutral indexed mesh to Blender.
import { Group, MeshBasicMaterial } from 'three'
import { riverBirdModel } from '../../src/river-bird-model.js'

const group = new Group()
const forest = process.argv[2] === 'canopy'
const { canopyBirdModel } = forest ? await import('../../src/canopy-bird-model.js') : {}
for (const species of forest ? ['tanager', 'trogon'] : ['kingfisher', 'kiskadee']) {
  const material = new MeshBasicMaterial()
  const bird = forest ? canopyBirdModel(group, material, { species, female: false })
    : riverBirdModel(group, material, species)
  bird.root.name = species
  bird.head.name = 'Skull'
  bird.body.name = 'Body'
  bird.neck.name = 'Neck'
  bird.jaw.name = 'Jaw'
  bird.bill.name = 'Prey'
  bird.tail.name = 'Steering'
  for (const { s, shoulder, hand } of bird.wings) {
    const side = s > 0 ? '.R' : '.L'
    shoulder.name = 'Shoulder' + side
    hand.name = 'Hand' + side
  }
  for (const { s, shin, foot } of bird.legs) {
    shin.position.set(foot.position.x, 0, 0)
    shin.name = 'Shin' + (s > 0 ? '.R' : '.L')
    foot.name = 'Foot' + (s > 0 ? '.R' : '.L')
  }
}

function bind(node) {
  const pose = { name: node.name, position: node.position.toArray(), children: node.children.filter(c => c.visible).map(bind) }
  if (node.isMesh) {
    pose.vertices = Array.from(node.geometry.attributes.position.array)
    pose.indices = Array.from(node.geometry.index.array)
  }
  return pose
}
process.stdout.write(JSON.stringify(group.children.map(bind)))
