import assert from 'node:assert/strict'
import test from 'node:test'
import { Line3, Vector3 } from 'three'
import { rng } from '../src/coast.js'
import { coconut, petiole, pinnaVertices } from '../src/palms.js'

function crown(near, exposed, onFrond) {
  const survey = rng(827)
  const g = { P: [], U: [], B: [], I: [], C: [] }
  coconut(g, 4, 7, -1, 3.7, near, false, survey, exposed, onFrond)
  return survey()
}

test('filling out the outer crowns preserves the cove composition and the next planting draw', () => {
  for (const [near, exposed, count, detailed, next] of [
    [true, false, 23, 5, 0.8265202846378088],
    [false, false, 25, 0, 0.8639900574926287],
    [false, true, 25, 3, 0.8639900574926287],
  ]) {
    const fronds = []
    const after = crown(near, exposed, (g, first, stride, steps, index, dry, pairs) => fronds.push(pairs))
    assert.equal(after, next)
    assert.equal(fronds.length, count)
    assert.equal(fronds.filter(Boolean).length, detailed)
  }
})

test('coconut blades twist toward the tip and the hanging leaflets start on the rib after a bare stalk', () => {
  crown(true, false, (g, first, stride, steps, index, dry, pairs) => {
    const at = (i) => new Vector3().fromArray(g.P, i * 3)
    if (!pairs) {
      const span = (i) => at(i + 1).sub(at(i - 1))
      const turn = span(first).angleTo(span(first + steps * stride))
      assert(turn > 1.1 && turn < 1.8)
      return
    }
    assert(pairs >= 90 && pairs <= 100)
    const start = first + (steps + 1) * stride
    assert.equal(g.B.length, start + 2 * pairs * pinnaVertices)
    // Average the three corners of each rib section to get its centreline.
    const center = (i) => at(i).add(at(i + 1)).add(at(i + 2)).divideScalar(3)
    const j = Math.floor(petiole * steps)
    const line = new Line3(center(first + j * stride), center(first + (j + 1) * stride))
    for (const row of [start, start + pairs * pinnaVertices]) {
      const root = at(row)
      const fraction = line.closestPointToPointParameter(root, false)
      assert(line.at(fraction, new Vector3()).distanceTo(root) < 1e-6)
      const t = (j + fraction) / steps
      assert(t >= 0.17 && t < 0.19)
      const middle = row + Math.floor(pairs / 2) * pinnaVertices
      const width = at(middle + 1).distanceTo(at(middle + 2))
      assert(width >= 0.015 && width <= 0.05)
      const tip = middle + pinnaVertices - 1
      assert.equal(g.U[2 * tip], (g.U[2 * (middle + 1)] + g.U[2 * (middle + 2)]) / 2)
    }
  })
})
