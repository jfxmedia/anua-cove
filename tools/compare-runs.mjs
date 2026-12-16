// Compare the two local JSON downloads without uploading device data.
import { readFile } from 'node:fs/promises'
import { summarize } from '../src/telemetry.js'

const paths = process.argv.slice(2)
if (paths.length !== 2) throw Error('Usage: node tools/compare-runs.mjs first.json second.json')
const [first, second] = await Promise.all(paths.map(async (p) => JSON.parse(await readFile(p, 'utf8'))))
for (const run of [first, second]) {
  run.lighting ??= 'Standard'
  run.gi ??= 'Base'
  run.reflections ??= 'standard'
  run.effectScale ??= 'full'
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
const stages = [
  ['Whole walk', 0, Infinity],
  ['Jungle trail', 0, 6],
  ['Open beach', 6, 10.45],
  ['Circle rock', 10.45, 26.05],
  ['Wade and throw', 26.05, 35.75],
  ['Look back', 35.75, Infinity],
]
function stage(run, begin, end) {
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
