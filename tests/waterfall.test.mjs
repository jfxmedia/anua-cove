import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { seaHaze } from '../src/sea-haze.js'
import { creekRows, creekWater } from '../src/creek-water.js'
import { waterfall } from '../src/waterfall.js'
import { cascadeFlow, rate, columns, rows, lanes } from '../src/cascade.js'
import { land } from '../src/coast.js'
import { discharge, falls, flight, landing } from '../src/jungle-creek.js'
import { compile } from '../tools/gpu-shaders.mjs'

const still = () => falls.y
const ignore = () => {}
const surfaceIndices = 6 * lanes * rows * (columns - 1)

test('a continuous .82 m lip thins into accelerating parcels and shifting splash fans', () => {
  const flow = cascadeFlow()
  const cascade = waterfall(new Scene(), {}, flow)
  const { geometry } = cascade.mesh
  const { position, path } = geometry.attributes
  for (let i = 0; i <= rate; i++) flow.advance(i, still, ignore)
  cascade.step(1, falls, ignore, { burst: ignore })
  const lip = [], foot = []
  let splash = 0
  for (let i = 0; i < geometry.drawRange.count; i++) {
    const v = geometry.index.getX(i)
    const x = position.getX(v), y = position.getY(v), z = position.getZ(v)
    const progress = path.getY(v)
    assert.ok(Number.isFinite(x + y + z))
    if (progress >= 2) {
      splash = Math.max(splash, y - falls.y)
      continue
    }
    if (progress < .92) assert.ok(y >= land(x, z))
    if (progress === 0) {
      lip.push(z)
      assert(x >= falls.x && x - falls.x < .05)
      assert(Math.abs(y - falls.y - falls.drop) < 1e-5)
    } else if (progress < 1) {
      const age = 1 - path.getW(v)
      const p = flow.row(Math.round((1 - age) * rate))[Math.floor(v / (columns * (rows + 1))) * columns + v % columns]
      assert(Math.abs(y - (falls.y + falls.drop + p.vy * age - 4.905 * age * age)) < 1e-5)
    } else if (y < falls.y) foot.push(x)
  }
  assert.ok(Math.abs(Math.max(...lip) - Math.min(...lip) - falls.width) < 1e-5)
  assert.ok(Math.min(...foot) < landing && Math.max(...foot) > landing + .1)
  assert.ok(splash > .04 && splash < .26)
  const before = position.array.slice(0, 3 * (rows + 1) * columns)
  cascade.step(1 + .5 / rate, falls, ignore, { burst: ignore })
  assert.notDeepEqual(before, position.array.slice(0, before.length))
  cascade.step(1 + .5 / rate, falls, null)
  assert.equal(geometry.drawRange.count, surfaceIndices)
})

test('parcels transfer the spring discharge once and hit a raised surface sooner', () => {
  function run(seed, surface) {
    const flow = cascadeFlow(seed)
    let received = 0
    const contacts = []
    for (let i = 0; i <= 2 * rate; i++) {
      flow.advance(i, () => surface, (x, z, impulse) => {
        contacts.push([i, x, z])
        if (i > rate) received += impulse
      })
      const volume = flow.row(i).reduce((sum, p) => sum + p.volume, 0)
      assert.ok(Math.abs(volume * rate - discharge) < 1e-8)
      flow.advance(i, still, () => assert.fail('duplicate collision'))
    }
    const expected = discharge * Math.sqrt(2 * 9.81 * (falls.y + falls.drop - surface))
    assert.ok(Math.abs(received / expected - 1) < .025)
    return contacts
  }
  const a = run(191, falls.y), b = run(191, falls.y + .15)
  assert.notDeepEqual(a, run(981, falls.y))
  assert.ok(Math.abs(flight - .61) < .005)
  assert.ok(a.some(([i, x, z]) => b.some(([j, u, v]) => j < i && Math.hypot(u - x, v - z) < .003)))
})

test('an upstream disturbance arrives at the lip before changing the landing', () => {
  const a = cascadeFlow(17), b = cascadeFlow(17)
  const impactsA = [], impactsB = []
  for (let i = 0; i <= 100; i++) {
    a.advance(i, still, (...p) => impactsA.push(p))
    b.advance(i, still, (...p) => impactsB.push(p))
    if (i === 0) a.disturb(falls.x + .3, falls.z, 1)
    if (i === 7) assert.deepEqual(a.row(i), b.row(i))
    if (i === 24) assert.notDeepEqual(a.row(i), b.row(i))
    if (i === 45) assert.deepEqual(impactsA, impactsB)
  }
  assert.notDeepEqual(impactsA, impactsB)
})

