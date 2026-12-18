import assert from 'node:assert/strict'
import test from 'node:test'
import { BufferAttribute } from 'three'
import { crossingStrips, fanStrips, rockSheets, strips } from '../src/rock-sheets.js'

const hit = { x: 0, y: 0.05, z: 0, t: 1, power: 1, nx: 0.6, nz: 0.8, along: 0.25, wall: false }
const rows = 15
function fixture(impacts = []) {
  const shore = {
    w: 48,
    pages: 1,
    last: 1,
    rocks: { impacts },
    velocityX: new Float32Array(48 * 36),
    velocityZ: new Float32Array(48 * 36).fill(1.2),
    level: () => hit.y,
    bubbles() {},
    contact: { signal: new Uint8Array(4 * 48 * 36).fill(180), splash() {} },
  }
  const sheets = rockSheets(shore)
  const pos = new BufferAttribute(new Float32Array((fanStrips + crossingStrips) * 2 * rows * 3), 3)
  const film = pos.clone()
  const births = []
  function draw(t) {
    sheets.step(
      t,
      hit,
      () => {},
      (f) => births.push(f),
    )
    return sheets.write(pos, film, 0, rows)
  }
  return { sheets, pos, film, draw, births }
}

test('a crossing spreads in both directions and carries the shared current along the seam', () => {
  const { sheets, draw, pos, film, births } = fixture()
  sheets.crossing({ ...hit, wall: true })
  sheets.crossing({ ...hit, power: 0 })
  assert.equal(draw(1), 0)
  sheets.crossing(hit)
  const count = draw(1.08)
  assert(count > 0)
  assert.equal(births.length, 0)
  // The middle rib has no lateral offset. Compare its motion on each
  // side using the normal and tangent of an oblique meeting.
  for (const side of [-1, 1]) {
    const i = ((2 + side) * count * rows) / 2 + 10
    const x = pos.getX(i),
      z = pos.getZ(i)
    assert(side * (x * hit.nx + z * hit.nz) > 0.02)
    const drift = z * hit.nx - x * hit.nz
    assert(drift > 0.01 && drift <= 0.08 * hit.along)
    assert(pos.getY(i) > hit.y + 0.025)
    assert(film.getY(i) > 0 && film.getZ(i) > 1.5)
  }
  assert.equal(draw(1.31), 0)
  sheets.crossing({ ...hit, t: 2 })
  assert.equal(draw(2.05), count)
  sheets.reset()
  assert.equal(draw(2.05), 0)
})

test('a burst of crossings leaves the full rock fan budget and reports each rock birth once', () => {
  const sites = Array.from({ length: 16 }, (_, i) => ({
    x: (i - 8) * 0.4,
    z: 0,
    floor: 0,
    top: 0.06,
    radius: 0.04,
  }))
  const { sheets, draw, pos, film, births } = fixture(sites)
  for (let j = 0; j < 20; j++) sheets.crossing({ ...hit, x: j * 0.65 })
  draw(1)
  assert.equal(draw(1.06), fanStrips + crossingStrips)
  assert.deepEqual(births, sheets.fans)
  assert.equal(births.length * strips, fanStrips)
  assert(pos.array.every(Number.isFinite) && film.array.every(Number.isFinite))
  assert.equal(film.getX(film.count - 1), 1)
})
