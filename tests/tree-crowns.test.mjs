import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { treeVariant } from '../src/eastern-forest.js'
import { connectedParts } from '../src/fronds.js'
import { pachira } from '../src/pachira.js'
import { ramones } from '../src/ramon.js'

async function scan(id) {
  const bytes = await readFile('public/assets/' + id + '.glb')
  const glb = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
  return glb.scene.children[0].geometry
}

test('Pachira crown growth preserves wood sockets, blade dimensions and the scan layout', async () => {
  const wood = await scan('tree-lo')
  const base = pachira(await scan('leaves-lo'), wood, false)
  const meshes = { 'tree-lo': wood, 'leaves-lo': base }
  const at = (g, i) => new Vector3().fromBufferAttribute(g.attributes.position, i)
  for (const variant of [1, 2]) {
    const branches = meshes[treeVariant(meshes, 'tree', variant)]
    const leaves = meshes[treeVariant(meshes, 'leaves', variant)]
    const sockets = new Set(Array.from({ length: branches.attributes.position.count },
      (_, i) => at(branches, i).toArray().join(',')))
    assert.deepEqual(leaves.index.array, base.index.array)
    for (const name of ['uv', 'shade', 'breeze'])
      assert.deepEqual(leaves.attributes[name].array, base.attributes[name].array)
    let raised = 0, lowered = 0
    for (const spray of connectedParts(leaves)) {
      const root = spray[1], tip = spray[7]
      const socket = at(leaves, root)
      assert(sockets.has(socket.toArray().join(',')))
      for (const i of spray) {
        const difference = at(leaves, i).distanceTo(socket) - at(base, i).distanceTo(at(base, root))
        assert(Math.abs(difference) < 2e-7)
      }
      const delta = at(leaves, tip).y - socket.y - (at(base, tip).y - at(base, root).y)
      if (delta > 0.001) raised++
      if (delta < -0.001) lowered++
    }
    assert(variant === 1 ? lowered > 20 && !raised : raised > 20 && !lowered)
  }
})

test('Ramón branch sprays follow the ascending wood all the way into the crown', () => {
  const sprays = []
  let bark
  const env = {
    meshes: {}, colliders: [], material() {}, flush() {},
    add(g) { bark = g; return { userData: {} } },
    batch(name, material, x, y, z, sx, sy, sz, yaw, color, cast, reflect, pitch) {
      sprays.push({ socket: new Vector3(x, y, z), yaw, pitch })
    },
  }
  ramones(env, [{ x: 246, z: 42, h: 18.5, a: 1.1 }])
  const position = bark.attributes.position
  // Exclude the basal buttresses and trunk. The leader gets the first
  // spray, followed by one spray per branch in construction order.
  const limbs = connectedParts(bark).filter(p => p.length === 40 || p.length === 15)
  assert(limbs.length >= 32 && limbs.length <= 40)
  assert.equal(sprays.length, limbs.length + 1)
  for (const [index, part] of limbs.entries()) {
    const sides = part.length === 40 ? 7 : 4
    const center = ring => {
      const origin = part.length - ring * (sides + 1)
      const mean = new Vector3()
      for (let i = 0; i < sides; i++) mean.add(new Vector3().fromBufferAttribute(position, part[origin + i]))
      return mean.divideScalar(sides)
    }
    const tip = center(1), direction = tip.clone().sub(center(2))
    const { socket, yaw, pitch } = sprays[index + 1]
    assert(tip.distanceTo(socket) < 0.002)
    assert(direction.y > 0 && pitch > 0)
    assert(Math.cos(yaw + Math.atan2(direction.z, direction.x)) > 0.93)
  }
})
