import { stageDrop, stageFraction, stageSpeed } from '../src/upper-grade.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector2, Vector4 } from 'three'
import { readCurrent } from '../src/body-current.js'
import { land } from '../src/coast.js'
import { creekAt } from '../src/jungle-creek.js'
import { course, stationAt } from '../src/upper-course.js'
import { obstacles } from '../src/upper-obstacles.js'
import { wood } from '../src/upper-wood.js'
import { upperWakeChart } from '../src/upper-wake.js'
import { waveletField } from '../src/wavelets.js'

test('the narrow wake chart matches the bed, pressure head, velocities and solid masks', () => {
  const chart = upperWakeChart()
  const { width, height, data } = chart.image
  assert.equal(width, 256)
  assert.ok(height <= 640)
  function sample(x, z) {
    const i = Math.floor((x - 17) * 10), j = Math.floor((z - 16) * 10)
    const row = j - 2 * data[4 * i]
    if (row < 0 || row >= data[4 * i + 1]) return 0
    const k = 4 * (4 * (data[4 * i + 2] + data[4 * i + 3] * width) + 2 * row)
    assert.ok(k >= 0 && k < data.length)
    if (data[k + 2] === 255 || (data[k + 7] & 1)) return -1
    if (data[k + 2] === 0) return 0
    const X = 17 + (i + .5) / 10, Z = 16 + (j + .5) / 10
    const p = creekAt(X, Z)
    assert.ok(p && p.bank < 0)
    assert.ok(Math.abs((data[k] - 128) / 30 - p.vx) < .017)
    assert.ok(Math.abs((data[k + 1] - 128) / 30 - p.vz) < .017)
    for (const scale of [.16, .68, 1]) {
      const fall = data[k + 6] * stageFraction(scale) / 4000
      const cross = (data[k + 4] + data[k + 5] * 256) / 65535
      const ratio = stageSpeed(cross, fall, scale)
      assert.ok(Math.abs(ratio - stageSpeed(p.hydraulicDepth, stageDrop(p.level, scale), scale)) < .005)
      const column = data[k + 2] / 500 + scale * (data[k + 3] - 128) / 1400 - fall
      assert.ok(Math.abs(column - (p.level - stageDrop(p.level, scale) - land(X, Z) + scale * p.lift)) < .0015)
    }
    return 1
  }
  for (const b of obstacles) assert.equal(sample(b.x, b.z), -1)
  for (const b of wood) {
    // Check the wet trunk clear of the boulder that caught its end.
    const x = b.ax + .75 * (b.bx - b.ax), z = b.az + .75 * (b.bz - b.az)
    assert.equal(sample(x, z), -1)
    assert.equal(sample(b.ax, b.az), 0, 'dry root end')
  }
  let wet = 0
  for (const [i, p] of course.entries()) {
    if (i % 5 || p.x < 18) continue
    for (const r of [-1.3, -.63, 0, .63, 1.3]) {
      const mask = sample(p.x - p.tz * p.width * r, p.z + p.tx * p.width * r)
      if (Math.abs(r) > 1) assert.equal(mask, 0)
      else if (mask > 0) wet++
    }
  }
  assert.ok(wet > 850)
  chart.dispose()
})

test('a planted wader disturbs the moving reach on both wake grids without re-uploading the survey', () => {
  const p = stationAt(180)
  const seen = new Set(), scales = new Set()
  let version
  const renderer = {
    getRenderTarget() {},
    setRenderTarget() {},
    render(scene) {
      const u = scene.children[0].material.uniforms
      const tex = u.upperWake.value
      version ??= tex.version
      assert.equal(tex.version, version)
      seen.add(tex)
      scales.add(u.creekScale.value)
    },
  }
  for (const ppm of [16, 24]) {
    const player = { x: p.x, z: p.z, depth: p.depth, lift: 0, currentX: 0, currentZ: 0 }
    const u = { wavelets: {}, rippleOrigin: { value: new Vector2() }, wakeRegion: { value: new Vector4() } }
    const field = waveletField(renderer, { rocks: { ppm }, contact: {} }, u)
    field.advance(8, player)
    readCurrent(player, .1, 8 + 1 / 60)
    field.advance(8 + 1 / 60, player)
    assert.ok(field.wake.active && field.wake.pose.strength > 0)
    assert.equal(u.wakeRegion.value.w, 1)
    field.disturb(p.x, p.z, 1)
    field.advance(8 + 2 / 60, player)
    assert.equal(field.stats.impacts, 1)
    field.advance(200, { x: -4, z: 0, depth: 0, lift: 0 })
    assert.equal(u.wakeRegion.value.w, 0)
    assert.equal(field.wake.active, false)
    field.dispose()
  }
  assert.equal(seen.size, 2)
  assert.ok(scales.has(1) && scales.has(.16))
})
