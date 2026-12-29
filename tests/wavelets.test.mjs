import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector2, Vector4 } from 'three'
import { falls, fallsView, landing, pool } from '../src/jungle-creek.js'
import { WakeInput } from '../src/wake-input.js'
import { waveletField } from '../src/wavelets.js'

function patch(ppm, read = () => {}) {
  const origin = new Vector2()
  const renderer = {
    getRenderTarget() {},
    setRenderTarget(target) {
      this.target = target
    },
    render(scene) {
      const u = scene.children[0].material.uniforms
      if (this.target !== field.resolved && u.emit.value) read(u.kicks.value.image.data)
    },
  }
  const field = waveletField(
    renderer,
    { rocks: { ppm }, contact: {} },
    { wavelets: {}, rippleOrigin: { value: origin }, wakeRegion: { value: new Vector4() } },
  )
  return { origin, field }
}

test('the source and landing stay inside the ripple grid from both waterfall approaches', () => {
  const { origin, field } = patch(24)
  field.advance(0, { x: 7, z: 0 })
  assert.deepEqual(origin.toArray(), [-16, -11])
  field.advance(1 / 60, { x: pool.x - pool.rx, z: pool.z })
  assert(landing - origin.x < 32 && falls.x + 1.6 - origin.x < 32)
  field.advance(2 / 60, { x: fallsView[0], z: fallsView[1] })
  for (const x of [pool.x - pool.rx, landing, falls.x + 1.6]) {
    assert(x - origin.x > 1.24 && origin.x + 32 - x > 1.24)
    field.disturb(x, falls.z, 0.25, true)
  }
  assert(pool.z - pool.rz - origin.y > 1.24)
  assert(origin.y + 14 - pool.z - pool.rz > 1.24)
  assert.equal(field.stats.drops, 3)
  field.dispose()
})

function balanced(data, stride) {
  let net = 0,
    raised = 0
  for (let i = 0; i < data.length; i += stride) {
    const change = data[i] - 128
    net += change
    raised += Math.max(0, change)
  }
  assert(raised > 0)
  assert.equal(net, 0)
  return raised
}

test('even sub-texel drop impacts conserve displaced volume on each pressure grid', () => {
  for (const ppm of [16, 24]) {
    let wide
    const { field } = patch(ppm, (data) => {
      wide = balanced(data, 1)
    })
    const player = { x: 0, z: 0, depth: 0, lift: 0 }
    field.advance(0, player)
    let tick = 0
    for (const [x, z] of [[0, 0], [0.5 / ppm, 0.5 / ppm], [0.014, 0.032]]) {
      let previous = 0
      for (const strength of [0.116, 0.55, 1]) {
        wide = 0
        field.disturb(x, z, strength, strength < 1)
        field.advance(++tick / 60, player)
        const near = balanced(field.wake.bytes, 4)
        assert(wide > 0 && wide + near > previous)
        previous = wide + near
      }
    }
    field.dispose()
  }
})

test('30 and 60 Hz poses load the same moving legs at each solver tick', () => {
  const replay = (interval) => {
    const field = new WakeInput()
    const pose = (i) => ({ x: 0, z: -i / 64, depth: 0.16, lift: 0, gaitDistance: i / 32 })
    field.follow(pose(0), 0)
    field.step(0)
    const frames = []
    for (let i = interval; i <= 6; i += interval) {
      field.follow(pose(i), i / 60)
      for (let k = i - interval + 1; k <= i; k++) {
        assert(field.step(k / 60))
        frames.push(field.bytes.slice())
      }
    }
    return frames
  }
  const single = replay(1)
  const paired = replay(2)
  for (let i = 0; i < single.length; i++) assert.deepEqual(single[i], paired[i])
})
