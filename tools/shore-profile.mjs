import { sendWave as forceWave, clearWave } from '../src/sets.js'
// Profile the main-thread water simulation independently of GPU time.
import { flashField } from '../src/bioluminescence.js'
import { rockSpray } from '../src/spray.js'

import * as T from 'three'
import sharp from 'sharp'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Worker } from 'node:worker_threads'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { assets, geology, scenery } from '../src/geometry.js'
import { setSwellField } from '../src/surf.js'
import { Swash } from '../src/swash.js'
import { placements } from '../src/coast.js'
setSwellField(await sharp('public/assets/swell.png').raw().toBuffer())
T.TextureLoader.prototype.loadAsync = async () => new T.Texture()
GLTFLoader.prototype.loadAsync = async function (path) {
  if (path.endsWith('traveler.glb')) return { scene: null }
  const b = await readFile('public/' + path)
  return this.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '')
}
import { plant } from '../src/vegetation.js'
import { groundCover } from '../src/understory.js'
const loaded = await assets(() => {})
const island = process.env.ISLAND !== '0'
const shore = new Swash(false, island)
const blockers = []
const world = scenery(new T.Scene(), { multisample: { value: true } }, loaded, shore, blockers, false)
const tile = placements()
geology(world, tile.rocks)
plant(world, tile.palms)
groundCover(world)
shore.flow.bake()
shore.installPool(false, !process.env.REFERENCE)
const particles = process.env.PARTICLE_SIM !== '0'
if (!particles) shore.setParticles(false)
console.log('wasm', !!shore.kernel)
const pipeline = process.env.SHORE_WORKER === '3'
const deferred = pipeline || process.env.SHORE_WORKER === '2'
const parallel = deferred || process.env.SHORE_WORKER === '1'
if (parallel) {
  const ready = Promise.withResolvers()
  globalThis.Worker = class {
    constructor() {
      this.thread = new Worker(new URL('./shore-profile-worker.mjs', import.meta.url))
      this.thread.on('message', (data) => {
        this.onmessage({ data })
        if (!data) ready.resolve()
      })
      this.thread.on('error', (error) => {
        this.onerror()
        ready.reject(error)
      })
    }
    postMessage(data, transfer) {
      this.thread.postMessage(data, transfer)
    }
    terminate() {
      this.thread.terminate()
    }
  }
  shore.enableWorker?.(pipeline ? 'pipeline' : undefined)
  if (!shore.parallel) throw Error('Worker replay needs the island and the WebAssembly solver')
  await ready.promise
  delete globalThis.Worker
}
// Study fixed-inlet lookahead on the actual island without changing survey
// scheduling. SHORE_PACE=1 runs the matching baseline at display cadence.
if (process.env.INLET_FORECAST === '1') {
  const ready = Promise.withResolvers()
  globalThis.Worker = class {
    constructor() {
      this.thread = new Worker(new URL('./inlet-profile-worker.mjs', import.meta.url))
      this.thread.on('message', data => { this.onmessage({ data }); if (!data) ready.resolve() })
      this.thread.on('error', err => { this.onerror(); ready.reject(err) })
    }
    postMessage(data, transfer) { this.thread.postMessage(data, transfer) }
    terminate() { this.thread.terminate() }
  }
  shore.enableInletForecast()
  if (!shore.inletForecast) throw Error('Fixed-inlet forecast unavailable')
  await ready.promise
  delete globalThis.Worker
}
let cpuStart, inletStart
const rate = Number(process.env.HZ || 30),
  ticks = rate * +(process.env.STUDY_SECONDS || 5)
