import assert from 'node:assert/strict'
import test from 'node:test'
import { textureRequirements } from '../gpu/texture-limits.js'
import { BrushField } from '../src/brush.js'
import { falls } from '../src/jungle-creek.js'
import { SprayFronds } from '../src/spray-fronds.js'
import { makeSurface } from '../src/surfaces.js'
import { compile } from '../tools/gpu-shaders.mjs'

test('only the first exposed tip catches a spray arc, rings back and drains at either cadence', () => {
  const brush = new BrushField()
  const spray = brush.spray = new SprayFronds(brush)
  const x = falls.x - 1.3, z = falls.z
  const leaf = (side, y) => {
    const id = brush.register(x + .22, y, z + side)
    spray.sample(id, x, y, z + side, .026)
    return spray.blades.get(id)
  }
  // The first tip is reached after the shared 14-tick event history.
  const first = leaf(.72, 1 + .36 * (2.4 - 4.905 * .36))
  const behind = leaf(.84, 1 + .42 * (2.4 - 4.905 * .42))
  const other = leaf(-.72, 1)
  const rain = brush.register(x, 1, z)
  brush.leafRain.setup([{ id: rain, length: .34, width: .095 }])
  spray.setup()
  brush.rotations.onUpdate()
  const event = { i: 0, t: 0, x, y: 1, z, vx: 0, vy: 2.4, vz: 2, r: .0038 }
  function replay(stride, blocked = false) {
    spray.reset()
    const samples = []
    const flow = { events: [event], landed: (_, age) => blocked && age >= .15 }
    for (let i = 0; i <= 360; i += stride) {
      flow.tick = i
      if (i > 14) flow.events.length = 0
      spray.step(flow)
      assert.equal(other.load + behind.load, 0)
      const frame = brush.data.slice(first.at, first.at + 4)
      spray.step(flow)
      assert.deepEqual(brush.data.slice(first.at, first.at + 4), frame)
      if (!(i % 2)) samples.push([frame[0], frame[2]])
    }
    assert.equal(spray.active.size, 0)
    assert.equal(spray.range.y, 0)
    return samples
  }
  const result = replay(1)
  assert.deepEqual(replay(2), result)
  assert(result.slice(0, 11).every(([shift, wet]) => !shift && !wet))
  assert(result.some(([shift, wet]) => shift > .006 && wet > .5))
  assert(result.some(([shift]) => shift < 0))
  assert(result[30][1] > result[60][1] && result[60][1] > 0)
  assert(!replay(2, true).some(([shift, wet]) => shift || wet))
  assert(!brush.leafRain.live(rain))
  assert.equal(brush.data[first.hinge.id * 4 + 3], 1)
  brush.dispose()
})

test('both foliage passes use the rotation texture for spring ferns and scanned leaves', () => {
  for (const [id, flags] of [['epiphyte', ['LOCAL_COLOR', 'FLEX']], ['fern', ['SOFT']]]) {
    const m = makeSurface({ multisample: { value: false } }, { [id + '-n']: {} }, id,
      ['FOLIAGE', 'DOUBLE', ...flags])
    for (const f of [m, m.sunPass]) {
      const p = compile({ defines: f.defines, vert: f.vertexShader, frag: f.fragmentShader })
      assert(p.uniforms.some(u => u.name === 'spraySlots'))
      assert(p.slots * 16 <= (f === m ? 1024 : 768))
      assert(p.textures.some(t => t.name === 'rotations' && t.visibility === 1))
      assert.match(p.vertex, /sprayBend/)
      if (f === m) {
        assert(p.uniforms.some(u => u.name === 'fallSpray' && u.count === 3))
        assert(p.uniforms.some(u => u.name === 'showSurface'))
        assert(p.uniforms.some(u => u.name === 'foamAmount'))
        assert.match(p.fragment, /reflectedFall_/)
      } else assert(!p.uniforms.some(u => u.name === 'fallSpray'))
      const limits = textureRequirements([p])
      assert(limits.maxSampledTexturesPerShaderStage <= 16 && limits.maxSamplersPerShaderStage <= 16)
    }
  }
})
