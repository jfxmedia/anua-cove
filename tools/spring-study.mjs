// Couple the surveyed beach, channel hydraulics and player for a repeatable test.
import { rockSpray } from '../src/spray.js'

import * as T from 'three'
import sharp from 'sharp'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { assets, geology, scenery } from '../src/geometry.js'
import { setSwellField } from '../src/surf.js'
import { Swash } from '../src/swash.js'
import { placements, land } from '../src/coast.js'
setSwellField(await sharp('public/assets/swell.png').raw().toBuffer())
T.TextureLoader.prototype.loadAsync = async () => new T.Texture()
GLTFLoader.prototype.loadAsync = async function (path) {
  if (path.endsWith('traveler.glb')) return { scene: null }
  const b = await readFile('public/' + path)
  return this.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '')
}
import { plant } from '../src/vegetation.js'
import { groundCover } from '../src/understory.js'
import { section } from '../src/spring-layout.js'
import { Walker, resolve } from '../src/physics.js'
import { duration, runStep } from '../src/route.js'
const loaded = await assets(() => {})
const shore = new Swash()
const blockers = []
const world = scenery(new T.Scene(), { multisample: { value: true } }, loaded, shore, blockers, false)
const tile = placements()
geology(world, tile.rocks)
plant(world, tile.palms)
groundCover(world)
shore.flow.bake()
shore.installPool(false)
const r = shore.spring,
  m = r.model
const moves = []
for (const [x, z] of [
  [5.08, 15.91],
  [7.77, 10.4],
  [4.86, 1.82],
]) {
  const p = { x, z }
  resolve(p, blockers)
  assert(Math.hypot(p.x - x, p.z - z) < 0.001)
}
const wash = rockSpray(shore, false)
console.log(
  'outlets',
  wash.ledges.length,
  'along creek',
  wash.ledges.filter((p) => p.z > 3 && p.x > 2.4).length,
)
const logSites = wash.ledges.filter((a) => a.asset === 'driftwood' && a.z < 2)
const trickle = rockSpray(
  {
    cells: [],
    w: shore.w,
    rocks: { outlets: logSites, at: (x, z) => shore.rocks.at(x, z) },
    flow: shore.flow,
    level: (x, z, t) => r.level(x, z, t),
  },
  false,
)
const wood = { lips: logSites.length, clearance: logSites.map((a) => [Infinity, -Infinity]), drops: 0 }
let stepTime = 0
const report = {
  n: m.n,
  dt: r.dt,
  initial: r.initial,
  ventArea: r.area,
  creekMouths: wash.ledges.filter((p) => p.z > 3 && p.x > 2.4).length,
  span: [],
  records: [],
}
const player = new Walker(
  blockers,
  () => {},
  () => {},
  (x, z, t) => r.level(x, z, t),
)
player.x = 7.26
player.z = 12.78
player.y = land(player.x, player.z) + 1.62
const start = performance.now()
let inWater = 0
for (let j = 0; j <= 1280; j++) {
  const t = j / 40
  const tick = performance.now()
  r.advance(t)
  stepTime += performance.now() - tick
  trickle.step(t, { x: 5, z: 1 }, () => wood.drops++)
  logSites.forEach(({ x, z, y }, i) => {
    const d = r.level(x, z, t) - y
    const a = wood.clearance[i]
    a[0] = Math.min(a[0], d)
    a[1] = Math.max(a[1], d)
  })
  if (t >= 4 && player.z > -0.38) {
    const yaw = Math.atan2(player.x - section(player.z - 0.35), 0.35)
    player.yaw = yaw
    player.move({ side: 0, forward: 0.84 }, 1 / 40, t)
    moves.push(player.depth)
    if (player.depth > 0.03) inWater++
  }
  if (j % 4) continue
  const station = (z) => {
    const x = section(z),
      val = (f) => r.sample(f, x, z)
    return {
      z,
      x,
      eta: val(r.waterline),
      floor: land(x, z),
      speed: val(m.v),
      fraction: val(m.c),
      foam: val(r.foam),
    }
  }
  report.records.push({
    t,
    lower: station(-1.12),
    mouth: station(0.1),
    bend: station(7.4),
    pool: station(14.3),
  })
}
const elapsed = performance.now() - start
const stats = (group, key, low = 16, high = 24) => {
  const values = report.records.filter((p) => p.t >= low && p.t <= high).map((p) => p[group][key])
  return [Math.min(...values), Math.max(...values)]
}
for (let z = 0; z <= 15; z += 0.5) {
  const x = section(z)
  report.span.push([z, x, r.level(x, z, 32) - land(x, z)])
}
const timed = new Walker(blockers, () => {})
for (let j = 0; j < duration * 30; j++) runStep(timed, j / 30, (j + 1) / 30, (j + 1) / 30)
const result = (report.result = {
  wood,
  elapsedMs: elapsed,
  simulationMsPerStep: stepTime / r.stats.steps,
  mouth: stats('mouth', 'speed'),
  upper: stats('bend', 'speed'),
  fraction: stats('lower', 'fraction'),
  foam: stats('lower', 'foam'),
  pool: stats('pool', 'eta'),
  walk: {
    x: player.x,
    z: player.z,
    water: inWater / moves.length,
    steps: player.wetSteps,
    maxDepth: Math.max(...moves),
  },
  route: { z: timed.z, x: timed.x },
  volumeError: m.volume() - r.initial - r.stats.inflow - r.stats.exchange,
  ...r.stats,
  limited: m.stats.limited,
})
console.log(result)
await mkdir('docs/spring', { recursive: true })
await writeFile('docs/spring/hydraulics.json', JSON.stringify(report))
assert(Math.abs(result.volumeError) < 1e-6)
assert(result.mouth[0] < -0.12 && result.mouth[1] > 0.07 && result.upper[1] < 0)
assert(result.fraction[1] - result.fraction[0] > 0.17)
assert(result.walk.z < 0 && result.walk.water > 0.9)
assert(timed.z < -6)
assert(wood.lips > 0 && wood.drops > 0 && wood.clearance.some(([a, b]) => a < -0.012 && b > 0.021))
