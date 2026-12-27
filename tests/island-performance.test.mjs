import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {
  stops,
  waterStops,
  stopsFor,
  islandRun,
  finishStop,
  islandStep,
  compareIsland,
  plotFrames,
} from '../src/island-test.js'
import { summarize, walkSummary, walkTotals } from '../src/telemetry.js'
import { clearWave, manualWave } from '../src/sets.js'
import { tileIndex } from '../src/visibility.js'
import { exposure } from '../src/exposure.js'
import { Swash } from '../src/swash.js'
import { swellTest } from './swell-fixture.mjs'

test('island actions fire exactly once on and between frame boundaries', () => {
  for (const hz of [30, 60, 76, 100, 144]) {
    for (const [index, [name]] of stops.entries()) {
      clearWave()
      let jumps = 0
      const p = {
        move() {},
        jump() {
          jumps++
        },
        depth: 0,
      }
      for (let i = 0; i < 10 * hz; i++) islandStep(p, index, i / hz, 1 / hz)
      assert.equal(jumps, { Climb: 1, Dive: 2, 'Jungle sprint': 2 }[name] ?? 0)
      assert.equal(manualWave(5).amplitude > 0, name === 'Big wave')
    }
  }
  clearWave()
})

function replay(mode) {
  const island = islandRun(mode)
  const b = { island, frames: [], workload: [] }
  for (let j = 0; j < stopsFor(mode).length * island.laps; j++) {
    b.repeat = j
    for (let i = 0; i < 500; i++) {
      b.frames.push(i < 100 ? 99 : i === 201 ? 47 : 20)
      b.workload.push({
        warmup: i < 100,
        callbackMs: 8,
        shoreMs: 2,
        effectsMs: 1,
        draws: 123,
        triangles: 456,
        actorMs: 1,
        cullMs: 0.3,
        moving: true,
        diving: stopsFor(mode)[j % stopsFor(mode).length][0] === 'Dive',
        climbing: stopsFor(mode)[j % stopsFor(mode).length][0] === 'Climb',
        at: i,
      })
    }
    assert(finishStop(b, 100 * 1048576, { distance: 3 }))
    assert.equal(b.frames.length + b.workload.length, 0)
  }
  return {
    version: 'dev',
    driver: 'sample',
    route: '/pc/',
    island,
    sections: island.sections,
    frameIntervalsMs: island.intervals,
    totals: walkTotals(island.intervals, island.trace ?? []),
    ...summarize(island.intervals),
  }
}

test('15 minute endurance folds 90 stops without retaining full workload objects', () => {
  const r = replay('endurance')
  assert.equal(r.island.length, 900)
  assert.equal(r.island.trace, undefined)
  assert.equal(r.island.segments.length, 90)
  assert.equal(r.island.counters.distance, 270)
  assert.equal(r.island.counters.moving, r.frames)
  assert.equal(r.frames, 36000)
  assert.equal(r.island.segments.at(-1).worst.at, 201)
  r.island.summary = compareIsland(r)
  assert.match(walkSummary(r), /JS heap samples 100/)
  assert.equal(finishStop({ island: r.island, frames: [1], workload: [] }), false)
})

test('island timing pairs exact 60 and 30 FPS budgets with the same frame and sampled gaps', () => {
  const island = islandRun('island')
  const frames = [1000 / 60, 20, 42, 60]
  const workload = [4, 15, 20, 38].map((callbackMs, i) => ({
    callbackMs, shoreMs: 1, effectsMs: 2, draws: 3, triangles: 4,
    gpu: { scenery: 9, exposure: 1 },
    gpuPacing: { spanMs: 10 + i, gapMs: i, deliveryMs: 20 },
  }))
  assert(finishStop({ island, frames, workload, repeat: 1 }))
  const totals = walkTotals(island.intervals, island.trace)
  assert.deepEqual(totals.missed60, { callbackWithin: 1, callbackOver: 2 })
  assert.deepEqual(totals.missed30, {
    callbackWithin: 1, callbackOver: 1, remainingMs: { mean: 22, p95: 22 },
  })
  assert.deepEqual(totals.gpuPacing60, island.sections.Brush.gpuPacing60)
  assert.equal(totals.gpuPacing60.within.samples, 1)
  assert.equal(totals.gpuPacing.within.samples, 2)
  assert.deepEqual(totals.gpuPacing60.missed.gapMs, { mean: 2, p95: 3 })
  const summary = walkSummary({
    ...summarize(island.intervals), island: { ...island, summary: [] }, sections: island.sections, totals,
  })
  assert.match(summary, /Brush .*\| 1\/2 \| 1\/1 \| 22\.0\/22\.0/)
  assert.match(summary, /Section \| 60 FPS budget .*\| Gaps/)
  assert.match(summary, /Brush \| missed \| 3 .*\| 2\.0\/3\.0/)
})

