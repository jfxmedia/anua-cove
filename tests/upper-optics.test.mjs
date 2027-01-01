import test from 'node:test'
import assert from 'node:assert/strict'
import { mirrorHeight } from '../src/reflection.js'
import { creekAt } from '../src/jungle-creek.js'
import { stationAt, upperAt } from '../src/upper-course.js'
import { upperGrid } from '../src/upper-water.js'

test('the mirror stays on the reach from dry banks and follows an uphill or downhill look', () => {
  const p = stationAt(196)
  for (const k of [-1, 1]) {
    const cross = k * (p.width + 1.65)
    const x = p.x - p.tz * cross, z = p.z + p.tx * cross
    const bank = upperAt(x, z)
    assert.ok(bank.bank > 1.6)
    assert.equal(mirrorHeight(x, z), bank.level)
    const look = { x: k * p.tx, y: 0, z: k * p.tz }
    const shift = k * (mirrorHeight(p.x, p.z, look) - p.level)
    assert.ok(shift > .1 && shift < .35)
    assert.equal(mirrorHeight(0, -5, look), 0)
  }
})

test('the water mesh carries the local grade, wet edge and rotating wakes at the deadfall', () => {
  const grid = upperGrid(2490, 2560)
  const { position, channel } = grid.attributes
  let spinning = 0, dry = 0, wet = 0
  for (let i = 0; i < position.count; i++) {
    const c = creekAt(position.getX(i), position.getZ(i))
    assert.ok(Math.abs(channel.getX(i) - c.tx * c.slope) < .0002)
    assert.ok(Math.abs(channel.getY(i) - c.tz * c.slope) < .0002)
    assert.ok(Math.abs(channel.getW(i) + c.bank) < .0002)
    assert.ok(Math.abs(channel.getZ(i) - c.swirl) < .004)
    if (Math.abs(channel.getZ(i)) > .2) spinning++
    if (channel.getW(i) < 0) dry++
    else wet++
  }
  assert.ok(spinning && dry && wet)
  grid.dispose()
})
