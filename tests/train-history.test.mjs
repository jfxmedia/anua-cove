import assert from 'node:assert/strict'
import test from 'node:test'
import { dataset, trainHistory, evaluateHistory, predict } from '../tools/train-history.mjs'

function sample(tag, base = 0.5) {
  const target = tag === 5 ? 0.26 : 0.24
  return [0.22, 0.22, 0.22, 0.28, 0.28, 0.28, target, target, target, base, 0.06, 1, 0.3, 0.67, tag, 1]
}

const frame = (sequence, split, samples, frame = 1) => JSON.stringify({ sequence, split, samples, frame })

test('sequence split, frame identity, reactive samples and numeric ranges are enforced', async () => {
  const train = frame('a', 'train', [sample(5)])
  const held = frame('b', 'validation', [sample(6)])
  await assert.rejects(dataset([train]), /held-out/)
  await assert.rejects(dataset([train, train, held]), /Repeated frame/)
  await assert.rejects(dataset([train, frame('a', 'validation', [sample(6)], 2)]), /crosses/)
  for (const s of [sample(4), sample(5, 1.2), sample(5, NaN), [0.5], sample(6).fill(0, 15)])
    await assert.rejects(dataset([train, frame('b', 'validation', [s])]), /Invalid history sample/)
})

test('bounded sampling never lets held-out data change the training selection', async () => {
  const training = frame('a', 'train', Array.from({ length: 100 }, (_, i) => sample(1, i / 100)))
  const rows = [sample(2), sample(3), sample(7)]
  const a = await dataset([frame('b', 'validation', rows), training], 2)
  const b = await dataset([training, frame('b', 'validation', rows.slice(0, 1))], 2)
  assert.deepEqual(a.train, b.train)
  assert.equal(a.train.length, 2)
  assert.deepEqual(a.counts, { train: 100, validation: 3 })
})

test('a serialized neural blend learns opposite trust for foliage and water without target leakage', () => {
  const training = Array.from({ length: 512 }, (_, i) => sample(5 + i % 2))
  const model = JSON.parse(JSON.stringify(trainHistory(training)))
  assert.deepEqual(trainHistory(training), model)
  const held = [sample(5, 0.46), sample(6, 0.54), sample(7), sample(1), sample(8)]
  const report = evaluateHistory(model, held)
  assert.equal(report.all.samples, 5)
  for (const key of ['foliage', 'water', 'bed', 'rigid', 'foam']) assert.equal(report[key].samples, 1)
  for (const key of ['foliage', 'water']) {
    assert(report[key].mae < report[key].baselineMae)
    assert(report[key].mse < report[key].baselineMse)
  }
  assert.equal(predict(model, sample(6)), predict(model, sample(6).fill(1, 6, 9)))
  assert.equal(predict(model, sample(4)), 0)
  assert.equal(predict(model, sample(6, 0)), 0)
  assert.equal(predict(model, sample(6, 1)), 1)
  assert.throws(() => evaluateHistory({ ...model, weights: [] }, held), /Invalid history model/)
})

test('compact fit learns without scale or target leakage and leaves exposed film alone', () => {
  const training = Array.from({ length: 512 }, (_, i) => sample(5 + i % 2))
  const model = trainHistory(training, 'cove-history-v2')
  assert.equal(model.weights.length, 49)
  assert.deepEqual(model, trainHistory([...training, sample(8)], model.version))
  const scores = evaluateHistory(model, [sample(5), sample(6), sample(8)])
  assert(scores.water.mae < scores.water.baselineMae)
  assert(scores.foliage.mae < scores.foliage.baselineMae)
  assert.equal(scores.foam.mae, scores.foam.baselineMae)
  for (const w of [0, .03, .23, .5, .8, 1]) {
    const s = sample(6, w), weight = predict(model, s)
    assert(weight >= w*w - 1e-10 && weight <= w*(2-w) + 1e-10)
    s.fill(.99, 6, 9)
    s[13] = 1
    assert.equal(predict(model, s), weight)
    assert.equal(predict(model, sample(8, w)), w)
    assert.equal(predict(model, sample(4, w)), 0)
  }
  assert.throws(() => trainHistory([sample(8)], model.version), /eligible/)
  assert.throws(() => trainHistory(training, 'other'), /model/)
})

test('only the learned terrain residual fades near a stationary viewpoint', () => {
  const bias = { version: 'cove-history-v2', weights: [...Array(48).fill(0), 1] }
  const s = sample(1)
  for (const [travel, target] of [[0, .5], [.03125, .5], [.140625, .625], [.25, .75], [1, .75]]) {
    s[11] = travel
    s[14] = 1
    assert.equal(predict(bias, s), target)
    for (const tag of [2, 3, 5, 6, 7]) {
      s[14] = tag
      assert.equal(predict(bias, s), .75)
    }
  }
})

test('capture versions cannot mix and evaluation can use held-out paths alone', async () => {
  const training = frame('a', 'train', [sample(1)])
  const held = frame('b', 'validation', [sample(6)])
  const stamp = (row, signature) => JSON.stringify({ ...JSON.parse(row), signature })
  const version = 'a'.repeat(64)
  const a = stamp(training, version), b = stamp(held, version)
  assert.equal((await dataset([training, held])).signature, 'legacy')
  assert.equal((await dataset([a, b])).signature, version)
  await assert.rejects(dataset([a, held]), /Mixed replay/)
  await assert.rejects(dataset([training, b]), /Mixed replay/)
  await assert.rejects(dataset([a, stamp(held, 'b'.repeat(64))]), /Mixed replay/)
  await assert.rejects(dataset([a, stamp(held, 'invalid')]), /Invalid replay/)
  await assert.rejects(dataset([b]), /training/)
  assert.deepEqual((await dataset([b], 2, true)).validation, [sample(6)])
})

test('track scores use exactly the retained validation rows after reservoir replacements', async () => {
  const rows = tag => Array.from({ length: 120 }, () => sample(tag))
  const { tracks, validation } = await dataset([
    frame('a', 'train', rows(1)), frame('b', 'validation', rows(5)),
    frame('c', 'validation', rows(6)), frame('d', 'validation', []),
  ], 32)
  assert.deepEqual(tracks.get('b'), validation.filter(s => s[14] === 5))
  assert.deepEqual(tracks.get('c'), validation.filter(s => s[14] === 6))
  assert.deepEqual(tracks.get('d'), [])
  assert(!tracks.has('a'))
})
