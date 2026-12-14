import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { drawSamples, settleGpu } from '../src/startup.js'
import { sunShadows } from '../src/shadows.js'
import { sceneryVisibility } from '../src/visibility.js'
import { openingFrames } from '../src/telemetry.js'

test('one primitive warms shared geometry and restores original ranges on failure', () => {
  const room = new T.Scene(),
    lens = new T.PerspectiveCamera()
  const g = new T.BoxGeometry()
  g.setDrawRange(6, 12)
  const a = new T.InstancedMesh(g, new T.MeshBasicMaterial(), 5)
  const b = new T.Mesh(g, a.material)
  const c = new T.Points()
  c.geometry.setDrawRange(0, 0)
  c.visible = false
  const d = new T.Mesh(new T.InstancedBufferGeometry(), a.material)
  d.geometry.instanceCount = 0
  const e = new T.Mesh(new T.PlaneGeometry(), a.material)
  e.layers.set(3)
  room.add(a, b, c, d, e)
  const rt = {}
  const render = {
    setRenderTarget(t) {
      assert.equal(t, rt)
    },
    render(scene, camera) {
      assert.equal(scene, room)
      assert.equal(camera, lens)
      assert.equal(c.visible, true)
      assert.equal(c.geometry.drawRange.count, 1)
      assert.equal(a.frustumCulled, false)
      assert.equal(a.count, 1)
      assert.deepEqual(b.geometry.drawRange, { start: 0, count: 3 })
      assert.equal(d.geometry.instanceCount, 1)
      assert.equal(e.geometry.drawRange.count, Infinity)
      throw new Error('interrupted')
    },
  }
  assert.throws(() => drawSamples(render, room, lens, rt), /interrupted/)
  assert.equal(a.count, 5)
  assert.equal(a.frustumCulled, true)
  assert.equal(c.visible, false)
  assert.equal(c.geometry.drawRange.count, 0)
  assert.equal(d.geometry.instanceCount, 0)
  assert.deepEqual(g.drawRange, { start: 6, count: 12 })
})

test('shadow preparation touches both caster sets, then restores the lit materials', () => {
  const world = new T.Scene()
  const meshes = [0, 1].map((flag) => {
    const m = new T.ShaderMaterial({ defines: { FOLIAGE: flag } })
    m.sunPass = new T.ShaderMaterial()
    const o = new T.Mesh(new T.BoxGeometry(), m)
    o.layers.enable(1)
    world.add(o)
    return [o, m]
  })
  const maps = sunShadows(world, { shadowTex: {}, movingTex: {}, texel: {} }, false)
  assert.throws(
    () =>
      maps.withCasters(() => {
        for (const [obj, m] of meshes) assert.equal(obj.material, m.sunPass)
        throw new Error('interrupted')
      }),
    /interrupted/,
  )
  for (const [obj, m] of meshes) assert.equal(obj.material, m)
  assert.deepEqual(maps.passes, { static: 0, moving: 0 })
  maps.dispose()
})

test('preparing every pass preserves tiled culling when the camera turns', () => {
  const g = new T.PlaneGeometry(12, 8, 64, 64)
  const world = new T.Scene()
  const o = new T.Mesh(g, new T.ShaderMaterial({ defines: { LOCAL_COLOR: 1 } }))
  o.layers.enable(2)
  world.add(o)
  const v = sceneryVisibility(world, new T.Vector3(0, 1, 0))
  v.prepareAll(2)
  const mirror = o.geometry
  v.prepareAll(0)
  const main = o.geometry
  assert.notEqual(mirror, main)
  const lens = new T.PerspectiveCamera(80, 1.6, 0.1, 30)
  lens.position.set(0, 0, 5)
  lens.lookAt(0, 0, 10)
  lens.updateMatrixWorld()
  v.prepare(lens, 0)
  assert.equal(o.visible, false)
  lens.lookAt(0, 0, 0)
  lens.updateMatrixWorld()
  for (const [layer, geometry] of [
    [0, main],
    [2, mirror],
  ]) {
    v.prepare(lens, layer)
    assert.equal(o.visible, true)
    assert.equal(o.geometry, geometry)
    assert.equal(o.geometry.drawRange.count, g.index.count)
  }
  v.dispose()
})

test('GPU readiness polls across frames, never blocks, and releases the fence', async () => {
  const fence = {}
  for (const outcome of ['ready', 'failed', 'lost', 'missing']) {
    const calls = []
    const gl = {
      SYNC_GPU_COMMANDS_COMPLETE: 1,
      TIMEOUT_EXPIRED: 2,
      CONDITION_SATISFIED: 3,
      WAIT_FAILED: 4,
      fenceSync(mode, options) {
        assert.deepEqual([mode, options], [1, 0])
        return outcome === 'missing' ? null : fence
      },
      deleteSync(f) {
        assert.equal(f, fence)
        calls.push('delete')
      },
      isContextLost() {
        return outcome === 'lost'
      },
      flush() {
        calls.push('flush')
      },
      clientWaitSync(f, flags, timeout) {
        assert.equal(f, fence)
        assert.equal(flags, 0)
        assert.equal(timeout, 0)
        calls.push('poll')
        if (calls.length === 3) return this.TIMEOUT_EXPIRED
        return outcome === 'failed' ? this.WAIT_FAILED : this.CONDITION_SATISFIED
      },
    }
    await settleGpu(gl, async () => calls.push('yield'))
    assert.deepEqual(
      calls,
      outcome === 'missing'
        ? []
        : outcome === 'lost'
          ? ['flush', 'yield', 'delete']
          : ['flush', 'yield', 'poll', 'yield', 'poll', 'delete'],
    )
  }
})

test('opening stats retain a brief hitch and stop after 15 seconds', () => {
  const stats = openingFrames()
  for (const ms of [0, NaN, Infinity, -5, 7, 50, 51, 508.2]) stats.add(ms)
  assert.equal(stats.complete, false)
  assert.match(stats.label(), /longest 508.2 ms · 2 over 50 ms/)
  for (let i = 0; i < 2000; i++) stats.add(8)
  assert.equal(stats.complete, true)
  stats.add(1500)
  assert.equal(stats.label(), 'Opening 15 s · longest 508.2 ms · 2 over 50 ms')
})
