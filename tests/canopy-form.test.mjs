import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { rng } from '../src/coast.js'
import { figShoot } from '../src/figs.js'
import { ridgeLeaf, ridgeTrees } from '../src/ridge-trees.js'
import { gumboLimbo, seaGrapes, trumpetTrees } from '../src/tree-sites.js'

test('strangler leaves stay on their short petioles and the tip flush uses no extra survey draws', () => {
  const random = rng(7613), reference = rng(7613)
  const branch = Array.from({ length: 10 }, (_, i) => new Vector3(0.1 * i, 0, 0))
  const calls = []
  const bed = {
    leaf(root, plate, angle, length, half, pitch, bend, tint, opts) {
      const end = root.clone().add(new Vector3(length, 0, 0))
      calls.push({ root, plate, angle, length, half, pitch, opts, end })
      return end
    },
  }
  figShoot(bed, branch, 0, (a, b) => a + (b - a) * random())
  assert.equal(calls.length, 18)
  let triangles = 0
  for (let i = 0; i < 9; i++) {
    const stalk = calls[2 * i], blade = calls[2 * i + 1]
    assert.equal(stalk.plate, 'strap')
    assert.equal(stalk.root, branch[i + 1])
    assert.equal(stalk.opts.wind, 0)
    assert(stalk.length >= 0.01 && stalk.length <= 0.06)
    assert.equal(blade.plate, 'coin')
    assert.equal(blade.root, stalk.end)
    assert.equal(blade.pitch, stalk.pitch)
    assert.equal(Math.sign(blade.angle), i % 2 ? 1 : -1)
    assert(blade.length >= 0.06 && blade.length <= 0.15)
    assert(blade.half > 0.015 && blade.half <= 0.031)
    for (const { opts } of [blade, stalk]) triangles += opts.steps * (opts.cols ?? 2) * 2
  }
  assert(triangles <= 96)
  assert(calls.at(-1).opts.fold > calls[1].opts.fold)
  for (let i = 0; i < 8 * 5; i++) reference()
  assert.equal(random(), reference())
})

test('ridge crowns retain their planted leaf counts and distinguish young from expanded leaves', () => {
  const lengths = [[], [], [], []]
  ridgeTrees({
    meshes: {}, colliders: [], floorPatches: [], material: () => ({}),
    add: () => ({ userData: {} }), flush() {},
    batch(name, material, x, y, z, scale) {
      if (name.startsWith('ridge-')) lengths[Number(name[6])].push(scale)
    },
  })
  const rosettes = trumpetTrees.reduce((n, [, , height]) => n + (height < 3.5 ? 1 : 12), 0)
  assert(lengths[0].length >= 7 * rosettes && lengths[0].length <= 10 * rosettes)
  // A terminal shoot and four groups of three lateral shoots per branch.
  assert.equal(lengths[1].length, seaGrapes.length * 5 * 13 * 8)
  assert.equal(lengths[2].length + lengths[3].length, gumboLimbo.length * 4 * 13 * 10)
  for (const [i, [lo, hi]] of [[0.27, 0.46], [0.13, 0.26], [0.2, 0.3], [0.14, 0.223]].entries())
    assert(lengths[i].every(length => length >= lo && length <= hi))
  for (const reverse of [true, false]) {
    // At the first pair of Bursera leaflets the flush folds above the
    // rachis while a mature pair hangs down.
    const delta = tile => {
      const g = ridgeLeaf(tile, reverse)
      const p = g.attributes.position
      const offset = (p.getY(6) + p.getY(8)) / 2 - p.getY(7)
      g.dispose()
      return offset
    }
    assert(delta(3) > 0 && delta(2) < 0)
  }
})
