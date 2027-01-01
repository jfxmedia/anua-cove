import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { Vector3 } from 'three'
import { atmosphere } from '../src/atmosphere.js'
import { cloudTransmission } from '../src/clouds.js'
import { groundLoad, leafLoad, rainFront, replayWeather, showerAt, stormCloud, visitWeather } from '../src/rain-cycle.js'
import { showerField, leanX, leanZ, rainBeam } from '../src/shower-field.js'

afterEach(replayWeather)

test('the leading edge crosses the sea, beach and inland sites in order and leaves a draining wake', () => {
  const { dx, dz } = rainFront(241)
  const along = metres => [metres * dx, metres * dz]
  const offshore = along(-590), beach = along(0), inland = along(140)
  for (const [i, point] of [offshore, beach, inland].entries()) {
    const t = [241, 300, 314][i]
    assert.equal(showerAt(t, ...point), 1)
    assert.equal(rainBeam(showerAt(t, ...point)), 0)
    assert.equal(rainBeam(showerAt(t, -220 * dz, 220 * dx)), 1)
    assert.equal(groundLoad(t, -220 * dz, 220 * dx), 0)
    assert(groundLoad(t + 45, ...point) > leafLoad(t + 45, ...point))
    assert.equal(showerAt(t + 45, ...point), 0)
  }
  assert.equal(showerAt(241, ...beach) + groundLoad(241, ...beach), 0)
  assert(showerAt(278, ...beach) > 0 && showerAt(278, ...inland) === 0)
  assert(showerAt(340, ...beach) === 0 && showerAt(340, ...inland) > 0)
})

test('storm curve is uploaded once and follows the same clock and track as the CPU', () => {
  for (const [visit, start] of [[visitWeather(9), 64], [visitWeather(1, 'approach'), 241]]) {
    const { update, track, cell, curve, tower } = showerField()
    visit(start, 18)
    update(start)
    const front = rainFront(start), version = curve.version
    assert(front && cell.w > 0)
    const { dx, dz, speed, width } = front
    assert(Math.abs(Math.hypot(track.x, track.y) * Math.abs(track.z) * width - 1) < 1e-12)
    assert.equal(tower.x, cell.x + leanX)
    assert.equal(tower.y, cell.y + leanZ)
    const x = cell.x, z = cell.y
    for (const t of [start, start + 2.5, start + .25, start + 25]) {
      visit(t, 18)
      update(t)
      assert.equal(curve.version, version)
      assert(Math.abs(cell.x - x - (t - start) * dx * speed) < 1e-9)
      assert(Math.abs(cell.y - z - (t - start) * dz * speed) < 1e-9)
      for (let i = 0; i < 1441; i += 11) {
        const distance = speed * (track.w - 180 - .25 * i)
        for (const [j, measure] of [showerAt, leafLoad, groundLoad, stormCloud].entries()) {
          const actual = measure(t, dx * distance, dz * distance)
          assert(Math.abs(curve.image.data[4*i+j] / 255 - actual) <= .5 / 255 + 1e-6)
        }
      }
    }
    visit(600, 12)
    update(600)
    assert.equal(track.w + cell.w + tower.w, 0)
    curve.dispose()
  }
})

test('an opaque parent follows the offshore shower while clear sun still reaches other columns', () => {
  const { u, clock } = atmosphere(0)
  const field = { body: u.cloudBody.value, edge: u.cloudEdge.value, lift: u.cloudLift.value,
    deck: u.cloudDeck.value, stormCell: u.stormCell.value }
  const up = new Vector3(0, 1, 0)
  for (const t of [241, 265, 300, 314]) {
    u.t.value = t
    clock(8.5)
    const { x, y } = u.rainCell.value
    const beam = cloudTransmission(field, up, null, x + leanX, y + leanZ)
    assert(beam < .01 && showerAt(t, x, y) > .99)
    assert([-720, 0, 720].some(z => cloudTransmission(field, up, null, 850, z) > .9))
    const tower = field.stormCell.clone()
    clock(8.5, { x: 120, y: 23, z: -83 })
    assert(Math.abs(field.stormCell.x + u.cloudOrigin.value.x - tower.x) < 1e-9)
    assert(Math.abs(field.stormCell.y + u.cloudOrigin.value.z - tower.y) < 1e-9)
  }
})
