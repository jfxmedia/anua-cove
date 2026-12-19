import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as T from 'three'
import { atmosphere } from '../src/atmosphere.js'
import { sunShadows } from '../src/shadows.js'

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
      assert(u.fixedVP.value.equals(u.lightVP.value))
      assert.equal(maps.passes.moving, before.moving + 2)
    }
    maps.dispose()
  }
  u.twilightMap.value.dispose()
})
