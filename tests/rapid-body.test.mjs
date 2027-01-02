import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Walker } from '../src/physics.js'
import { traveler } from '../src/traveler.js'
import { WakeInput } from '../src/wake-input.js'
import { waveletField } from '../src/wavelets.js'
import { stationAt } from '../src/upper-course.js'
import { creekAt } from '../src/jungle-creek.js'

function fixture(s = 42, n = 160) {
  const { x, z, level } = stationAt(s)
  const p = { x, z, depth: .15, lift: 0, currentX: -.86, currentZ: 0 }
  const shin = { from: { name: 'KneeL' }, radius: .073,
    a: { x, y: level + .34, z }, b: { x, y: level - .048, z } }
  const field = new WakeInput(n)
  function tick(i, start = 8) {
    const t = start + i / 60
    field.follow(p, t, () => [shin])
    field.step(t)
  }
  return { field, p, shin, tick }
}

test('a planted shin raises water upstream, splits it and reunites the flow in the lee', () => {
  for (const n of [112, 160]) {
    const { field, p, tick } = fixture(42, n)
    tick(0)
    tick(1)
    assert.ok(field.active)
    const site = creekAt(p.x, p.z)
    const speed = Math.hypot(site.vx, site.vz)
    const fx = -site.vx / speed, fz = -site.vz / speed
    let bow = 0, lee = 0, open = 0, close = 0, bubbles = 0
    for (let j = field.top; j < field.bottom; j++) {
      for (let i = field.left; i < field.right; i++) {
        const x = (i + .5 + field.x) / field.ppm - p.x
        const z = (j + .5 + field.z) / field.ppm - p.z
        const a = 4 * (j * n + i), b = field.bytes
        const side = (z * fx - x * fz) * ((b[a+2] - 128) * fx - (b[a+1] - 128) * fz)
        if (x * fx + z * fz > 0) {
          bow += b[a] - 128
          open += side
        } else {
          lee += b[a] - 128
          close += side
        }
        bubbles += b[a+3]
      }
    }
    assert.ok(bow > 10 && lee < -10 && open > 0 && close < 0 && bubbles > 0)
    assert.equal(bow + lee, 0)
  }
})

test('a leg moving with the local jet, lifted foot and dry shore generate no artificial bow', () => {
  const { p, shin, field, tick } = fixture()
  const { vx, vz } = creekAt(p.x, p.z)
  for (const a of [shin.a, shin.b]) {
    a.x -= vx / 60
    a.z -= vz / 60
  }
  tick(0)
  shin.a.x = shin.b.x = p.x
  shin.a.z = shin.b.z = p.z
  tick(1)
  assert.ok(!field.active)
  shin.b.y += .35
  tick(2)
  assert.ok(!field.active)
  p.x = 0
  p.z = 2
  p.depth = 0
  field.follow(p, 9, () => assert.fail('off-stream rig requested'))
  assert.ok(!field.step(9))
})

test('slow frames put intervening loads where the ankle actually crossed', () => {
  const fast = fixture(), slow = fixture()
  fast.tick(0)
  slow.tick(0)
  for (let i = 1; i <= 3; i++) {
    fast.shin.a.x = fast.shin.b.x = fast.p.x + .035 * i
    fast.tick(i)
  }
  slow.shin.a.x = slow.shin.b.x = slow.p.x + .105
  slow.field.follow(slow.p, 8 + 3 / 60, () => [slow.shin])
  for (let i = 1; i <= 3; i++) slow.field.step(8 + i / 60)
  assert.deepEqual(slow.field.bytes, fast.field.bytes)
  assert.ok(Math.abs(slow.field.pose.legs[0].distance - fast.field.pose.legs[0].distance) < 1e-9)
})

test('one planted leg sheds finite alternating eddies; the old trail dies after exit', () => {
  const { field, shin, tick } = fixture()
  for (let i = 0; i <= 60; i++) tick(i)
  assert.ok(field.eddies.length >= 2)
  assert.equal(field.eddies[0].side, -field.eddies[1].side)
  shin.b.y += .4
  tick(61)
  assert.ok(field.active && field.eddies.length > 0)
  for (let i = 62; i <= 330; i++) tick(i)
  assert.equal(field.eddies.length, 0)
  assert.ok(!field.active)
  assert.deepEqual(field.bytes, field.empty)
})

test('the actual traveler drives both mobile and desktop wake sources, never a remote observer', async () => {
  const bytes = await readFile('public/assets/traveler.glb')
  const model = (await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')).scene
  const at = stationAt(180)
  const renderer = { getRenderTarget() {}, setRenderTarget() {}, render() {} }
  for (const ppm of [16, 24]) {
    const rig = traveler(new T.Scene(), { material: () => new T.MeshBasicMaterial() },
      { traveler: model }, { soles: { value: new T.Vector4() } })
    const p = new Walker([], () => {}, () => {}, (x, z) => creekAt(x, z)?.level ?? -10)
    p.relocate([at.x, at.z, 0, 0])
    const creek = { contactPose: rig.contactPose }
    const u = { wavelets: {}, rippleOrigin: { value: new T.Vector2() }, wakeRegion: { value: new T.Vector4() } }
    const field = waveletField(renderer, { rocks: { ppm }, contact: {}, creek }, u)
    for (let i = 0; i < 30; i++) {
      const t = 8 + i / 30
      p.move({ forward: 0, side: 0 }, 1 / 30, t)
      field.advance(t, p, { x: 0, z: 0 })
      rig.update(p, t, ppm === 24)
    }
    const legs = field.wake.pose.legs
    assert.equal(legs.length, 2)
    assert.ok(legs.every(leg => leg.distance > 0))
    assert.ok(field.wake.eddies.length > 0 && field.wake.active)
    creek.contactPose = () => assert.fail('observer requested body contacts')
    field.advance(10, { x: 0, z: 0, depth: 0, lift: 0 }, p)
    assert.ok(!field.wake.active)
    field.dispose()
  }
})
