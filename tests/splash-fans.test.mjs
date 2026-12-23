import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { impactSheets } from '../src/impact-sheets.js'
import { fanStrips, impactStrips, rockSheets, strips } from '../src/rock-sheets.js'

const rows = 15
function fixture(count) {
  const impacts = Array.from({ length: count }, (_, i) => ({
    x: (i - (count - 1) / 2) * 0.4,
    z: 0,
    floor: 0,
    top: 0.06,
    radius: 0.04,
  }))
  const shore = {
    w: 48,
    pages: 1,
    last: 0,
    rocks: { impacts },
    velocityX: new Float32Array(48 * 36),
    velocityZ: new Float32Array(48 * 36).fill(1.2),
    level: () => 0.05,
    bubbles() {},
    contact: { signal: new Uint8Array(4 * 48 * 36), splash() {} },
  }
  const sheets = rockSheets(shore)
  const scene = new Scene()
  const drawSheets = impactSheets(scene, {}, sheets)
  const [mesh] = scene.children
  const { position: pos, film } = mesh.geometry.attributes
  function draw(t, rising = true) {
    shore.last = t
    shore.contact.signal.fill(rising ? 180 : 128)
    sheets.step(t, { x: 0, z: 0 })
    drawSheets.step()
    return drawSheets.count
  }
  return { sheets, mesh, drawSheets, pos, film, draw }
}

test('only active rock impacts occupy the mesh and quiet water needs no upload', () => {
  const { drawSheets, mesh, draw, pos, film } = fixture(1)
  const { geometry } = mesh
  assert.equal(mesh.material, drawSheets.material)
  assert.equal(pos.count, impactStrips * 2 * rows)
  assert.equal(draw(0, false), 0)
  assert(!mesh.visible)
  assert.equal(geometry.drawRange.count, 0)
  assert.equal(pos.version + film.version, 0)
  assert.equal(draw(1), strips)
  assert.equal(draw(1.08), strips)
  assert(mesh.visible)
  assert.equal(geometry.drawRange.count, strips * (rows - 1) * 6)
  for (const a of [pos, film]) {
    assert.deepEqual(a.updateRanges, [{ start: 0, count: strips * 2 * rows * a.itemSize }])
    a.clearUpdateRanges()
  }
  const version = pos.version + film.version
  assert.equal(draw(1.6, false), 0)
  assert(!mesh.visible)
  assert.equal(pos.version + film.version, version)
  assert.equal(draw(2), strips)
  drawSheets.reset()
  assert(!mesh.visible)
  assert.equal(drawSheets.count, 0)
  assert.equal(geometry.drawRange.count, 0)
})

test('concurrent rock hits fill the attached sheet budget without relaunching rising sheets', () => {
  const { sheets, mesh, draw, pos, film } = fixture(16)
  draw(1)
  const first = sheets.fans.slice()
  assert.equal(draw(1.06), fanStrips)
  assert.equal(mesh.geometry.drawRange.count, fanStrips * (rows - 1) * 6)
  assert(mesh.geometry.drawRange.count < mesh.geometry.index.count)
  assert.equal(sheets.fans.length * strips, fanStrips)
  for (const [i, fan] of first.entries()) assert.equal(sheets.fans[i], fan)
  assert(pos.array.every(Number.isFinite) && film.array.every(Number.isFinite))
  assert.equal(film.getX(fanStrips * rows * 2 - 1), 1)
})
