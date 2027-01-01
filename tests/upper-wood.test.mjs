import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { textureRequirements } from '../gpu/texture-limits.js'
import { land } from '../src/coast.js'
import { indexObstacles, nearby } from '../src/collisions.js'
import { scenery } from '../src/geometry.js'
import { creekAt } from '../src/jungle-creek.js'
import { Walker } from '../src/physics.js'
import { deadfall } from '../src/upper-deadfall.js'
import { upperStones } from '../src/upper-stones.js'
import { wood } from '../src/upper-wood.js'
import { compile } from '../tools/gpu-shaders.mjs'

function reach(compact) {
  const scene = new Scene(), colliders = []
  const tex = { ficus: {}, 'ficus-n': {} }
  const env = scenery(scene, { multisample: { value: !compact } }, { meshes: {}, tex }, {}, colliders, compact)
  upperStones(env)
  deadfall(env)
  indexObstacles(colliders)
  return { colliders, mesh: scene.children.at(-1), other: env.material('ficus', ['WOOD', 'LOCAL_COLOR']) }
}

const { colliders, mesh, other } = reach(false)
const logs = colliders.filter(o => o.kind === 'wood')
const { position, normal, woodWater } = mesh.geometry.attributes

test('each lodged piece bears on gravel and limestone, and interrupts the surveyed waterline', () => {
  assert.equal(logs.length, wood.length)
  for (const [i, b] of wood.entries()) {
    const o = logs[i]
    let buried = false, wedged = false
    for (let j = 0; j < position.count; j++) {
      const x = position.getX(j), y = position.getY(j), z = position.getZ(j)
      if (Math.hypot(b.ax - x, b.az - z) < .33 && y < land(x, z) - .012) buried = true
      if (Math.hypot(b.bx - x, b.bz - z) < .29 &&
          nearby(colliders, x, z).some(r => r.kind === 'rock' && r.shape.height(x, z) > y)) wedged = true
    }
    assert(buried && wedged, 'lost one of the two supports at ' + b.ax)
    const dx = b.bx - b.ax, dz = b.bz - b.az, length = Math.hypot(dx, dz)
    for (const t of [.75, .82, .91]) {
      const x = b.ax + t * dx, z = b.az + t * dz
      const level = creekAt(x, z).level
      for (const sign of [-1, 1]) {
        const nx = -sign * dz / length, nz = sign * dx / length
        const r = .45 - o.shape.face(x - .45 * nx, z - .45 * nz, nx, nz, level)
        assert(Math.abs(r - b.r) < .25 * b.r)
      }
    }
  }
})

test('both profiles share the contact, the pressure shoulder and one tiled bark draw', () => {
  const phone = reach(true)
  assert(mesh.layers.isEnabled(1) && mesh.layers.isEnabled(2) && mesh.userData.surveyedWater)
  assert.deepEqual(phone.mesh.geometry.attributes.position.array, position.array)
  assert.deepEqual(phone.mesh.geometry.attributes.woodWater.array, woodWater.array)
  assert.deepEqual(phone.mesh.geometry.index.array, mesh.geometry.index.array)
  let moving = 0
  for (let j = 0; j < position.count; j++) {
    const p = creekAt(position.getX(j), position.getZ(j))
    assert(Math.hypot(normal.getX(j), normal.getY(j), normal.getZ(j)) > .99)
    assert(Math.abs(woodWater.getZ(j) - p.depth) < 1e-6)
    for (const scale of [.16, 1]) {
      const wetLine = woodWater.getX(j) + scale * woodWater.getY(j)
      assert(Math.abs(wetLine - (p.level + scale * p.lift)) < 2e-6)
    }
    const y = position.getY(j) - p.level
    if (y > .16 * p.lift && y < p.lift) moving++
  }
  assert(moving > 0)
  const build = m => compile({ defines: m.defines, vert: m.vertexShader, frag: m.fragmentShader })
  for (const m of [mesh.material, phone.mesh.material]) {
    const shader = build(m)
    assert(shader.attributes.includes('woodWater'))
    assert(shader.uniforms.some(u => u.name === 'creekScale'))
    const limits = textureRequirements([shader])
    assert(limits.maxSamplersPerShaderStage <= 16 && limits.maxSampledTexturesPerShaderStage <= 16)
  }
  assert(!build(other).attributes.includes('woodWater'))
  assert(!build(mesh.material.sunPass).attributes.includes('woodWater'))
})

test('a walker can step across a low fork or pass it in the open channel', () => {
  function walk(yaw) {
    const player = new Walker(colliders, () => {}, () => {}, (x, z) => creekAt(x, z).level)
    Object.assign(player, { x: 186.8, z: 44.68, yaw, y: land(186.8, 44.68) + 1.62 })
    let stepped = false
    for (let i = 1; i <= 120; i++) {
      player.move({ forward: 1, side: 0 }, 1 / 60, 8.2 + i / 60)
      if (player.support === logs[3]) stepped = true
      assert(!player.swimming)
    }
    assert(player.x < 184.5 && !player.support)
    return stepped
  }
  assert(walk(2.29))
  assert(!walk(1.94))
})
