import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { waterfall } from '../src/waterfall.js'
import { land } from '../src/coast.js'
import { creekAt, falls, landing } from '../src/jungle-creek.js'
import { compile } from '../tools/gpu-shaders.mjs'

test('waterfall leaves the lip on gravity arcs and hits open water ahead of the rock', () => {
  const { mesh } = waterfall(new Scene(), {})
  const { position, path } = mesh.geometry.attributes
  const lip = [], foot = [], splash = []
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i)
    const progress = path.getY(i), age = path.getW(i)
    assert(y >= land(x, z))
    if (progress === 0) {
      lip.push(z)
      assert(x >= falls.x && x - falls.x < 0.05)
      assert(Math.abs(y - falls.y - falls.drop) < 1e-5)
    } else if (progress < 1) {
      assert(Math.abs(y - (falls.y + falls.drop - 4.905 * age * age)) < 1e-5)
    } else if (progress === 1) {
      foot.push(x)
      assert(y < falls.y && creekAt(x, z).depth > 0.25)
      assert(Math.abs(x - landing) < 0.26)
    } else splash.push(y - falls.y)
  }
  assert(Math.abs(Math.max(...lip) - Math.min(...lip) - falls.width) < 1e-5)
  assert(Math.max(...foot) - Math.min(...foot) > 0.15)
  assert(Math.max(...splash) > 0.09 && Math.max(...splash) < 0.24)
})

test('spray, submerged air and light mist share the impact clock across frame rates and resets', () => {
  const cascade = waterfall(new Scene(), {})
  const record = (hz) => {
    const drops = [], mist = [], bubbles = []
    const haze = { burst: (...a) => mist.push(a) }
    const air = { burst: (...a) => bubbles.push(a) }
    const emit = (drop) => drops.push(drop)
    for (let i = 0; i <= hz; i++) cascade.step(i / hz, falls, emit, haze, air)
    const count = drops.length
    cascade.step(1, falls, emit, haze, air)
    cascade.step(2, { x: 0, z: 0 }, emit, haze, air)
    cascade.step(3, falls, null, haze, air)
    assert.equal(drops.length, count)
    return { drops, mist, bubbles }
  }
  const result = record(30)
  cascade.reset()
  assert.deepEqual(record(60), result)
  const { drops, mist, bubbles } = result
  assert(drops.some(d => d.vy < 0 && d.y > falls.y + 0.2))
  assert(drops.some(d => d.vy > 1 && d.y < falls.y + 0.06))
  assert(drops.every(d => d.fresh && d.r > 0 && d.r < 0.006))
  assert(mist.length > 0 && mist.length < bubbles.length && bubbles.length < drops.length)
  for (const [x, y, z, t] of [...mist, ...bubbles]) {
    assert.equal(y, falls.y)
    assert(drops.some(d => d.x === x && d.z === z && d.t === t && d.vy > 0))
  }
})

test('both waterfall layouts compile with moving canopy shadows and opaque scene depth', () => {
  for (const params of [{}, { foamMap: {} }]) {
    const { material } = waterfall(new Scene(), params).mesh
    const { defines, vertexShader: vert, fragmentShader: frag } = material
    const { textures } = compile({ defines, vert, frag })
    const maps = params.foamMap ? ['foamMap', 'chopMap'] : ['seaMaps']
    assert.deepEqual(textures.map(t => t.name), ['shadowTex', 'movingTex', 'grit', ...maps, 'depth'])
  }
})
