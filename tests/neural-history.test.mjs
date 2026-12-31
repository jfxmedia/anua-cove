import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { translate } from 'naga-wasm'
import { replayShader, historySignature, scoreShader } from '../tools/history-shader.mjs'
import { summarizeScores } from '../tools/history-scores.mjs'
import { neuralShader } from '../tools/neural-history.mjs'
import { checkLocation, neuralTrial } from '../tools/serve-neural.mjs'
import { checkNeuralHistory } from '../tools/check-neural-history.mjs'
import { replayGrid } from '../tools/collect-history.mjs'
import { reconstructionWGSL } from '../gpu/reconstruction.js'

const model = {
  version: 'cove-history-v1',
  signature: historySignature(),
  weights: Array.from({ length: 97 }, (_, i) => Math.fround((i - 48) / 97)),
}

test('neural replay accepts only a compatible bounded checkpoint', () => {
  for (const signature of [undefined, 'legacy', '0'.repeat(64)])
    assert.throws(() => neuralShader({ ...model, signature }), /signature/)
  for (const invalid of [null, { ...model, version: 'other' }, { ...model, weights: [] }])
    assert.throws(() => neuralShader(invalid), /model/)
  for (const invalid of [NaN, Infinity, -1e100, 65, null, '0.);', undefined]) {
    const weights = model.weights.slice()
    weights[96] = invalid
    assert.throws(() => neuralShader({ ...model, weights }), /weight/)
  }
  assert.throws(() => neuralShader({ ...model, weights: Array(97) }), /weight/)
})

test('packed shader preserves every hidden column and output coefficient', () => {
  const shader = neuralShader(model)
  const vectors = Array.from(shader.matchAll(/vec4f\(([^()]+)\)/g), m =>
    m[1].split(',').map(x => Math.fround(parseFloat(x)))).filter(v => v.length === 4)
  assert.equal(vectors.length, 24)
  for (let i = 0; i < 8; i++) {
    const block = i < 4 ? 0 : 11
    for (let j = 0; j < 11; j++)
      assert.equal(vectors[block + j][i % 4], model.weights[11 * i + j])
  }
  assert.deepEqual(vectors.slice(22).flat(), model.weights.slice(88, 96))
  assert(shader.includes(model.weights[96].toExponential(8) + 'f'))
})

test('neural correction compiles inside both replay grids without extra bindings', () => {
  const helper = neuralShader(model)
  assert(!helper.includes('@binding'))
  for (const factor of [2, 4]) {
    const source = replayShader(factor, helper)
    assert(source.includes('weight=neuralWeight('))
    assert(!source.includes('truth') && !source.includes('records['))
    assert.equal(translate({ from: 'wgsl', source, to: 'spirv' })[0], 0x07230203)
    assert.equal(translate({ from: 'wgsl', source: scoreShader(factor), to: 'spirv' })[0], 0x07230203)
  }
})

