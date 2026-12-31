// Send only the posed bones and neutral indexed mesh to Blender.
import { Group, MeshBasicMaterial } from 'three'
import { riverBirdModel } from '../../src/river-bird-model.js'

const group = new Group()
const material = new MeshBasicMaterial()
let take
if (process.argv[2] === 'seabirds') {
  const { pelicanModel } = await import('../../src/pelican-model.js')
  const { frigatebirdModel } = await import('../../src/frigatebird-model.js')
  take = { pelican: pelicanModel(group, material), frigatebird: frigatebirdModel(group, material) }
} else if (process.argv[2] === 'canopy') {
  const { canopyBirdModel } = await import('../../src/canopy-bird-model.js')
  const model = species => canopyBirdModel(group, material, { species, female: false })
  take = { tanager: model('tanager'), trogon: model('trogon') }
} else {
  const model = species => riverBirdModel(group, material, species)
  take = { kingfisher: model('kingfisher'), kiskadee: model('kiskadee') }
}
for (const [species, bird] of Object.entries(take)) {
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
