import assert from 'node:assert/strict'
import test from 'node:test'
import { Quaternion, Scene, Vector2, Vector3, Vector4 } from 'three'
import { land } from '../src/coast.js'
import { leafDew } from '../src/dew.js'

function fixture(supply, wind = 0, x = 7, z = 18) {
  const weather = new Vector4(supply, 0, wind, 0)
  const floor = land(x, z)
  const tip = { x, y: floor + 1, z, floor, id: 1, wind: 0 }
  const hinge = { angle: new Vector3(), pivot: new Vector3(x, floor, z), rotation: new Quaternion() }
  const deposits = []
  const dew = leafDew(
    new Scene(), { forestWeather: { value: weather } }, { value: new Vector2(720, 360) },
    { hinges: [null, hinge] }, [tip], (x, z, radius) => deposits.push(radius),
  )
  const geo = dew.points.geometry
  return {
    ...dew, weather, deposits, hinge,
    radius: () => geo.drawRange.count ? geo.attributes.bead.getX(0) : 0,
  }
}

test('sheltered tips retain more dew than exposed tips under the same weather', () => {
  const bank = fixture(0.7, 1)
  const open = fixture(0.7, 1, 810, 97)
  const dry = fixture(0)
  for (const dew of [bank, open, dry]) dew.step(0, 8)
  assert(bank.radius() > open.radius() && open.radius() > 0)
  assert.equal(dry.radius(), 0)
  for (let i = 1; i <= 900; i++)
    for (const dew of [bank, open, dry]) dew.step(i / 30, 8)
  assert(bank.stats.released > open.stats.released)
  assert.equal(dry.stats.released, 0)
})

test('dry air shrinks attached beads, pause freezes them and rewind restores initial wetness', () => {
  const dew = fixture(1)
  dew.step(0, 18)
  const full = dew.radius()
  dew.weather.set(0, 0, 1, 0)
  dew.step(0, 18)
  assert.equal(dew.radius(), full)
  dew.step(1, 18)
  assert(dew.radius() > 0 && dew.radius() < full)
  dew.step(80, 18)
  assert.equal(dew.radius(), 0)
  dew.hinge.angle.x = 0.1
  dew.step(81, 18)
  assert.equal(dew.stats.shaken, 0)
  dew.weather.set(1, 0, 0, 0)
  dew.hinge.angle.x = 0
  dew.step(0, 18)
  assert.equal(dew.radius(), full)
})

test('a shaken bead keeps its release size through a dry change and lands once', () => {
  const dew = fixture(1)
  dew.step(0, 8)
  dew.hinge.angle.x = 0.1
  dew.step(1 / 60, 8)
  assert.equal(dew.stats.shaken, 1)
  assert.equal(dew.stats.falling, 1)
  const airborne = dew.radius()
  assert(airborne > 0)
  dew.weather.set(0, 0, 1, 0)
  dew.step(2 / 60, 8)
  assert.equal(dew.radius(), airborne)
  for (let i = 3; i <= 60; i++) dew.step(i / 60, 8)
  assert.equal(dew.stats.landed, 1)
  assert.equal(dew.deposits.length, 1)
  assert(Math.abs(dew.deposits[0] * 0.88 - airborne) < 1e-8)
})
