import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Vector3 } from 'three'
import { land } from '../src/coast.js'
import { sprayHitsRock } from '../src/falls-rock.js'
import { mossRoots } from '../src/moss-shoots.js'

const bytes = await readFile('public/assets/moss-roots.bin')
const roots = mossRoots(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))

test('decoded moss sites clear the ground and adjacent slabs, including mature tip space', () => {
  const sample = new Vector3()
  let joints = 0, walls = 0, shelves = 0
  for (const { point, normal } of roots) {
    assert(point.y > land(point.x, point.z))
    for (const d of [.004, .014, .020, .036]) {
      sample.copy(point).addScaledVector(normal, d)
      assert(!sprayHitsRock(sample.x, sample.y, sample.z))
    }
    sample.copy(point).addScaledVector(normal, .020)
    if (sprayHitsRock(sample.x, sample.y + .048, sample.z)) joints++
    if (Math.abs(normal.y) < .25) walls++
    if (normal.y > .6) shelves++
  }
  assert(joints > 100 && walls > roots.length * .35 && shelves > roots.length * .15)
})

test('moss forms colonies without coincident tufts at triangle seams', () => {
  const points = roots.map(r => r.point).sort((a, b) => a.x - b.x)
  const adjacent = new Set()
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    for (let j = i + 1; j < points.length && points[j].x - a.x < .025; j++) {
      const d2 = a.distanceToSquared(points[j])
      assert(d2 >= .005 ** 2 - 1e-12)
      if (d2 < .025 ** 2) adjacent.add(i).add(j)
    }
  }
  assert(adjacent.size > roots.length * .9)
})
