import assert from 'node:assert/strict'
import test from 'node:test'
import { Matrix4, Scene, Vector3 } from 'three'
import { motionTag } from '../gpu/motion-inputs.js'
import { land } from '../src/coast.js'
import { creekFish } from '../src/creek-fish.js'
import { creekAt } from '../src/jungle-creek.js'
import { Spring } from '../src/spring.js'
import { compile } from '../tools/gpu-shaders.mjs'

const visitor = { x: -4, z: 2 }
function setup() {
  const world = new Scene(), spring = new Spring()
  const creek = {
    lift: 0, boil: () => 0,
    level(x, z) { return creekAt(x, z).level + this.lift },
  }
  const swash = { spring, creek, level: spring.level.bind(spring) }
  const school = creekFish(world, {}, swash, { surface: land })
  school.advance(0, visitor)
  return { ...school, mesh: world.children[0], spring, creek }
}

test('three shoals swim in real channel sections, graze, and follow the live surface and current', () => {
  const { fish, advance, creek, spring } = setup()
  assert.equal(fish.length, 15)
  let grazing = false, near = false
  for (let i = 1; i <= 360; i++) {
    const t = i / 60
    creek.lift = 0.016 * Math.sin(4 * t)
    if (i === 180) spring.model.v.fill(0.28)
    advance(t, visitor)
    for (const b of fish) {
      assert(b.active)
      const top = b.z > 18 ? creek.level(b.x, b.z) : spring.level(b.x, b.z, t)
      assert(b.y >= land(b.x, b.z) + 0.02 && top - b.y >= 0.02)
      assert.equal(b.immersion, top - b.y)
      if (b.graze > 0.9 && b.pitch < -0.22 && b.y < land(b.x, b.z) + 0.05) grazing = true
      if (b.immersion <= 0.04) near = true
      if (i === 360 && b.z < 18) assert(b.flowZ > 0.27 && Math.sin(b.heading) < -0.7)
      for (const q of fish) if (b !== q) assert(Math.hypot(b.x - q.x, b.z - q.z) > 0.055)
    }
  }
  assert(grazing && near)
})

test('a strike, a splash and a wading player each trigger local escape', () => {
  const { fish, advance, disturb } = setup()
  const b = fish[0], first = b.immersion
  const king = { x: b.x + 0.04, y: b.y + 0.05, z: b.z, state: 'dive' }
  advance(1 / 60, visitor, [king])
  assert(b.alarm > 0.93 && b.immersion > first && b.vx < 0)
  assert(fish.slice(5).every(q => q.alarm === 0))
  const far = fish[10]
  for (let i = 2; i <= 12; i++) advance(i / 60, visitor)
  assert(fish.slice(1, 5).some(q => q.alarm > 0))
  assert.equal(far.alarm, 0)
  disturb(far.x, far.z, 0.9)
  assert.equal(far.alarm, 1)
  assert(fish.slice(5, 10).every(q => q.alarm === 0))
  advance(13 / 60, { x: fish[5].x - 0.12, z: fish[5].z })
  assert(fish[5].alarm > 0.9 && fish[5].vx > 0)
  for (let i = 14; i <= 120; i++) advance(i / 60, visitor)
  assert(fish.every(q => q.alarm === 0))
})

test('a raised bed blocks swimming, then the school refills the cleared bend', () => {
  const { spring, advance, fish } = setup()
  const bed = spring.model.bed.slice()
  spring.model.bed.fill(1)
  advance(1 / 60, visitor)
  assert(fish.slice(0, 10).every(b => !b.active))
  assert(fish.slice(10).every(b => b.active))
  spring.model.bed.set(bed)
  advance(0.5, visitor)
  assert(fish.every(b => b.active))
})

test('single moving batch keeps a caught fish at the bill until swallowed and respects pause and reset', () => {
  const { fish, advance, catchFish, draw, mesh, reset } = setup()
  draw(0)
  assert.equal(mesh.count, fish.length)
  assert(mesh.material.depthWrite && mesh.material.sunPass.depthWrite)
  assert.equal(mesh.material.vertexShader, mesh.material.sunPass.vertexShader)
  assert.equal(motionTag(mesh), 0)
  assert(mesh.geometry.index.count / 3 < 700)
  assert(mesh.instanceMatrix.array.every(Number.isFinite))
  assert(!mesh.layers.isEnabled(2))
  const start = mesh.instanceMatrix.array.slice()
  const victim = fish[0]
  assert(catchFish(victim.id) && !victim.active)
  assert(!catchFish(victim.id))
  const preyMatrix = new Matrix4().makeScale(0.5, 0.85, 1).setPosition(4, 1.5, 8)
  const bird = { catchId: victim.id, preyMatrix, x: 4, y: 1.5, z: 8 }
  draw(0, [bird])
  assert.equal(mesh.count, fish.length)
  assert(mesh.layers.isEnabled(2))
  const matrix = new Matrix4()
  mesh.getMatrixAt(0, matrix)
  assert.deepEqual(new Vector3().setFromMatrixPosition(matrix).toArray(), [4, 1.5, 8])
  assert(Math.abs(matrix.elements[0] - victim.length * 0.5) < 1e-7)
  for (let i = 1; i <= 42; i++) advance(i, visitor, [bird])
  assert(!victim.active)
  bird.catchId = null
  draw(42, [bird])
  assert.equal(mesh.count, fish.length - 1)
  advance(42, visitor, [bird])
  assert(!victim.active)
  advance(42.1, visitor, [bird])
  assert(victim.active)
  reset()
  assert(!mesh.visible)
  advance(0, visitor)
  draw(0)
  assert.deepEqual(mesh.instanceMatrix.array, start)
})

test('molly direct caustic and specular terms use the moving shadow in both compiled views', () => {
  const { mesh } = setup()
  const { defines, vertexShader: vert, fragmentShader: frag } = mesh.material
  const { textures, fragment, mirrorVariant } = compile({ defines: { ...defines, USE_INSTANCING: 1 }, vert, frag })
  assert(textures.some(t => t.name === 'causticMap'))
  assert(textures.some(t => t.name === 'movingTex'))
  assert(textures.some(t => t.name === 'shadowTex'))
  assert(mirrorVariant)
  const focus = fragment.match(/fn solarFocus[^\n]*\{([\s\S]*?)\n\}/)?.[1]
  assert(focus && focus.includes('textureSampleLevel'))
  assert.doesNotMatch(focus, /\b(?:dpdx|dpdy|fwidth|textureSample)\(/)
  assert.match(fragment, /let (\w+) = light;\s*if \(\1 > 0f\) \{[\s\S]*?solarFocus_[\s\S]*?light = \([^;]+\*/ )
})
