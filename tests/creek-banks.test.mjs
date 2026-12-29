import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { land } from '../src/coast.js'
import { creekPlants, creekStones } from '../src/creek-banks.js'
import { falls } from '../src/jungle-creek.js'

const meshes = {}, batches = [], objects = [], colliders = []
const loader = new GLTFLoader()
for (const name of ['tor', 'granite', 'shard', 'reef', 'pebble']) {
  for (const id of [name, name + '-lo']) {
    const bytes = await readFile('public/assets/' + id + '.glb')
    const { scene } = await loader.parseAsync(Uint8Array.from(bytes).buffer, '')
    const g = scene.children[0].geometry
    g.computeBoundingBox()
    const center = g.boundingBox.getCenter(new Vector3())
    const size = g.boundingBox.getSize(new Vector3())
    const scale = 1 / Math.max(size.x, size.z)
    g.translate(-center.x, -g.boundingBox.min.y, -center.z).scale(scale, scale, scale)
    meshes[id] = g
  }
}
const env = {
  meshes, colliders, material: id => id, batch: (...args) => batches.push(args),
  add(geometry) {
    const mesh = { geometry, userData: {} }
    objects.push(mesh)
    return mesh
  },
}
creekStones(env)

test('the scree meets the bed and the spring emerges from a fissure behind the open lip', () => {
  let blocks = 0, fragments = 0
  for (const [id, , x, y, z, sx, sy, sz, yaw] of batches) {
    if (x < falls.x - 3.3 || Math.abs(z - falls.z) > 2.85) continue
    if (sx >= .58) blocks++
    else fragments++
    const p = meshes[id].attributes.position
    const c = Math.cos(yaw), s = Math.sin(yaw)
    let buried = false, exposed = false
    for (let i = 0; i < p.count; i++) {
      const X = x + sx * p.getX(i) * c + sz * p.getZ(i) * s
      const Y = y + sy * p.getY(i)
      const Z = z + sz * p.getZ(i) * c - sx * p.getX(i) * s
      if (X <= falls.x && Y > falls.y) assert(Math.abs(Z - falls.z) > .6)
      if (buried && exposed) continue
      if (Y < land(X, Z)) buried = true
      else exposed = true
    }
    assert(buried && exposed, id + ' at ' + [x, z])
  }
  assert(blocks > 8 && fragments > 20)
  const source = falls.x + Math.min(...colliders.map(o =>
    o.shape.face(falls.x, falls.z, 1, 0, falls.y + falls.drop + .1)))
  assert(source > falls.x + 1 && source < falls.x + 1.6)
})

test('the trailing ferns anchor on exposed rock faces and leave the flow open', () => {
  creekPlants(env)
  const mesh = objects.find(o => o.name === 'Ferns in spring fractures')
  const { hinge, position } = mesh.geometry.attributes
  let previous, roots = 0
  for (let i = 0; i < position.count; i++) {
    assert(Math.abs(position.getZ(i) - falls.z) > .55)
    assert(position.getY(i) > falls.y)
    const x = hinge.getX(i), y = hinge.getY(i), z = hinge.getZ(i)
    if (previous === x) continue
    previous = x
    roots++
    const first = Math.min(...colliders.map(o => o.shape.face(12, z, 1, 0, y)))
    assert(Math.abs(12 + first - x) < .009)
  }
  assert(roots > 24)
})
