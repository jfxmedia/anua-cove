import { stageDrop } from '../src/upper-grade.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { land } from '../src/coast.js'
import { creekAt, falls } from '../src/jungle-creek.js'
import { creekRows, creekWater } from '../src/creek-water.js'
import { mirrorHeight } from '../src/reflection.js'
import { course } from '../src/upper-course.js'
import { upperWater } from '../src/upper-water.js'
import { flowFraction } from '../src/rain-cycle.js'
import { summit } from '../src/headland.js'

test('a mostly narrow, continuously wet cut winds halfway from the brink to the summit', () => {
  const source = course.at(-1)
  const length = p => Math.hypot(p.x - falls.x, p.z - falls.z)
  const fraction = length(source) / length(summit)
  assert(fraction > .45 && fraction < .55)
  assert(source.s > 1.12 * length(source))
  const widths = course.map(p => 2 * p.width / .3048).sort((a, b) => a - b)
  assert(widths[0] >= 3 && widths.at(-1) <= 10 && widths.at(-1) > 9.9)
  assert(widths.filter(w => w > 8).length < .09 * widths.length)
  assert(widths[Math.floor(widths.length * .5)] < 4.5)
  for (const [i, p] of course.entries()) {
    if (i) assert(p.level >= course[i - 1].level)
    assert(p.level > land(p.x, p.z) + .05)
    assert(Math.abs(mirrorHeight(p.x, p.z) - p.level) < .001)
  }
  const { x, z } = course[0]
  for (let j = -23; j <= 23; j++) {
    const a = creekAt(x - .0001, z + .02 * j), b = creekAt(x, z + .02 * j)
    assert(Math.abs(a.depth - b.depth) < .004)
    assert(Math.abs(a.level - b.level) < .001)
  }
})

test('the surface has no folded bends, cracks between chunks or separate high-water clock', () => {
  const scene = new Scene()
  upperWater(scene, {})
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  const field = creekWater({ image, userData: { updateRects: new Map() } })
  let previous, max = 0
  for (const mesh of scene.children) {
    assert(mesh.userData.flowSurface)
    const { attributes: { position: p, stream }, index } = mesh.geometry
    if (previous) assert.deepEqual(p.array.slice(0, 99), previous)
    previous = p.array.slice(-99)
    for (let j = 0; j < index.count; j += 3) {
      const a = index.getX(j), b = index.getX(j + 1), c = index.getX(j + 2)
      const area = (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) -
        (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a))
      assert(area > 0)
    }
    for (let i = 0; i < p.count; i += 7) {
      if (stream.getW(i) < .015 || p.getX(i) < 17.2) continue
      max = Math.max(max, stream.getZ(i))
      for (const time of [8.2, 200, 8.2]) {
        const level = field.level(p.getX(i), p.getZ(i), 0, time)
        const supply = flowFraction(time)
        assert(Math.abs(level - p.getY(i) + stageDrop(p.getY(i), supply) - stream.getZ(i) * supply) < .0001)
      }
    }
  }
  assert(max > .04)
})
