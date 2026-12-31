import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { Swash } from '../src/swash.js'
import { clearWave, sendWave } from '../src/sets.js'
import { poolState, unpackInlet } from '../src/pool-state.js'
import { swellTest } from './swell-fixture.mjs'

function digest(s) {
  const hash = createHash('sha256')
  const pool = s.pool, model = pool.model
  hash.update(JSON.stringify(poolState(pool)))
  for (const field of [
    model.depth, model.head, model.u, model.v, model.c,
    pool.previousDepth, pool.shear, pool.curl, pool.front, pool.waterline, pool.bytes,
    s.sand.model.depth, s.spring.model.depth, s.spring.foam, s.atlas.image.data,
    s.data, s.foam, s.nextFoam, s.previousHeight, s.currentFrames, s.contact.bytes,
  ]) hash.update(field)
  return hash.digest('hex')
}

swellTest('parallel pool retains contacts, clocks and the exact surface across interruptions', async t => {
  function createShore() {
    const shore = new Swash(false, true)
    shore.flow.bake()
    shore.installPool(false)
    shore.setParticles(false)
    return shore
  }
  const s = createShore()
  const player = { x: -5.83, z: 2.27 }
  // Hold actual transferred replies to force resets, local fallback and
  // contact before delivery. Keep the survey synchronous for exact comparison.
  let hold = false, release, initTransferred, inlet
  const worker = {
    postMessage(data, transfer) {
      const packet = structuredClone(data, { transfer })
      if (data.module) {
        initTransferred = [data.grid.mouth, data.grid.solid, data.bed, data.coeff, data.train]
          .every((view) => view.byteLength === 0)
        inlet = unpackInlet(packet.grid.mouth)
      }
      self.onmessage({ data: packet })
    },
    terminate() {},
  }
  globalThis.self = {
    postMessage(data, transfer) {
      const result = structuredClone(data, { transfer })
      const send = () => worker.onmessage({ data: result })
      if (hold) release = send
      else queueMicrotask(send)
    },
  }
  t.after(() => {
    clearWave()
    delete globalThis.self
  })
  await import('../src/pool-thread.js')
  s.enableBasins(() => worker)
  assert(initTransferred)
  assert.deepEqual(inlet, s.pool.mouth.map(({ i, angle, relax, factor }) => ({ i, angle, relax, factor })))
  assert(s.pool.weight.byteLength > 0)
  await Promise.resolve()
  s.parallel = { pipeline: true, start: () => null }
  async function replay(s, split) {
    const modelDepth = s.pool.model.depth
    s.reset()
    clearWave()
    assert(sendWave(1))
    const results = []
    const times = [1, 1.017, 1.05, 1.117, 1.156, 1.2, 1.241, 1.282, 1.326, 1.58, 1.622, 1.666, 1.72, 1.729, 1.812]
    for (const [j, time] of times.entries()) {
      hold = split && [3, 4, 6, 7].includes(j)
      const profile = {}
      const job = s.update(time, 12, player, split, profile)
      if (j === 3) s.bubbles(-8, -2, 0.66)
      if (j === 4) s.flushSurvey()
      if (j === 6) s.setParticles(true)
      if (j === 7) s.setParticles(false)
      if (split && j === 13) assert.equal(job, undefined) // One substep stays local.
      if (job) assert.equal(await job, true)
      if (job && hold) {
        assert.equal(profile.poolWorker, 'fallback')
        const before = digest(s)
        release()
        assert.equal(digest(s), before)
      } else if (split && ![0, 7, 9, 13].includes(j)) {
        assert.equal(profile.poolWorker, 'completed', 'frame ' + j)
      }
      if (j === 2) s.pool.splash(-8, -2, 0.9)
      assert.equal(s.pool.model.depth, modelDepth)
      results.push(digest(s))
    }
    return results
  }
  const serial = await replay(createShore(), false)
  assert.deepEqual(await replay(s, true), serial)
  hold = true
  const job = s.update(1.86, 12, player, true)
  s.reset()
  assert.equal(await job, false)
  const reset = digest(s)
  release()
  assert.equal(digest(s), reset)
  assert.equal(s.pool.time, null)
})
