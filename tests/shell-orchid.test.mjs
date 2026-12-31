import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { foliageBed } from '../src/botany.js'
import { land } from '../src/coast.js'
import { shellOrchid } from '../src/shell-orchid.js'

function trunk(x, z = 15) {
  return { x, z, y: land(x, z) - 0.6, h: 13 }
}

test('cockleshell orchids need damp bark and a real hit on the fork', () => {
  const miss = () => assert.fail('unsuitable host')
  assert.equal(shellOrchid({}, trunk(139, -30), miss, 0), undefined)
  assert.equal(shellOrchid({}, { ...trunk(139), h: 6 }, miss, 0), undefined)
  assert.equal(shellOrchid({}, trunk(139), () => undefined, 0), undefined)
})

test('orchid ribbons hang below the lip and share one bark hinge with the leaves', () => {
  const bed = foliageBed({ brush: { register: () => 1, sample() {} } })
  for (const [x, expected] of [[109, 0], [139, 3], [149, 2]]) {
    const root = new Vector3(x, 0, 15)
    const pick = (host, height) => {
      assert(height >= 2.6 && height <= 3.08)
      return root
    }
    let ribbons = 0, lips = 0, triangles = 0, axis
    const probe = {
      pivot(point, flex) {
        assert.equal(point, root)
        assert.equal(axis, undefined)
        return (axis = bed.pivot(point, flex))
      },
      leaf(...args) {
        const [start, plate, , length, , , , , options] = args
        const end = bed.leaf(...args)
        assert.equal(options.axis, axis)
        triangles += options.steps * (options.cols ?? 2) * 2
        if (plate === 'air' && end.y < start.y) {
          assert(length >= 0.026 && length <= 0.041)
          ribbons++
        }
        if (plate === 'air' && length < 0.02) {
          assert(end.y > start.y)
          lips++
        }
        return end
      },
    }
    assert.equal(shellOrchid(probe, trunk(x), pick, 0), expected)
    assert.equal(lips, expected)
    assert.equal(ribbons, expected * 5)
    assert(triangles > 0 && triangles <= 288)
  }
})
