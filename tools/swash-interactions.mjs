// Offline only. Follow the two high-resolution basin solves through a wave set.
// Sample the data the material receives before filtering, lighting and spray.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { placements, smooth } from '../src/coast.js'
import { assets, geology, scenery } from '../src/geometry.js'
import { surveyIndex } from '../src/shore-pages.js'
import { setSwellField } from '../src/surf.js'
import { Swash } from '../src/swash.js'
import { groundCover } from '../src/understory.js'
import { plant } from '../src/vegetation.js'

// As in shore-profile, retain the island geometry but skip visual textures.
setSwellField(await sharp('public/assets/swell.png').raw().toBuffer())
T.TextureLoader.prototype.loadAsync = async () => new T.Texture()
GLTFLoader.prototype.loadAsync = async function (path) {
  if (path.endsWith('traveler.glb')) return { scene: null }
  const b = await readFile('public/' + path)
  return this.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '')
}
const loaded = await assets(() => {})
const shore = new Swash(false, true)
const world = scenery(new T.Scene(), { multisample: { value: true } }, loaded, shore, [], false)
const tile = placements()
geology(world, tile.rocks)
plant(world, tile.palms)
groundCover(world)
shore.flow.bake()
const accelerated = process.env.REFERENCE !== '1'
shore.installPool(false, accelerated)
assert.equal(!!shore.kernel, accelerated)

const hz = 30
const rounded = (x) => Number(x.toFixed(3))
const probes = [
  ['ledge', shore.pool, -8.85, -2.45],
  ['gap', shore.pool, -7.66, -2.29],
  ['hollow', shore.pool, -7.94, -1.24],
  ['sand', shore.sand, -1.69, 0.23],
]
function sample(pool, x, z) {
  const i = pool.index(x, z)
  assert.equal(pool.weight[i], 1)
  const { depth, u, v, c } = pool.model
  if (depth[i] < 0.002) return { depth: rounded(depth[i]), exposed: true }
  return {
    depth: rounded(depth[i]),
    speed: rounded(Math.hypot(u[i], v[i])),
    shoreward: rounded(v[i]),
    tracer: rounded(c[i]),
  }
}

function counts() {
  return {
    wet: 0,
    outsideRange: 0,
    opposed: 0,
    weakCues: 0,
    slowCenter: 0,
    weakSlow: 0,
    fastApproach: 0,
    weakFast: 0,
    candidateLift: 0,
    visibleLift: 0,
  }
}

function study(pool) {
  const { depth, u, v, w } = pool.model
  const previous = depth.slice()
  // Inner cells only, with no analytic swell mixed into the current.
  const core = shore.cells.filter((cell) => cell.basin === pool && cell.blend === 1)
  // The current atlas omits high ground and deep water. Verify every
  // fully solved cell represented by both grids in survey order.
  const expected = []
  for (let j = 0; j < pool.weight.length; j++) {
    if (pool.weight[j] !== 1) continue
    const x = pool.bounds.left + ((j % w) + 0.5) * pool.dx
    const z = pool.bounds.south + (Math.floor(j / w) + 0.5) * pool.dx
    if (shore.advected[surveyIndex(x, z, shore.w, shore.pages)]) expected.push(j)
  }
  assert.deepEqual(core.map((cell) => cell.poolIndex), expected)
  const totals = counts()
  const refreshed = counts()
  const result = { totals, refreshed, peakOpposed: 0, peakTime: null }
  function measure(time) {
    const frame = counts()
    for (const { i, poolIndex: j } of core) {
      if (depth[j] <= 0.01) continue
      frame.wet++
      // Range of currentMap.rg before quantization, even on a held frame.
      if (u[j] < -1.6 || v[j] < -1.6 || u[j] > 127 / 80 || v[j] > 127 / 80) frame.outsideRange++
      // Along the original beach +Z is shoreward. Keep all three cells wet
      // and fully coupled. A dry wall or one-way surge cannot qualify.
      const sea = j - w
      const land = j + w
      if (pool.weight[sea] !== 1 || pool.weight[land] !== 1) continue
      if (depth[sea] <= 0.01 || depth[land] <= 0.01) continue
      const squeeze = Math.min(v[sea], -v[land])
      if (squeeze <= 0.1) continue
      frame.opposed++
      const impact = shore.current[4 * i + 3] / 255
      const shear = Math.round(pool.shear[j] * 255) / 255
      const optical = pool.bytes[4 * (Math.floor(j / w) * 3 * w + (j % w)) + 3] / 255
      const weak = impact < 0.1 && shear < 0.1
      if (weak) frame.weakCues++
      if (Math.hypot(u[j], v[j]) <= 0.12) {
        frame.slowCenter++
        if (weak) frame.weakSlow++
      }
      if (squeeze > 0.2) {
        frame.fastApproach++
        if (weak) frame.weakFast++
      }

      // Compare the ideal instantaneous fold with the actual filtered atlas.
      if (optical > Math.max(shear, impact) + 0.1) frame.visibleLift++
      const rise = (depth[j] - previous[j]) * hz
      const cue =
        0.65 * smooth(0.1, 0.32, squeeze) * smooth(0.015, 0.16, rise) * smooth(0.01, 0.035, depth[j])
      if (cue > Math.max(shear, impact) + 0.1) frame.candidateLift++
    }
    if (frame.opposed > result.peakOpposed) {
      result.peakOpposed = frame.opposed
      result.peakTime = rounded(time)
    }
    for (const key of Object.keys(frame)) {
      totals[key] += frame[key]
      if (shore.last === time) refreshed[key] += frame[key]
    }
  }
  return {
    result,
    step(time) {
      if (time >= 4) measure(time)
      previous.set(depth)
    },
  }
}

const rock = study(shore.pool)
const sand = study(shore.sand)
const snapshots = []
const breakers = { samples: 0, maxStrikes: 0, simultaneous: 0 }
const observer = { x: -4, z: 0 }
const sampleFrames = new Set([541, 555, 576, 590, 617, 630, 645, 690])
for (let frame = 0; frame < 40 * hz; frame++) {
  const time = frame / hz
  shore.update(time, 9.7, observer)
  if (frame <= 22 * hz) {
    const strikes = Math.max(shore.pool.strikes.length, shore.sand.strikes.length)
    breakers.samples++
    breakers.maxStrikes = Math.max(breakers.maxStrikes, strikes)
    if (strikes > 1) breakers.simultaneous++
  }
  rock.step(time)
  sand.step(time)
  if (sampleFrames.has(frame)) {
    const values = probes.map(([name, pool, x, z]) => [name, sample(pool, x, z)])
    snapshots.push({ time: rounded(time), ...Object.fromEntries(values) })
  }
}
for (const pool of [shore.pool, shore.sand]) assert.equal(pool.stats.skipped, 0)
assert(breakers.simultaneous > 0)
console.log(JSON.stringify({ rock: rock.result, sand: sand.result, snapshots, breakers }, null, 2))
