import { swellTest as test } from './swell-fixture.mjs'
import assert from 'node:assert/strict'
import { Walker } from '../src/physics.js'
import { land } from '../src/coast.js'
import { tide, seaLevel, coefficients } from '../src/surf.js'
import { clearWave, longWave, manualWave, sendWave } from '../src/sets.js'
import { followCamera } from '../src/camera.js'
import { PerspectiveCamera, Vector4 } from 'three'

function go(dt) {
  let t = 0,
    steps = 0,
    impacts = 0
  const player = new Walker(
    [],
    () => impacts++,
    () => steps++,
  )
  const camera = new PerspectiveCamera(64, 1.8, 0.035, 425)
  const chase = followCamera(camera, { focus: { value: new Vector4() } })
  player.third = true
  player.yaw = 0
  const run = (seconds, forward = 1) => {
    for (let k = 0; k < Math.round(seconds / dt); k++) {
      t += dt
      player.move({ side: 0, forward }, dt, t)
      chase.update(player, t)
      assert(Number.isFinite(player.y + camera.position.y))
      assert(player.y >= land(player.x, player.z) + 0.475)
      assert(camera.position.y >= land(camera.position.x, camera.position.z) + 0.16)
    }
  }
  run(18)
  assert(player.swimming && player.z < -12 && player.y > 0)
  const stepCount = steps
  run(3, 0)
  assert(Math.abs(player.y - player.waterY - 0.22) < 0.12)
  assert(player.jump(t) && player.diving)
  player.pitch = -0.39
  run(3)
  assert(player.y < -0.8 && camera.position.y < -0.32)
  assert.equal(steps, stepCount)
  assert(player.jump(t) && !player.diving)
  run(3, 0)
  assert(player.y > player.waterY + 0.07 && camera.position.y > 0)
  assert(player.jump(t))
  run(6, 0)
  assert(!player.diving && player.y > 0)
  player.yaw = Math.PI
  run(15)
  assert(!player.swimming && steps > stepCount)
  assert(player.strokes > 0 && impacts > player.strokes && player.underTime > 3)
  return player
}
test('dry trail, float, steer a dive, surface, idle buoyancy, regain footing at both frame rates', () => {
  const a = go(1 / 60),
    b = go(1 / 30)
  assert(Math.abs(a.swam - b.swam) < 0.24)
})
test('outbound swimming enters a return current without reaching a mesh edge', () => {
  const p = new Walker([], () => {})
  p.yaw = 0
  p.move({ side: 0, forward: 1, fast: true }, 95, 95)
  assert(p.z < -33 && p.z > -45 && p.swimming)
  p.move({ side: 0, forward: 0 }, 5, 100)
  assert(p.z > -37)
})
test('ordinary water stays small and a player swell balances its drawdown', (ctx) => {
  ctx.after(clearWave)
  const coeff = coefficients(-2, -5),
    info = {}
  const upper = Array.from({ length: 4800 }, (_, i) => seaLevel(coeff, i / 60, info))
  assert(Math.max(...upper) > 0.1 && Math.max(...upper) < 0.17)
  assert(Math.min(...upper) < -0.07 && Math.min(...upper) > -0.15)
  assert(sendWave(17))
  const wave = manualWave(18)
  for (let i = 0; i <= 20; i++) {
    let area = 0
    for (let j = -510; j <= 510; j++) {
      area += longWave(wave.origin + j * 0.01, i / 20, 0.21, null, 0, wave) * 0.01
    }
    assert(Math.abs(area) < 0.00001)
  }
})