test('water detail pairs missed intervals with their callbacks and closes GPU samples at each cut', () => {
  const island = islandRun('water-detail')
  const budget = 1000 / 30
  const pending = {}
  const late = {}
  const frames = [120, budget, 60, 80, 90, budget + 10]
  const workload = [1, 5, 20, 35, 30, budget].map((callbackMs, i) => ({
    warmup: i === 0, callbackMs, shoreMs: 1, effectsMs: 2, draws: 3, triangles: 4,
    gpu: i === 1 ? { sea: 6, exposure: 1 } : i === 4 ? pending : undefined,
    gpuPacing: i === 1 ? { spanMs: 8, deliveryMs: 44 } : i === 4 ? late : undefined,
  }))
  assert(finishStop({ island, frames, workload, repeat: 2 }))
  const stats = island.sections['Foam lip']
  assert.equal(stats.over30fpsBudget, 4)
  assert.deepEqual(stats.missed30, {
    callbackWithin: 3, callbackOver: 1, remainingMs: { mean: 110 / 3, p95: 60 },
  })
  // A delayed readback still writes to the original timer object after the cut.
  Object.assign(pending, { sea: 20, exposure: 2 })
  Object.assign(late, { spanMs: 30, deliveryMs: 91 })
  const totals = walkTotals(island.intervals, island.trace)
  assert.deepEqual(totals.missed30, stats.missed30)
  assert.deepEqual(totals.sampledGpuMs, { samples: 1, mean: 7, p95: 7 })
  assert.deepEqual(totals.sampledGpuMs, stats.sampledGpuMs)
  assert.equal(island.segments[0].worst.gpu, undefined)
  assert.equal(island.segments[0].worst.gpuPacing, undefined)
  assert.deepEqual(totals.gpuPacing, stats.gpuPacing)
  assert.equal(totals.gpuPacing.within.samples, 1)
  assert.equal(totals.gpuPacing.missed, undefined)
  const summary = walkSummary({
    ...summarize(island.intervals), island: { ...island, summary: [] }, sections: island.sections, totals,
  })
  assert.match(summary, /Foam lip .*\| 3\/1 \| 36\.7\/60\.0/)
  assert.match(summary, /All .*\| 3\/1 \| 36\.7\/60\.0/)
  assert.match(summary, /Foam lip \| within \| 1 \| 7\.0\/7\.0 \| 8\.0\/8\.0 \| 44\.0\/44\.0/)
  assert.deepEqual(walkTotals([budget], island.trace.slice(0, 1)).missed30, {
    callbackWithin: 0, callbackOver: 0, remainingMs: null,
  })
  // An inconsistent pair must not be reported as a measured gap.
  assert.equal(walkTotals([40], [{ ...island.trace[0], callbackMs: 41 }]).missed30, undefined)
})

test('water pacing keeps the original interval when queries are sparse, overlapping or incomplete', () => {
  const row = (spanMs, deliveryMs, exposure = 0) => ({
    callbackMs: 5, shoreMs: 1, effectsMs: 1, draws: 2, triangles: 3,
    gpu: { sea: 10, seaRaster: 10, exposure }, gpuPacing: { spanMs, deliveryMs },
  })
  const work = [row(40, 60, NaN), row(12, 36, 2), row(0, -1), row(8, 41), row(15, 80, 4)]
  const totals = walkTotals([110, 34, 70, 33, 82], work)
  assert.deepEqual(totals.gpuPacing, {
    within: { samples: 1, sumMs: { mean: 10, p95: 10 }, spanMs: { mean: 8, p95: 8 }, deliveryMs: { mean: 41, p95: 41 } },
    missed: { samples: 2, sumMs: { mean: 13, p95: 14 }, spanMs: { mean: 13.5, p95: 15 }, deliveryMs: { mean: 58, p95: 80 } },
  })
  assert.equal(totals.sampledGpuMs.samples, 4)
  assert.equal(walkTotals([110], work.slice(0, 1)).gpuPacing, undefined)
})

test('quick island reports preserve timing alignment and compare matching local runs only', () => {
  const r = replay('island')
  assert.equal(r.island.length, 90)
  assert.equal(r.island.trace.length, r.frames)
  const map = new Map()
  const storage = { getItem: (k) => map.get(k), setItem: (k, v) => map.set(k, v) }
  const report = () => compareIsland(r, storage).join(' ')
  assert.doesNotMatch(report(), /previous/)
  assert.match(report(), /previous/)
  r.driver = 'other'
  assert.doesNotMatch(report(), /previous/)
  r.island.segments[1].sparse = true
  assert.match(report(), /Sparse/)
  assert.equal(map.size, 1)
  assert(![...map.values()][0].includes('workload'))
  // Experimental reconstruction must not overwrite the matching default run.
  r.island.segments[1].sparse = false
  const referenceKey = 'anua.island.' + r.island.mode
  const reference = map.get(referenceKey)
  r.upscale = 'spatial'
  assert.doesNotMatch(report(), /previous/)
  assert.match(report(), /previous/)
  assert.equal(map.size, 2)
  assert.equal(map.get(referenceKey), reference)
  delete r.upscale
  assert.match(report(), /previous/)

  const marks = []
  plotFrames(
    {
      width: 2,
      height: 30,
      getContext: () => ({
        clearRect() {},
        fillRect(...args) {
          marks.push(args)
        },
      }),
    },
    [8, 19, 10, 25],
    10,
  )
  assert.deepEqual(
    marks.map((m) => m[3]),
    [-19, -25, 1],
  )
})

