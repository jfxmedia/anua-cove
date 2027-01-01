import assert from 'node:assert/strict'
import { swellTest as test } from './swell-fixture.mjs'
import { binary } from '../src/shore-binary.js'
import { coefficients, waveTrain, waveClock, waveStride, waveFrameLength } from '../src/surf.js'
import { sendWave, clearWave } from '../src/sets.js'

test('static inlet and shore cache preserves every height, rise and swell bit across ordinary and manual waves', (ctx) => {
  ctx.after(clearWave)
  const coeffs = []
  for (let z = -9; z <= 5; z += 0.29)
    for (let x = -12; x <= 12; x += 0.47) {
      const c = coefficients(x, z)
      if (c) coeffs.push(c)
    }
  // A masked link also has an exact zero result.
  const empty = new Float32Array(waveStride)
  empty[11] = -1
  coeffs.push(empty)
  const n = coeffs.length, api = new WebAssembly.Instance(
    new WebAssembly.Module(Buffer.from(binary, 'base64'))).exports
  const coeffAt = api.__heap_base.value, train = waveTrain(),
    trainAt = (coeffAt + n * waveStride * 4 + 7) & ~7,
    frameAt = (trainAt + train.byteLength + 7) & ~7,
    fixedAt = frameAt + waveFrameLength * 8,
    aAt = fixedAt + n * 8 * 8, bAt = aAt + n * 7 * 8, end = bAt + n * 7 * 8
  api.memory.grow(Math.max(0, Math.ceil((end - api.memory.buffer.byteLength) / 65536)))
  const mem = api.memory.buffer, coeff = new Float32Array(mem, coeffAt, n * waveStride),
    frame = new Float64Array(mem, frameAt, waveFrameLength)
  new Uint8Array(mem, trainAt, train.byteLength).set(train)
  for (let i = 0; i < n; i++) coeff.set(coeffs[i], i * waveStride)
  api.prepareWaveStatic(n, coeffAt, fixedAt)
  for (const manual of [false, true]) {
    clearWave()
    if (manual) sendWave(1.5)
    for (let tick = -12; tick < 105; tick++) {
      waveClock(tick * 0.137, frame)
      let height
      for (const stride of [1, 3, 7]) {
        api.waves(n, coeffAt, trainAt, frameAt, aAt, stride)
        // Exercise arbitrary nonzero offsets: fixed basins can be sampled in subsets.
        const cut = Math.floor(n/3)
        api.wavesCached(cut, coeffAt, trainAt, frameAt, bAt, stride, fixedAt)
        api.wavesCached(n-cut, coeffAt + cut*waveStride*4, trainAt, frameAt,
          bAt + cut*stride*8, stride, fixedAt + cut*8*8)
        assert(Buffer.from(mem, aAt, n*stride*8).equals(Buffer.from(mem, bAt, n*stride*8)),
          'inlet bytes at tick ' + tick + ', stride ' + stride)
        // The height-only inlet keeps the scalar accumulation. Full
        // survey output may evaluate height and rise in separate SIMD
        // lanes, but must preserve those exact stored height bits.
        const samples = new Float64Array(mem, aAt, n * stride)
        if (stride === 1) height = samples.slice()
        else for (let i = 0; i < n; i++)
          assert.equal(samples[i * stride], height[i], 'height lane at tick ' + tick + ', site ' + i)
      }
    }
  }
})
