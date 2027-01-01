import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Matrix4, Vector3 } from 'three'
import { creekRows, creekWater } from '../src/creek-water.js'
import { falls, landing, pool } from '../src/jungle-creek.js'
import { meshSection } from '../src/water-section.js'
import { WakeInput } from '../src/wake-input.js'

function stream() {
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  return creekWater({ image }, 111)
}

test('only fully covered lower creek stencils follow the final unquantized pool envelope', () => {
  const creek = stream()
  const range = creek.sectionRange
  const calm = { ...range }
  assert.equal(creek.sectionRest(pool.x, pool.z), falls.y)
  assert(creek.sectionRest(6.65, 17.5) < falls.y)
  for (const [x, z] of [
    [6.65, 17.499], [9, 25.76], [1, 20], [falls.x - 0.1, falls.z], [falls.x + 0.6, falls.z],
  ]) assert(Number.isNaN(creek.sectionRest(x, z)))
  for (let i = 0; i < 6; i++) {
    creek.splash(landing, falls.z, 0.8)
    creek.advance(i / 30, pool)
    assert(range.min < calm.min && range.max > calm.max)
    for (let x = 6; x < 16; x += 0.11) {
      for (let z = 17.5; z < 26; z += 0.13) {
        const rest = creek.sectionRest(x, z)
        if (!Number.isFinite(rest)) continue
        const d = creek.level(x, z, -0.173) - rest
        assert(d >= range.min && d <= range.max)
      }
    }
  }
  creek.reset()
  assert.deepEqual(range, calm)
})

test('fixed sections skip only proven misses and preserve exact pool contacts as waves and poses change', () => {
  const creek = stream()
  const pose = new Matrix4()
  const lines = []
  for (const [x, y, z, dy] of [
    // The first wet patch is a wake source. Give it a continuous
    // crossing on the shelf, independent of the changing trough under
    // the jets. Keep the marginal crossings below to test culling.
    [pool.x, 0.32, pool.z, 0.48],
    [10, 0.2, 22, 0.1], [11, 0.68, 22, 0.2], [12, 0.5, 22, 0.2],
    [13, 0.4999999, 22, -0.1], [landing, 0.49, 22, -0.1], [landing + 0.18, 0.4, 22, 0.2],
    [6.65, 0.7, 17.499, 0.1], [9, 0.45, 25.76, 0.25], [15.5, 0.7, 22, 0.1],
  ]) {
    lines.push({ a: new Vector3(x, y, z), b: new Vector3(x + 0.04, y + dy, z),
      normal: new Vector3(0, 0, -1) })
  }
  const box = new Box3().setFromPoints(lines.flatMap(line => [line.a, line.b]))
  function run(bounded) {
    const reads = [], effects = [], wake = new WakeInput()
    const shore = {
      w: 512, pages: 2, creek: bounded ? creek : null,
      velocityX: new Float32Array(512 * 768),
      velocityZ: new Float32Array(512 * 768).fill(0.9),
      level: (x, z, t) => creek.level(x, z, 0.17 * Math.cos(t + x)),
      fixedLevel: (x, z) => t => {
        reads.push(x)
        return shore.level(x, z, t)
      },
      bubbles: (...mark) => effects.push(mark),
    }
    const section = meshSection(shore, lines, 0.1, box, 1, 'x', 'z')
    return { reads, effects, wake, step(t) {
      section.step(pose, t, wake, drop => effects.push(drop), null, pool)
    } }
  }
  const exact = run(false), fast = run(true)
  for (let i = 0; i < 12; i++) {
    if (i === 7) pose.makeTranslation(0.11, -0.2, 0)
    if (i === 9) pose.identity()
    if (i > 0 && i < 10) {
      creek.splash(landing, falls.z, 0.8)
      creek.advance(i / 30, pool)
    } else creek.reset()
    for (const a of [exact, fast]) a.step(i / 30)
    if (!i) {
      for (const x of [10, 11, landing]) assert(!fast.reads.includes(x))
      for (const x of [pool.x, 12, 13, 6.65, 9, 15.5]) assert(fast.reads.includes(x))
    }
    assert.deepEqual(fast.effects, exact.effects)
    assert.deepEqual(fast.wake.props, exact.wake.props)
    assert.deepEqual(fast.wake.plumes, exact.wake.plumes)
  }
  assert(fast.reads.includes(landing))
  assert(fast.effects.length && fast.wake.props.size)
  assert(fast.reads.length < exact.reads.length)
})
