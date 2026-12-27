import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { timestamps } from '../gpu/timing.js'
import { seaBreakdown, summarize, walkProfile, walkSummary, walkTotals } from '../src/telemetry.js'
import { privateReport } from '../src/walk-report.js'

test('sea detail aliases consume the existing query slots and resolve without double-counting', async () => {
  globalThis.GPUBufferUsage = { QUERY_RESOLVE: 1, COPY_SRC: 2, MAP_READ: 4, COPY_DST: 8 }
  globalThis.GPUMapMode = { READ: 1 }
  // Breaker 2 ms, shared raster 5 ms, compaction 0.5 ms, exposure 1 ms.
  const data = BigUint64Array.from([0n, 2000000n, 2000000n, 7000000n, 7000000n, 7500000n, 7500000n, 8500000n])
  const issued = []
  const timer = timestamps({
    features: new Set(['timestamp-query']),
    createQuerySet: () => ({ destroy() {} }),
    createBuffer: () => ({
      destroy() {}, unmap() {},
      async mapAsync() { issued.push('map') },
      getMappedRange: () => data.buffer,
    }),
    createCommandEncoder: () => ({
      resolveQuerySet(q, start, count) { issued.push(['resolve', start, count]) },
      copyBufferToBuffer(src, off, dst, targetOffset, size) { issued.push(['copy',size]) },
      finish() {},
    }),
    queue: { submit() { issued.push('submit') } },
  })
  const session = timer.begin()
  assert.equal(timer.writes('seaRaster'), undefined, 'ordinary draw adds no query')
  const frame = session.sample(.3)
  frame.mark('sea')
  for (const [i, detail] of ['seaBreaker', 'seaRaster', 'compaction'].entries()) {
    const stamps = timer.writes(detail)
    assert.equal(stamps.beginningOfPassWriteIndex, i * 2)
    assert.equal(stamps.endOfPassWriteIndex, i * 2 + 1)
  }
  frame.mark('exposure')
  assert.equal(timer.writes().beginningOfPassWriteIndex, 6)
  frame.mark()
  await setImmediate()
  assert.deepEqual(frame.values, { sea:7.5, seaBreaker:2, seaRaster:5, compaction:.5, exposure:1 })
  assert.equal(frame.totalMs, 8.5)
  assert.equal(frame.pacing, undefined, 'Auto has no pacing data')
  assert.deepEqual(issued, [['resolve',0,8],['copy',64],'submit','map'])
  issued.length = 0
  // Passes may overlap, and the last issued pass need not finish last.
  data.set([5000000n, 8000000n, 1000000n, 7000000n, 10000000n, 10000000n, 6000000n, 9000000n])
  const water = session.sample(1, true)
  water.mark('sea')
  timer.writes('seaRaster')
  timer.writes('seaBreaker')
  water.mark('exposure')
  timer.writes()
  timer.writes()
  water.mark()
  assert.deepEqual(water.pacing, {})
  assert.equal(session.sample(2, true), null, 'no second read while mapping')
  await setImmediate()
  assert.equal(water.pacing.spanMs, 9)
  assert.equal(water.pacing.gapMs, 1)
  assert.deepEqual(water.pacing.gapsBeforeMs, { exposure: 1 })
  assert(water.pacing.deliveryMs >= 0)
  assert.equal(water.totalMs, 12)
  assert.deepEqual(water.values, { sea: 9, seaRaster: 3, seaBreaker: 6, exposure: 3 })
  assert.deepEqual(issued, [['resolve',0,8],['copy',64],'submit','map'])

  data[1] = 1n
  const invalid = session.sample(3, true)
  invalid.mark('exposure')
  timer.writes()
  invalid.mark()
  await setImmediate()
  assert.deepEqual(invalid.values, {})
  assert.deepEqual(invalid.pacing, {})
  assert.equal(invalid.totalMs, undefined)
  session.dispose()
})

test('paired sea details include zero for skipped breaker only with a complete raster alias', () => {
  const gpu = [
    { sea: 10, seaRaster: 6, seaBreaker: 3, exposure: 1 },
    { sea: 8, seaRaster: 7, exposure: 1 },
    { sea: 99, exposure: 1 }, // old report, no alias
    { sea: 14, seaRaster: 10, seaBreaker: 4 }, // unfinished
    { sea: 3, seaRaster: 4, exposure: 1 }, // inconsistent
    { sea: 7, seaRaster: 3, seaBreaker: -1, exposure: 1 }, // invalid
  ]
  assert.deepEqual(seaBreakdown(gpu), {
    samples:2, breakerActive:1, rejected:2,
    sea:{mean:9,p95:10},
    raster:{mean:6.5,p95:7},
    breaker:{mean:1.5,p95:3},
    other:{mean:1,p95:1},
  })
  assert.equal(seaBreakdown([{ sea:10, exposure:1 }]), undefined)
  assert.deepEqual(seaBreakdown([{sea:1,seaRaster:2,exposure:1}]), {samples:0,breakerActive:0,rejected:1})
  assert.deepEqual(seaBreakdown([{sea:0,seaRaster:0,seaBreaker:0,exposure:1}]).breaker,{mean:0,p95:0})
})

test('sea details stay in copied/local statistics without expanding totals or private uploads', () => {
  const frames = [16, 33]
  const base = frames.map((_,i) => ({
    at:i, callbackMs:4, effectsMs:2, shoreMs:1, draws:9, triangles:100,
    gpu:{ sea: i ? 8 : 10, exposure: 1 },
  }))
  const aliases = base.map((row,i) => ({
    ...row, gpu:{ ...row.gpu, seaRaster:6, ...(i === 0 ? {seaBreaker:3} : {}) },
  }))
  function run(work) {
    return {
      version:'v0.178', driver:'Test GPU', renderer:'WebGPU', resolution:'800 × 600',
      view:'First person', shoreImplementation:'WebAssembly', gpuTimerAvailable:true,
      seconds:40, ...summarize(frames), sections:walkProfile(frames, work), totals:walkTotals(frames, work),
    }
  }
  const before = run(base), after = run(aliases)
  assert.deepEqual(after.totals.gpuMs, before.totals.gpuMs)
  assert.deepEqual(after.totals.sampledGpuMs, before.totals.sampledGpuMs)
  assert.deepEqual(after.totals.sampledGpuMs, {samples:2,mean:10,p95:11})
  assert.deepEqual(privateReport(after),privateReport(before))
  assert.doesNotMatch(walkSummary(before),/GPU sea breakdown/)
  assert.match(walkSummary(after),/GPU sea breakdown included above/)
  assert.match(walkSummary(after),/All · sea 9\.00\/10\.00 · raster 6\.00\/6\.00 · breaker 1\.50\/3\.00 · other 1\.50\/2\.00 \(2 samples, 1 with breaker\)/)
})
