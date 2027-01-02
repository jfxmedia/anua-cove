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
    assert.equal(mirrorHeight(x, z, null, .16), bank.level - .059)
    const look = { x: k * p.tx, y: 0, z: k * p.tz }
    const shift = k * (mirrorHeight(p.x, p.z, look) - p.level)
    assert.ok(shift > .1 && shift < .35)
    assert.equal(mirrorHeight(0, -5, look), 0)
  }
})

test('the water mesh carries the local grade, wet edge and rotating wakes at the deadfall', () => {
  const grid = upperGrid(2490, 2560)
  const { position, channel, section } = grid.attributes
  let spinning = 0, dry = 0, wet = 0
  for (let i = 0; i < position.count; i++) {
    const c = creekAt(position.getX(i), position.getZ(i))
    const corner = section.getW(i)
    assert.ok(Math.abs(corner - Math.floor(corner) - c.hydraulicDepth) < .0003)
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

test('mesh crests travel more metres in a second on the chute than in its pool', () => {
  const grid = upperGrid(580, 705)
  const { position, section } = grid.attributes
  let fast = 0, quiet = 0
  for (let i = 16 + 33; i < position.count; i += 33) {
    const x = position.getX(i), z = position.getZ(i)
    const dt = section.getZ(i) - section.getZ(i - 33)
    const ds = Math.hypot(x - position.getX(i - 33), z - position.getZ(i - 33))
    const p = upperAt(x, z)
    assert.ok(dt > 0)
    if (p.width > 1.32 && p.slope < .03) {
      assert.ok(ds / dt < .23)
      quiet++
    }
    if (p.slope > .35 && p.width < .62) {
      assert.ok(ds / dt > 1.2)
      fast++
    }
  }
  assert.ok(quiet > 5 && fast > 5)
  grid.dispose()
})
