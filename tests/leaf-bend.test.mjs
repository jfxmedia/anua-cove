import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { textureRequirements } from '../gpu/texture-limits.js'
import { BrushField } from '../src/brush.js'
import { makeSurface } from '../src/surfaces.js'
import { compile } from '../tools/gpu-shaders.mjs'

test('impulses bend small blades most, twist the impacted edge and leave other blades at rest', () => {
  const brush = new BrushField(), rain = brush.leafRain
  const leaves = []
  for (let i = 0; i < 5; i++)
    leaves.push({ id: brush.register(0, 0, 0), length: .33, width: .1 })
  leaves[1].flip = -1
  leaves[2].length = 1.1
  leaves[2].width = .42
  rain.setup(leaves)
  assert.equal(rain.range.z, brush.rotations.image.width)
  rain.step(0)
  for (const id of [1, 2, 3, 4]) rain.hit(id, 6, 22, .85, id === 4 ? .1 : .8)
  rain.step(1 / 30)
  assert(rain.bend(1, 1) > rain.bend(3, 1))
  assert(rain.bend(1, 1) > rain.bend(4, 1))
  assert(rain.bend(1, 1, 1, .5) > rain.bend(1, 1, 0, .5))
  assert.equal(rain.bend(1, 1, 1, .5), rain.bend(2, 1, 0, .5))
  assert.equal(rain.bend(1, 0), 0)
  assert(!rain.live(5))
  let rebound = false
  rain.setLoad(2, .8)
  for (let i = 2; i <= 90; i++) {
    rain.beginFrame()
    rain.step(i / 30)
    rebound ||= rain.bend(1, 1) < 0
  }
  assert(rebound && !rain.live(1) && rain.live(2))
  assert(Math.abs(rain.bend(2, 1) - .8 * .031 * .33) < 1e-7)
  rain.setLoad(2, 0)
  for (let i = 91; i <= 180; i++) {
    rain.beginFrame()
    rain.step(i / 30)
  }
  assert.equal(rain.range.w, 0)
  assert.equal(rain.active.size, 0)
  assert(!rain.live(2))
  brush.dispose()
})

test('sparse impact slots share contact uploads and keep the last displayed pose through catch-up', () => {
  const brush = new BrushField(), rain = brush.leafRain
  const { rotations } = brush, side = rotations.image.width
  const far = 4 * side + 7
  for (let i = 0; i < far; i++) brush.register(0, 0, 0)
  rain.setup([far, 1].map(id => ({ id, length: .31, width: .09 })))
  assert.equal(rotations.image.height, side + 3)
  const data = rotations.image.data, lookup = side * side * 4
  assert.equal(data[lookup], 1)
  assert.equal(data[lookup + 1], 0)
  assert.equal(data[lookup + far - 1], 2)
  const at = 4 * (rain.range.z * side + 1)
  rotations.onUpdate()
  brush.sample(1, 0, 1, 0, .06)
  const hand = new Vector3(.03, 1, 0)
  brush.step([{ a: hand, b: hand, radius: .07 }], 0)
  assert.deepEqual(brush.activeHinges.toArray(), [1, 1])
  const rotation = data.slice(4, 8)
  rain.step(0)
  rain.hit(far, 6, 25, .1, .8)
  rain.setLoad(far, .6)
  rain.step(1 / 30)
  assert.deepEqual(data.slice(4, 8), rotation)
  assert.deepEqual(rotations.updateRanges.map(r => r.start), [4, at - 4])
  const [bend, twist] = data.slice(at, at + 2)
  assert(bend > 0 && twist < 0)
  assert(Math.abs(rain.bend(far, .7, .75, .5, .4) - .7 * (.017 * .4 + bend + .5 * twist)) < 1e-8)
  brush.step([], .05)
  assert.equal(rain.range.w, 1)
  brush.step([], .1)
  rain.step(2 / 30)
  rain.step(3 / 30)
  assert.equal(rain.range.w, 2)
  assert.equal(data[at + 2], bend)
  const oldTwist = Math.floor(data[at + 3] / 4096)
  assert(Math.abs(oldTwist / 1e5 - twist) <= .000005)
  assert.equal(data[at + 3] - 4096 * oldTwist, .6 * 4095)
  const stamp = rain.version
  brush.step([], .1)
  rain.step(.1)
  assert.equal(rain.version, stamp)
  brush.reset()
  assert(!rain.live(far))
  assert.equal(data[lookup + far - 1], 2)
  assert(data.slice(at, at + 4).every(x => !x))
  brush.dispose()
})

test('lit and sun passes read the same blade state from the existing rotation texture', () => {
  for (const flag of ['BLADE', 'STALK', 'MUSA']) {
    const id = flag === 'MUSA' ? 'musa' : 'blade'
    const m = makeSurface({ multisample: { value: false } }, { [id + '-n']: {} }, id,
      ['FOLIAGE', 'FLEX', 'DOUBLE', 'LOCAL_COLOR', flag])
    for (const f of [m, m.sunPass]) {
      const p = compile({ defines: f.defines, vert: f.vertexShader, frag: f.fragmentShader })
      assert(p.uniforms.some(u => u.name === 'rainSlots'))
      assert(p.textures.some(t => t.name === 'rotations' && t.visibility === 1))
      assert.match(p.vertex, /bladeWater/)
      assert.match(p.vertex, /rainImpulse/)
      const limits = textureRequirements([p])
      assert(limits.maxSampledTexturesPerShaderStage <= 16 && limits.maxSamplersPerShaderStage <= 16)
    }
  }
})