test('compact shader uses four clamped units at each evaluation scale', () => {
  const compact = { ...model, version: 'cove-history-v2', weights: model.weights.slice(0, 49) }
  const shader = neuralShader(compact)
  assert(!shader.includes('tanh('))
  assert.equal(shader.match(/dot\(/g).length, 1)
  assert.throws(() => neuralShader({ ...compact, weights: model.weights }), /model/)
  for (const [scale, factor, stride] of [['50', 2, 4], ['67', 2, 3], ['75', 3, 4]]) {
    assert.deepEqual(replayGrid({ HISTORY_SCALE: scale }, true), { factor, stride })
    const code = replayShader(factor, shader, stride)
    assert(code.includes('textureDimensions(source)/' + stride + 'u'))
    for (const source of [code, scoreShader(factor)])
      assert.equal(translate({ from: 'wgsl', source, to: 'spirv' })[0], 0x07230203)
  }
  assert.throws(() => replayGrid({ HISTORY_SCALE: '67' }, false), /model/)
  assert.throws(() => replayGrid({ HISTORY_SCALE: '75', HISTORY_GRID: '2' }, true), /grid/)
  assert.throws(() => replayGrid({ HISTORY_SCALE: '80' }, true), /HISTORY_SCALE/)
  assert.throws(() => replayShader(2, shader, 5), /Unsupported/)
})

test('require a private checkpoint location and a loopback verifier', async () => {
  for (const path of ['public/model.json', 'src/model.json', 'captures-web/model.json'])
    assert.throws(() => checkLocation('.', path), /private checkpoint/)
  for (const path of ['captures/model.json', '../private/model.json']) checkLocation('.', path)
  for (const url of ['https://example.org/?verify', 'http://127.0.0.1/'])
    await assert.rejects(checkNeuralHistory({ url: () => url }), /Offline/)
})

test('the local trial changes only the requested game and keeps the real input grid', () => {
  const plugin = neuralTrial(model)
  assert.equal(plugin.apply, 'serve')
  assert(plugin.config().optimizeDeps.exclude.includes('three/addons/loaders/KTX2Loader.js'))
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  assert.equal(plugin.transformIndexHtml(html, { originalUrl: '/pc/' }), html)
  assert(plugin.transformIndexHtml(html, { originalUrl: '/pc/?neural=1' }).includes('data-neural'))
  const path = fileURLToPath(new URL('../gpu/reconstruction.js', import.meta.url)).replaceAll('\\', '/')
  const original = readFileSync(new URL('../gpu/reconstruction.js', import.meta.url), 'utf8')
  assert.equal(plugin.transform(original, 'different.js'), undefined)
  const trial = plugin.transform(original, path)
  assert(!reconstructionWGSL.includes('neuralWeight'))
  const programs = JSON.parse(trial.match(/\? (\[.*\])\[Number\(tiled\)\]/)[1])
  assert.deepEqual(programs.map(code => code.includes('workgroupBarrier()')), [false, true])
  for (const code of programs) {
    assert(!code.includes('sensor(') && !code.includes('records['))
    assert(code.includes('advanced()&&!linearLight()&&weight>0.'))
    assert.equal(translate({ from: 'wgsl', source: code, to: 'spirv' })[0], 0x07230203)
  }
})

test('closed-loop scores include rejected pixels, exclude cuts from temporal error and weight by area', () => {
  const cold = { pixels: 3, pairs: 0, changed: 0, reused: 0, abs: [3, 3], square: [1, 1], temporal: [0, 0] }
  const water = { pixels: 2, pairs: 2, changed: 1, reused: 2, abs: [3, 2], square: [2, 1], temporal: [2, 3] }
  const reactive = { pixels: 1, pairs: 1, changed: 0, reused: 0, abs: [0, 0], square: [0, 0], temporal: [1, 1] }
  const frames = [{ rigid: cold }, { water, reactive }]
  for (const row of [cold, water, reactive]) {
    row.neuralReused = row.reused
    row.decisionsChanged = 0
  }
  const drift = { water: { ...water, neuralReused: 1, decisionsChanged: 1 }, reactive }
  assert.throws(() => summarizeScores([frames[0], drift], [3, 1]), /coverage/)
  // A new spatial estimate changes even the first frame. The next
  // frame can then take a different reuse decision. Cuts still start cold.
  const cut = { rigid: { ...cold, changed: 3 } }
  assert.equal(summarizeScores([cut, drift], [3, 1], true).all.changed, 4)
  assert.throws(() => summarizeScores([cut, drift], [3, 1]), /coverage/)
  assert.throws(() => summarizeScores([{ rigid: { ...cold, reused: 2 } }, drift], [3, 1], true), /coverage/)
  assert.equal(summarizeScores([...frames, drift], [3, 1]).all.decisionsChanged, 1)
  const score = summarizeScores(frames, [3, 1])
  assert.equal(score.all.pixels, 6)
  assert.equal(score.all.changed, 1)
  assert.equal(score.all.baseline.mae, 6 / 18)
  assert.equal(score.all.neural.mae, 5 / 18)
  assert.equal(score.all.neural.mse, 2 / 18)
  assert.equal(score.all.neural.temporalMae, 4 / 9)
  assert.equal(score.rigid.neural.temporalMae, null)
  assert.equal(score.reactive.reused, 0)
  assert.equal(score.water.neural.mae, 2 / 6)
  assert.throws(() => summarizeScores(frames, [4, 1]), /pixels/)
  assert.throws(() => summarizeScores([frames[0]], [3, 1]), /eligible/)
  assert.throws(() => summarizeScores(frames.slice(1), [3, 1]), /coverage/)
  assert.throws(() => summarizeScores([frames[0], { water: { ...water, changed: 3 } }], [3, 1]), /coverage/)
})