test('irregular spray, air and light mist share impacts across frame rates and resets', () => {
  const flow = cascadeFlow()
  const cascade = waterfall(new Scene(), {}, flow)
  const record = (hz) => {
    const drops = [], mist = [], bubbles = []
    const haze = { burst: (...a) => mist.push(a) }
    const air = { burst: (...a) => bubbles.push(a) }
    const emit = drop => drops.push(drop)
    let tick = -1
    for (let i = 0; i <= hz; i++) {
      while (tick < Math.floor(i * rate / hz)) flow.advance(++tick, still, ignore)
      cascade.step(i / hz, falls, emit, haze, air)
    }
    const count = drops.length
    cascade.step(1, falls, emit, haze, air)
    cascade.step(2, { x: 0, z: 0 }, emit, haze, air)
    assert.equal(cascade.mesh.geometry.drawRange.count, 0)
    cascade.step(3, falls, null, haze, air)
    assert.equal(drops.length, count)
    return { drops, mist, bubbles }
  }
  const result = record(30)
  flow.reset()
  cascade.reset()
  assert.deepEqual(record(60), result)
  const { drops, mist, bubbles } = result
  assert(drops.some(d => d.vy < 0 && d.y > falls.y + .2))
  assert(drops.some(d => d.vy > 1 && d.y < falls.y + .06))
  assert(drops.every(d => d.fresh && d.r > 0 && d.r < .006))
  const batches = Array.from({ length: rate }, (_, i) => drops.filter(d => Math.ceil(d.t * rate) === i).length)
  assert(new Set(batches).size > 4)
  assert(mist.length > 0 && mist.length < bubbles.length && bubbles.length < drops.length)
  for (const [x, y, z, t] of [...mist, ...bubbles]) {
    assert(Math.abs(y - falls.y) < .02)
    assert(drops.some(d => d.x === x && d.z === z && d.t === t && d.vy > 0))
  }
})

test('the direct falls start shows aged spray and accepts wisps above the moving pool', () => {
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  const creek = creekWater({ image, userData: {} })
  const scene = new Scene()
  const params = { seaMist: { value: true }, eyeDepth: { value: -.3 } }
  const haze = seaHaze(scene, params, false)
  const sheet = waterfall(scene, params, creek.cascade)
  const drops = []
  const emit = (d) => drops.push(d)
  function step(t) {
    creek.advance(t, falls)
    sheet.step(t, falls, emit, haze)
    haze.step(t)
  }
  step(8.2)
  assert(drops.some(d => 8.2 - d.t > .08 && d.vy > 1))
  const initial = drops.length
  step(8.2)
  assert.equal(drops.length, initial)
  let mist = 0
  const { center, state } = haze.mesh.geometry.attributes
  for (let i = 1; i <= 180; i++) {
    step(8.2 + i / rate)
    if (!haze.mesh.visible) continue
    assert(haze.mesh.geometry.instanceCount <= 5)
    for (let j = 0; j < haze.mesh.geometry.instanceCount; j++) {
      const y = center.getY(j)
      assert(y > falls.y && y < falls.y + .6 && state.getX(j) <= .15)
      if (state.getX(j) > .035 && center.getW(j) > .17) {
        mist++
        break
      }
    }
  }
  assert(mist > 75 && haze.total > 3)
  params.seaMist.value = false
  step(11.22)
  assert(!haze.mesh.visible && haze.count === 0)
})

test('both waterfall layouts compile with sky, moving canopy shadows and opaque scene depth', () => {
  for (const params of [{}, { foamMap: {} }]) {
    const { material } = waterfall(new Scene(), params, cascadeFlow()).mesh
    const { defines, vertexShader: vert, fragmentShader: frag } = material
    const { textures } = compile({ defines, vert, frag })
    const maps = params.foamMap ? ['foamMap', 'chopMap'] : ['seaMaps']
    assert.deepEqual(textures.map(t => t.name),
      ['islandSky', 'twilightMap', 'shadowTex', 'movingTex', 'skyMap', 'grit', ...maps, 'depth'])
  }
})