test('resident block rejection preserves padded tiles and a second frustum in draw order', () => {
  const geometry = new T.BufferGeometry()
  const p = []
  for (let i = 0; i < 97; i++) p.push(i, 0, 0, i + 0.2, 0, 0, i, 1, 0)
  geometry.setAttribute('position', new T.Float32BufferAttribute(p, 3))
  geometry.setIndex(Array.from({ length: p.length / 3 }, (_, i) => i))
  const mesh = new T.Mesh(geometry)
  const rays = geometry.clone()
  const rayIndex = tileIndex(
    rays,
    1,
    (b) => {
      b.box = new T.Box3()
      return b
    },
    new T.Mesh(rays),
  )
  rayIndex.select({ intersectsBox: (b) => !b.box.copy(b).isEmpty() })
  assert.equal(rays.drawRange.count, 97 * 3)
  const batch = tileIndex(geometry, 1, (b) => b.expandByScalar(0.55), mesh, Infinity, null, true)
  let calls = 0
  const at = (x) => ({
    intersectsBox(b) {
      calls++
      return b.min.x <= x && b.max.x >= x
    },
  })
  batch.select(at(17.5), 0, at(70.5))
  assert.equal(mesh._multiDrawCount, 2)
  assert.deepEqual(Array.from(mesh._multiDrawStarts.slice(0, 2)), [17 * 6, 70 * 6])
  assert.deepEqual(Array.from(mesh._multiDrawCounts.slice(0, 2)), [6, 6])
  assert(calls < 100)
  batch.select(null)
  assert.equal(mesh._multiDrawCount, 1)
  assert.equal(geometry.drawRange.count, 97 * 3)
})

test('temporal pass alternates targets and rejects camera cuts, reset, gaps and native scale', () => {
  const camera = new T.PerspectiveCamera()
  const meter = exposure(false, undefined, {
    depth: {},
    clip: {},
    eyeToWorld: { value: new T.Matrix4() },
  })
  const weights = []
  const renderer = {
    setRenderTarget(rt) {
      this.rt = rt
    },
    render(scene) {
      const u = scene.children[0].material.uniforms
      if (!u.history) return
      assert.notEqual(this.rt.texture, u.history.value)
      weights.push(u.blend.value)
    },
  }
  meter.resize(80, 40, 100, 50)
  meter.render(renderer, 0, camera)
  meter.render(renderer, 0.02, camera)
  camera.position.x = 10
  meter.render(renderer, 0.04, camera)
  meter.render(renderer, 1, camera)
  meter.reset()
  meter.render(renderer, 1.01, camera)
  meter.resize(100, 50)
  meter.render(renderer, 1.02, camera)
  assert.deepEqual(weights, [0, 0.55, 0, 0, 0])
  meter.dispose()
})

swellTest('a dry displaced grid sleeps in the brush and wakes on leaving the fixed coast', () => {
  const s = new Swash(false, true)
  s.flow.bake()
  s.installPool(false)
  for (let j = 0; j < 3; j++) {
    s.update(1 + j * 0.1, 12, { x: -0.7, z: 20.66 })
    assert(!s.windowActive)
  }
  s.update(1.4, 12, { x: 0, z: 65 })
  assert(s.windowActive)
})

test('water detail route repeats the exact opening camera and separates the seven water views', () => {
  assert.deepEqual(waterStops[0][1], waterStops.at(-1)[1])
  const result = replay('water-detail')
  assert.equal(result.island.length, 70)
  assert.equal(result.island.trace.length, result.frames)
  assert.deepEqual(Object.keys(result.sections), waterStops.map(([name]) => name))
  assert.equal(result.island.segments.filter(s => s.diving).length, 1)
  assert.equal(result.island.segments.filter(s => s.climbing).length, 0)
  // Match the serialized main.js result: sections live on the report, not island.
  delete result.island.sections
  result.island.summary = compareIsland(result)
  assert.match(walkSummary(result), /Same cove, start → end/)
  assert.match(walkSummary(result), /Drift is not a temperature measurement/)
  assert.match(walkSummary(result), /Water view \| Water depth/)
  assert.doesNotMatch(walkSummary(result), /Missing action/)
  for (const i of [0, waterStops.length - 1]) {
    const player = { move() {} }
    islandStep(player, i, 0, 0, 'water-detail')
    assert.equal(player.x, waterStops[0][1][0])
    assert.equal(player.yaw, waterStops[0][1][2])
    islandStep(player, i, 5, 1/30, 'water-detail')
    assert.equal(player.yaw, waterStops[0][1][2])
  }
})