const spray = rockSpray(shore, false)
const flashes = process.env.NIGHT === '1' ? flashField(shore) : null
const hour = flashes ? 21 : Number(process.env.HOUR ?? 9.7)
const records = []
const groups = ['pool', 'sand', 'spring']
let current
for (const group of groups) {
  const update = shore[group].advance
  shore[group].advance = function (t, catchUp) {
    const begin = performance.now()
    const dirty = update.call(this, t, catchUp)
    current[group] = performance.now() - begin
    return dirty
  }
}
// Optional probes live only in this offline replay. Do not use an
// instrumented run for headline comparisons. resolve includes packing.
const stages = []
if (process.env.SHORE_STAGES === '1') {
  const { sand } = shore
  function probe(owner, key, label = key) {
    stages.push(label)
    const update = owner[key]
    owner[key] = function (...args) {
      const begin = performance.now()
      const result = update.apply(this, args)
      current[label] = (current[label] ?? 0) + (performance.now() - begin)
      return result
    }
  }
  for (const key of ['boundary', 'infiltrate', 'whitewater', 'compress', 'resolve']) probe(sand, key)
  for (const key of ['advance', 'spread', 'bank']) probe(sand.drift, key, 'drift.' + key)
  probe(sand.model, 'advance', 'model')
  probe(sand.trails, 'advance', 'trails')
  for (const name of ['pool', 'spring']) {
    const basin = shore[name]
    for (const key of name === 'pool' ? ['boundary', 'whitewater', 'resolve'] : ['force', 'transport', 'surface'])
      probe(basin, key, name + '.' + key)
    probe(basin.model, 'advance', name + '.model')
  }
}
const p = { x: Number(process.env.SHORE_X ?? 5.82), z: Number(process.env.SHORE_Z ?? 1.75) }
const noop = () => {}
const physical = process.env.SHORE_STATE_CHECK === '1' ? createHash('sha256') : null
const stateBytes = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength)
const digest = createHash('sha256')
console.log(
  'size',
  shore.cells.length,
  shore.cells.filter((a) => shore.contact.active[a.i]).length,
  shore.cells.filter((a) => a.blend === 1).length,
  spray.sites.length,
  spray.ledges.length,
)
for (let i = -rate * 3; i < ticks; i++) {
  const t = (physical ? 32 : 18) + i / rate
  if (i === 0) { cpuStart = process.cpuUsage(); inletStart = { ...shore.inletForecast?.stats } }
  current = { pool: 0, sand: 0, spring: 0 }
  const old = shore.last
  // Finish before any new impulses, just like the animation callback.
  const start = performance.now()
  if (deferred) shore.flushSurvey(current, pipeline)
  const commit = deferred ? performance.now() - start : 0
  if (process.env.IMPACTS && i % rate === 0) {
    shore.pool.splash(-7.35, -1.04, 0.91)
    shore.sand.splash(-1.59, 0.5, 0.7)
    shore.spring.splash(6.1, 0.25, 0.8)
    shore.contact.splash(5.6, 0.08, 0.72, 0.003)
    if (Math.abs(p.x) > 19 || p.z > 22 || p.z < -10) shore.bubbles(p.x, p.z, 0.86)
    else shore.bubbles(5.72, 0.31, 0.86)
  }
  if (physical && i === Math.floor(ticks / 2) && !forceWave(t)) throw Error('Manual wave rejected')
  if (physical && i === Math.floor(3 * ticks / 4)) clearWave()
  const before = performance.now()
  const pending = shore.update(t, hour, island ? p : null, pipeline ? 'pipeline' : deferred ? 'deferred' : parallel, current)
  if (pending) await pending
  const mid = performance.now()
  if (flashes) flashes.advance(t, 1, p)
  const sprayStart = flashes ? performance.now() : mid
  if (particles) spray.step(t, p, noop)
  const end = performance.now()
  if (deferred) shore.submitSurvey()
  const dispatch = deferred ? performance.now() - end : 0
  const other = commit + dispatch + mid - before - current.pool - current.sand - current.spring
  records.push({
    ...current,
    shore: other,
    flash: sprayStart - mid,
    spray: end - sprayStart,
    ms: commit + dispatch + end - before,
    full: old !== shore.last,
  })
  if (i % rate === 0 || i === ticks - 1) {
    for (const f of [
      shore.data,
      shore.contact.bytes,
      shore.contact.signal,
      shore.atlas.image.data,
      shore.current,
    ])
      digest.update(f)
    digest.update(JSON.stringify([spray.contacts, spray.drips]))
  }
  if (physical && i >= 0) {
    for (const b of [shore.pool, shore.sand, shore.spring]) {
      for (const f of [b.model.depth, b.model.u, b.model.v, b.model.c, b.waterline, b.shear, b.bytes])
        physical.update(stateBytes(f))
      for (const f of b.drift?.fields ?? []) physical.update(stateBytes(f))
      physical.update(JSON.stringify([b.time, b.stats, b.strikes, b.breaker, b.trails?.live]))
    }
  }
  // Model a display interval between submissions. Exclude idle time and
  // worker overlap from the cost of the main thread. Do not await a job.
  if (deferred || process.env.SHORE_PACE === '1')
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, 1000 / rate - (performance.now() - start))))
}
const cpu = process.cpuUsage(cpuStart)
const inlet = shore.inletForecast?.stats
shore.inletForecast?.stop()
shore.parallel?.stop()
const samples = records.slice(-ticks)
const jobs = samples.filter((s) => s.worker)
if (parallel && (!jobs.length || (!deferred && jobs.some((s) => s.worker === 'fallback'))))
  throw Error('No completed worker series. Check the pose and host load.')
function stats(rows) {
  const n = rows.length
  const mean = (k) => +(rows.reduce((a, v) => a + v[k], 0) / n).toFixed(3)
  const qs = rows.map((v) => v.ms).sort((a, b) => a - b)
  return {
    ...Object.fromEntries([...groups, 'shore', 'spray', 'ms'].map((k) => [k, mean(k)])),
    ...(flashes
      ? {
          flash: mean('flash'),
          flashP95: rows.map((v) => v.flash).sort((a, b) => a - b)[Math.ceil(n * 0.95) - 1],
        }
      : {}),
    p50: qs[n >> 1],
    p95: qs[Math.ceil(n * 0.95) - 1],
  }
}
const report = {
  wasm: !!shore.kernel,
  impacts: !!process.env.IMPACTS,
  particles,
  ...(parallel && {
    jobs: jobs.length,
    deferred, pipeline,
    fallbacks: jobs.filter((s) => s.worker === 'fallback').length,
    meanWaitMs: jobs.reduce((total, s) => total + (s.waitMs ?? 0), 0) / jobs.length,
  }),
  ...(inlet && { inlet: { ...inlet,
    poolHits: inlet.poolHits - inletStart.poolHits, sandHits: inlet.sandHits - inletStart.sandHits,
    misses: inlet.misses - inletStart.misses, workerElapsedMs: inlet.workerElapsedMs - inletStart.workerElapsedMs } }),
  processCpuMsPerFrame: (cpu.user + cpu.system) / 1000 / ticks,
  fixedBasinsP95Ms: samples.map(r => r.pool + r.sand)
    .sort((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1],
  rate,
  hour,
  ticks,
  all: stats(samples),
  ...(stages.length && {
    sandMeanMs: Object.fromEntries(stages.map((key) => [
      key, +(samples.reduce((total, row) => total + (row[key] ?? 0), 0) / samples.length).toFixed(3),
    ])),
  }),
  full: stats(samples.filter((v) => v.full)),
  hash: digest.digest('hex'),
  ...(physical && { physicalHash: physical.digest('hex') }),
  waterContacts: spray.contacts,
  droplets: spray.drips,
  cells: shore.cells.length,
  activeCells: shore.sectors.count,
}
console.log(report)
if (process.argv[2]) await writeFile(process.argv[2], JSON.stringify(report, null, 2))
