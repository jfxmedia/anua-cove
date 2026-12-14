import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { land } from '../src/coast.js'
import * as surf from '../src/surf.js'
const dir = 'docs/rollers/'
const round = (x) => Math.round(10000 * x) / 10000
const hz = 60,
  seconds = 180
const points = [
  [-2, -7],
  [-2, -4],
  [-2, -2],
  [-2, -0.8],
  [0, -2],
  [1, -2],
]
const load = async (module, filename) => module.setSwellField(await sharp(filename).raw().toBuffer())
await load(surf, 'public/assets/swell.png')
if (process.argv[2]) {
  const previous = await import(pathToFileURL(resolve(process.argv[2], 'src/surf.js')))
  await load(previous, resolve(process.argv[2], 'swell.png'))
  const trace = points.map(([x, z]) => {
    const c = previous.coefficients(x, z)
    return {
      x,
      z,
      mm: Array.from({ length: hz * seconds }, (_, j) =>
        Math.round(1000 * previous.seaLevel(c, j / hz)),
      ),
    }
  })
  await writeFile(
    dir + 'previous.json',
    JSON.stringify({ release: '2026-12-14T02:24:37Z', hz, seconds, trace }) + '\n',
  )
}
const old = JSON.parse(await readFile(dir + 'previous.json'))
function summary(a) {
  const mean = a.reduce((p, q) => p + q, 0) / a.length
  const deviation = Math.sqrt(a.reduce((s, y) => s + (y - mean) ** 2, 0) / a.length)
  const sorted = a.slice().sort((p, q) => p - q)
  const q = (f) => round(sorted[Math.floor(f * a.length)])
  return {
    mean: round(mean),
    std: round(deviation),
    p10: q(0.1),
    median: q(0.5),
    p90: q(0.9),
    span: round(q(0.95) - q(0.05)),
  }
}
const sample = old.trace.map(({ x, z, mm }) => {
  const c = surf.coefficients(x, z)
  const short = [],
    background = [],
    now = [],
    breaks = [],
    arrivals = [],
    times = [],
    crest = []
  let last = -1000
  const info = {}
  for (let k = 0; k < hz * seconds; k++) {
    const t = k / hz
    const level = surf.seaLevel(c, t, info)
    short.push(info.swell)
    now.push(Math.round(level * 1000) / 1000)
    background.push(info.background)
    breaks.push(surf.breakerStrength(info.swell, info.rate, level - land(x, z), land(x, z)))
    if (
      k > 1 &&
      short[k - 1] >= 0.015 &&
      short[k - 2] < short[k - 1] &&
      short[k] < short[k - 1] &&
      k - last > hz * 1.3
    ) {
      if (last >= 0) times.push((k - last) / hz)
      last = k
      arrivals.push(round((k - 1) / hz))
      crest.push(short[k - 1])
    }
  }
  const before = summary(mm.map((m) => m / 1000)),
    after = summary(now)
  return {
    x,
    z,
    before,
    after,
    reduction: round(1 - after.std / before.std),
    signal: summary(background),
    crests: arrivals.length,
    crest: summary(crest),
    spacing: summary(times),
    breakingFraction: round(breaks.filter((b) => b > 0.35).length / breaks.length),
    arrivals,
  }
})
const travel = []
for (let z = -10; z < 0; z += 2) {
  const a = surf.coefficients(0, z),
    b = surf.coefficients(0, z + 2)
  travel.push({ z, metresPerSecond: round(2 / (b[10] - a[10])) })
}
await writeFile(dir + 'readings.json', JSON.stringify({ seconds, hz, sample, travel }, null, 2) + '\n')
for (const r of sample)
  console.log(
    r.x,
    r.z,
    r.before.std,
    r.after.std,
    r.reduction,
    r.crests,
    r.spacing.p10,
    r.spacing.p90,
    r.crest.median,
    r.breakingFraction,
  )
console.log(travel)
assert(
  sample.every(
    (r) =>
      r.reduction > 0.2 && r.after.std > 0.02 && r.crests > 40 && r.spacing.p90 - r.spacing.p10 > 0.94,
  ),
)
assert(sample.reduce((s, q) => s + q.reduction, 0) / sample.length > 0.48)
assert(travel.at(-1).metresPerSecond < travel[0].metresPerSecond)
