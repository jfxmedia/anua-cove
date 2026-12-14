import { test } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { layout } from '../src/probe-layout.js'
import { probeCount, unpackGI, copyPair, defaultGI } from '../tools/gi/study/gi-data.js'
import { groundAnchor, groundSurvey } from '../tools/gi/study/local-bounce.js'
import { land } from '../src/coast.js'

async function loadPlanes(name, channels) {
  const { data, info } = await sharp('tools/gi/study/gi-' + name + '.png')
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const decoded = unpackGI({ ...info, data }, channels)
  assert.equal(decoded.length, channels * layout.keys * probeCount)
  assert.throws(() => unpackGI({ ...info, data: data.subarray(1) }, channels), /dimensions/)
  return decoded
}

test('Compact and Full keep the same sun values across each 90-minute boundary', async () => {
  const bounce = await loadPlanes('bounce', 6)
  const shape = await loadPlanes('shape', 5)
  assert(bounce.some((n) => n > 0))
  for (const compact of [true, false]) {
    assert.equal(defaultGI, 'off')
    const n = probeCount * 2
    const volumes = [new Uint8Array(n * 4), new Uint8Array(n * (compact ? 2 : 4))]
    if (!compact) volumes.push(new Uint8Array(n * 4))
    let retained
    for (let key = 0; key < layout.keys - 1; key++) {
      copyPair(compact ? { bounce } : { bounce, shape }, key, ...volumes)
      if (retained) volumes.forEach((v, i) => assert.deepEqual(v.subarray(0, v.length / 2), retained[i]))
      retained = volumes.map((v) => v.slice(v.length / 2))
      for (const i of [0, layout.nx - 1, probeCount - 1, probeCount, n - 1]) {
        const values = volumes.flatMap((v) => [
          ...v.subarray((v.length / n) * i, (v.length / n) * (i + 1)),
        ])
        const p = key * probeCount + i
        assert.deepEqual(values.slice(0, 6), [...bounce.subarray(6 * p, 6 * p + 6)])
        if (!compact) assert.deepEqual(values.slice(6), [...shape.subarray(5 * p, 5 * p + 5), 255])
      }
    }
  }
})

test('Live lighting stays on the terrain and leaves a margin for the 2 m filter', () => {
  const survey = groundSurvey()
  const { width, height, data } = survey.image
  for (let i = 0; i < width * height; i += 73) {
    const x = (48 * ((i % width) + 0.5)) / width - 24
    const z = (36 * (Math.floor(i / width) + 0.5)) / height - 12
    const expected = Math.min(9, Math.max(-1, land(x, z)))
    assert(Math.abs((10 * data[4 * i + 3]) / 255 - 1 - expected) < 5.01 / 255)
    for (const p of [x, z]) {
      assert(groundAnchor(p) % 2 === 0)
      assert(Math.abs(groundAnchor(p) - p) + 6 + 1 <= 8)
    }
  }
  survey.dispose()
})
