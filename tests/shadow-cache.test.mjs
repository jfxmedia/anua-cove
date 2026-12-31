import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as T from 'three'
import { atmosphere } from '../src/atmosphere.js'
import { land } from '../src/coast.js'
import { sunShadows, fixedBias, movingBias } from '../src/shadows.js'

test('a diagonal run reuses fixed shadows until one light-space guard is crossed', () => {
  const { u, clock } = atmosphere(null)
  clock(9.7)
  const sun = u.sun.value
  const right = new T.Vector3(sun.z, 0, -sun.x).normalize()
  const up = new T.Vector3().crossVectors(sun, right)
  const start = new T.Vector3(242, 24, 109)
  const renderer = { setRenderTarget() {}, render() {} }
  const visibility = { prepare() {} }
  for (const compact of [true, false]) {
    const maps = sunShadows(new T.Scene(), u, compact)
    const draw = (position) => maps.render(renderer, 9.7, visibility, position)
    for (const axis of [right, up, sun]) {
      maps.reset()
      draw(start)
      const stamp = u.fixedVP.value.clone()
      const before = { ...maps.passes }
      const inside = start.clone().addScaledVector(right, 1.4).addScaledVector(up, -1.4)
      inside.addScaledVector(sun, 1.4)
      draw(inside)
      assert(inside.distanceTo(start) > 2)
      assert(u.fixedVP.value.equals(stamp))
      assert(!u.lightVP.value.equals(stamp))
      assert.equal(maps.passes.static, before.static)
      draw(start.clone().addScaledVector(axis, axis === up ? -1.6 : 1.6))
      assert.equal(maps.passes.static, before.static + 1)
      // The fixed map reaches farther toward the sun. Its orientation,
      // texel alignment and back plane still have to match the moving map.
      const a = inside.clone().applyMatrix4(u.fixedVP.value)
      const b = inside.clone().applyMatrix4(u.lightVP.value)
      assert(Math.hypot(a.x - b.x, a.y - b.y) < 1e-10)
      assert(Math.abs((1 - a.z) / fixedBias - (1 - b.z) / movingBias) < 1e-8)
      assert.equal(maps.passes.moving, before.moving + 2)
    }
    maps.dispose()
  }
  u.twilightMap.value.dispose()
})

test('sun rays from mist intersect nearby and distant terrain inside the fixed shadow volume', () => {
  const { u, clock } = atmosphere(null)
  const maps = sunShadows(new T.Scene(), u, false)
  const renderer = { setRenderTarget() {}, render() {} }
  const visibility = { prepare() {} }
  // Survey points at the player's eye height. The last three ridges
  // were upstream of the original 42.6 m near plane.
  for (const [x, z, hour, distance] of [
    [416, 172, 8.5, 28], [482, 82, 17.5, 15],
    [362, 214, 8.5, 116], [290, 190, 7.2, 145], [2, 40, 6.5, 512],
  ]) {
    clock(hour)
    const eye = new T.Vector3(x, land(x, z) + 1.62, z)
    const hit = eye.clone().addScaledVector(u.sun.value, distance)
    assert(land(hit.x, hit.z) > hit.y + 1)
    maps.render(renderer, hour, visibility, eye)
    const receiver = eye.clone().applyMatrix4(u.fixedVP.value)
    const caster = hit.clone().applyMatrix4(u.fixedVP.value)
    assert(Math.hypot(caster.x - receiver.x, caster.y - receiver.y) < 1e-8)
    assert(caster.z > -1 && caster.z < receiver.z && receiver.z < 1)
    assert.equal(hit.applyMatrix4(u.lightVP.value).z < -1, distance > 43)
  }
  maps.dispose()
  u.twilightMap.value.dispose()
})
