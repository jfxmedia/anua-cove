import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { cascadeFlow, rate, rows, strands } from '../src/cascade.js'
import { packCascade, unpackCascade } from '../src/cascade-packet.js'
import { cascadeSkin } from '../src/cascade-skin.js'
import { creekRows, creekWater } from '../src/creek-water.js'
import { discharge, falls, fallsView } from '../src/jungle-creek.js'
import { flowFraction } from '../src/rain-cycle.js'
import { waterfall } from '../src/waterfall.js'

const ignore = () => {}
const flat = () => falls.y
const atFalls = { x: fallsView[0], z: fallsView[1] }

function stored(flow) {
  let water = 0
  for (let j = 0; j < rows; j++)
    for (const p of flow.row(flow.tick - j)) if (p.stage < 3) water += p.volume
  for (const c of flow.film.channels) {
    water += c.pending
    for (const p of c.points) water += p.volume
  }
  return water
}

test('closing and reopening notches conserve the changing discharge without rescaling airborne water', () => {
  const flow = cascadeFlow()
  flow.enableFluid()
  for (const t of [103, 311]) {
    flow.advance(t * rate, flat, ignore)
    let previous = stored(flow)
    for (let i = t * rate + 1; i <= (t + 1) * rate; i++) {
      let arrivals = 0
      flow.advance(i, flat, (x, z, impulse, rough, air, mx, mz, volume) => {
        assert(impulse > 0 && volume > 0)
        arrivals += volume
      })
      const incoming = discharge * flowFraction(i / rate) / rate
      const next = stored(flow)
      assert(Math.abs(next - previous + arrivals - incoming) < 1e-9)
      previous = next
    }
  }
})

function setup() {
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  const updateRects = new Map()
  const water = creekWater({ image, userData: { updateRects } }, 413993)
  water.cascade.enableFluid()
  return { water, image, updateRects }
}

test('an upstream impulse takes longer to reach the lip in a weak current', () => {
  const a = cascadeFlow(), b = cascadeFlow()
  const start = 150 * rate
  for (let i = start; i <= start + 90; i++) {
    a.advance(i, flat, ignore)
    b.advance(i, flat, ignore)
    if (i === start) a.disturb(falls.x + .24, falls.z, 1)
    if (i === start + 24) assert.deepEqual(a.row(i), b.row(i))
    if (i === start + 90) assert.notDeepEqual(a.row(i), b.row(i))
  }
})

test('the falls start exposes rock between thin jets, reduces actual pool foam and recovers after rain', () => {
  const { water, updateRects } = setup()
  const flow = water.cascade
  const draw = waterfall(new Scene(), {}, flow)
  function visit(t) {
    for (let i = t * rate - 24; i <= t * rate; i += 2) water.advance(i / rate, atFalls)
    const source = flow.row(flow.tick)
    const active = source.filter(p => p.volume > 0)
    const volume = active.reduce((sum, p) => sum + p.volume, 0)
    assert(Math.abs(rate * volume - discharge * flowFraction(t)) < 1e-10)
    for (const p of source) if (!p.volume) assert(p.stage === 3 && !p.live && p.end < 0)
    draw.step(t, atFalls, ignore, { burst: ignore })
    const g = draw.mesh.geometry
    const { path, position } = g.attributes
    const lip = new Set()
    for (let i = 0; i < g.drawRange.count; i++) {
      const v = g.index.getX(i)
      if (path.getY(v) === 0 && position.getX(v) > falls.x + .02) lip.add(position.getZ(v))
    }
    const [patch] = updateRects.values()
    let foam = 0
    for (let i = 3; i < patch.source.length; i += 4) foam += patch.source[i]
    return { lanes: active.length, foam, lip: [...lip].sort((a, b) => a - b), count: g.drawRange.count }
  }
  const flood = visit(8), dry = visit(150)
  assert(dry.lanes > 1 && dry.lanes < strands / 2)
  assert(dry.lip.length > 0 && dry.lip.length < flood.lip.length * .65)
  assert(dry.lip.some((z, i) => z - dry.lip[i - 1] > .09), 'two flowing notches, not a shrunken full-width sheet')
  assert(dry.foam > 0 && dry.foam < flood.foam / 2)
  assert(dry.count < flood.count)
  const worker = cascadeSkin()
  worker.update(150, unpackCascade(packCascade(150, flow, true)), true)
  const local = draw.mesh.geometry
  assert.equal(worker.geometry.drawRange.count, dry.count)
  assert.deepEqual(worker.geometry.index.array.subarray(0, dry.count), local.index.array.subarray(0, dry.count))
  const restored = visit(355)
  assert.equal(restored.lanes, strands)
  assert.deepEqual(restored.lip, flood.lip)
  assert(restored.foam > dry.foam * 2)
})

test('rising runoff gives the same pool atlas and strikes on 30 and 60 Hz displays', () => {
  const a = setup(), b = setup()
  for (let i = 0; i <= 14; i++) {
    const t = 310 + i / rate
    a.water.advance(t, atFalls)
    if (i % 2 === 0) b.water.advance(t, atFalls)
  }
  assert.deepEqual(a.image.data, b.image.data)
  assert.deepEqual(a.water.cascade.strikes, b.water.cascade.strikes)
})
