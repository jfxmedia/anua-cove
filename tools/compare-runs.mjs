// Compare the two local JSON downloads without uploading device data.
import { readFile } from 'node:fs/promises'
import { sparseCove, summarize } from '../src/telemetry.js'

const paths = process.argv.slice(2)
if (paths.length !== 2) throw Error('Usage: node tools/compare-runs.mjs first.json second.json')
const [first, second] = await Promise.all(paths.map(async (p) => JSON.parse(await readFile(p, 'utf8'))))
for (const run of [first, second]) {
  run.lighting ??= 'Standard'
  run.gi ??= 'Base'
  run.reflections ??= 'standard'
  run.effectScale ??= 'full'
}
if (!!first.cove !== !!second.cove) throw Error('A beach test cannot be compared to a coast walk.')
if (first.cove) {
  if (sparseCove(first.sections) || sparseCove(second.sections))
    throw Error('Too few samples. Repeat the beach test before comparing.')
  for (const key of ['route', 'outputResolution', 'renderPercent', 'samples', 'shoreImplementation']) {
    if (first[key] !== second[key]) throw Error('Beach settings differ for ' + key)
  }
  if (JSON.stringify(first.effectSizes) !== JSON.stringify(second.effectSizes))
    console.log('Effect sizes differ', first.effectSizes, second.effectSizes)
}
if (first.reflections !== second.reflections)
  console.log('Comparing reflection updates', first.reflections, 'and', second.reflections)
if (first.effectScale !== second.effectScale)
  console.log('Comparing effect resolution', first.effectScale, 'and', second.effectScale)
if (first.gi !== second.gi) console.log('Comparing global illumination', first.gi, 'and', second.gi)
if (first.lighting !== second.lighting)
  console.log('Comparing lighting modes', first.lighting, 'and', second.lighting)
for (const key of ['renderer', 'view', 'quality', 'driver', 'resolution', 'scale', 'hour']) {
  if (first[key] !== second[key])
    throw Error('Settings differ for ' + key + '. Repeat with matching settings.')
}
if (JSON.stringify(first.water) !== JSON.stringify(second.water))
  console.log('Water settings differ', first.water, second.water)
const stages = first.cove
  ? [
      ['Whole beach test', 'totals'],
      ['Beach 1', 'pass1'],
      ['Beach 2', 'pass2'],
      ['Beach 3', 'pass3'],
    ]
  : [
      ['Whole walk', 0, Infinity],
      ['Jungle trail', 0, 6],
      ['Open beach', 6, 10.45],
      ['Circle rock', 10.45, 26.05],
      ['Wade and throw', 26.05, 35.75],
      ['Look back', 35.75, Infinity],
    ]
function stage(run, begin, end) {
  if (run.cove) return begin === 'totals' ? run.totals : run.sections[begin]
  let elapsed = 0
  const intervals = run.frameIntervalsMs.filter((ms) => {
    const start = elapsed
    elapsed += ms / 1000
    return start >= begin && start < end
  })
  return summarize(intervals)
}
console.log(first.renderer, first.view || 'Original', first.quality, first.resolution, first.driver)
console.table(
  stages.map(([section, start, end]) => {
    const a = stage(first, start, end),
      b = stage(second, start, end)
    if (!a || !b) return { section, 'samples 1 / 2': (a?.frames ?? 0) + ' / ' + (b?.frames ?? 0) }
    return {
      section,
      'FPS 1': a.fps.toFixed(2),
      'FPS 2': b.fps.toFixed(2),
      'FPS change': ((b.fps / a.fps - 1) * 100).toFixed(1) + '%',
      'mean ms 1': a.mean.toFixed(2),
      'mean ms 2': b.mean.toFixed(2),
      'p95 ms 1': a.p95.toFixed(2),
      'p95 ms 2': b.p95.toFixed(2),
      'samples 1 / 2': a.frames + ' / ' + b.frames,
    }
  }),
)

if (first.cove) {
  console.table(
    [first, second].map((run) => ({
      version: run.version,
      'prior foreground s': Math.round(run.foregroundSeconds),
      'median run ms': run.cove.medianMeanMs.toFixed(2),
      'spread ms': run.cove.spreadMs.toFixed(2),
      'p99 ms': run.totals.p99.toFixed(2),
      '>50 ms': run.totals.over50ms,
      'shore excl. wait ms': run.totals.shoreMainMs.toFixed(2),
      'wait per job ms': run.totals.waitMs?.toFixed(2) ?? '–',
      fallbacks: run.totals.workerFallbacks,
      'GPU samples': run.totals.sampledGpuMs?.samples ?? 0,
    })),
  )
  const delta = second.cove.medianMeanMs - first.cove.medianMeanMs
  if (Math.abs(delta) <= Math.max(first.cove.spreadMs, second.cove.spreadMs))
    console.log('Change within observed run variation. Repeat in reverse order.')
}
