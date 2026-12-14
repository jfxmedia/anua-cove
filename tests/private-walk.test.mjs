import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { privateReport, reportPath, siteOrigin } from '../src/walk-report.js'
import { takeInvitation, submitWalk } from '../src/private-walk.js'
import worker from '../worker/walks.js'
import { walkProfile } from '../src/telemetry.js'

const ticket = '1'.repeat(32)
const hash = createHash('sha256').update(ticket).digest('hex')
const endpoint = siteOrigin + reportPath
function fakeRun() {
  const sections = walkProfile(
    [20, 20],
    [1, 35].map((at) => ({
      at,
      shoreMs: 2,
      callbackMs: 8,
      effectsMs: 1,
      triangles: 5000,
      draws: 20,
      mirror: true,
      shoreUpdated: true,
      gpu: { exposure: 0.5, mirror: 0.4, custom: 'secret' },
    })),
  )
  return {
    frames: 2,
    fps: 50,
    mean: 20,
    p95: 20,
    seconds: 40,
    driver: 'Synthetic test device',
    resolution: '800 × 600',
    browser: 'secret',
    timestamp: 'secret',
    shoreImplementation: 'WebAssembly',
    view: 'First person',
    gpuTimerAvailable: true,
    sections,
    frameIntervalsMs: ['secret'],
  }
}
function setup() {
  const db = new Map([['invite-' + hash, 'walk']])
  const env = {
    WALKS: {
      async get(key) {
        return db.get(key)
      },
      async put(key, value, opts) {
        assert.equal(opts.expirationTtl, 3600)
        db.set(key, value)
      },
      async delete(key) {
        db.delete(key)
      },
    },
  }
  return { db, env }
}
function post(body, code = ticket, origin = siteOrigin) {
  return new Request(endpoint, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json', 'X-Cove-Walk': code },
    body,
  })
}
test('the public page, offline export and verification parameters never opt in', () => {
  const location = { origin: siteOrigin, pathname: '/', search: '', hash: '' }
  const calls = []
  const history = {
    replaceState(...args) {
      calls.push(args)
    },
  }
  assert.equal(takeInvitation(location, history), null)
  location.hash = '#walk=' + ticket
  assert.equal(takeInvitation({ ...location, origin: 'null' }, history), null)
  assert.equal(takeInvitation({ ...location, search: '?bench' }, history), null)
  assert.equal(takeInvitation({ ...location, hash: '#walk=a' }, history), null)
  assert.equal(takeInvitation(location, history), ticket)
  assert.deepEqual(calls, [[null, '', '/']])
})
test('report is filtered on both sides, expires after an hour, and has no public read path', async () => {
  const { env, db } = setup()
  const run = fakeRun()
  assert.equal(
    await submitWalk(ticket, run, async (path, req) => {
      assert.equal(path, reportPath)
      assert.equal(req.credentials, 'omit')
      assert.equal(req.referrerPolicy, 'no-referrer')
      assert.equal(req.redirect, 'error')
      assert(!req.body.includes('secret'))
      assert(!req.body.includes(ticket))
      const body = JSON.parse(req.body)
      body.url = 'secret'
      body.sections.trail.unexpected = 'secret'
      const r = new Request(endpoint, { ...req, body: JSON.stringify(body) })
      r.headers.set('Origin', siteOrigin)
      return worker.fetch(r, env)
    }),
    true,
  )
  assert.equal(db.size, 1)
  const stored = db.get('walk-' + hash)
  assert.deepEqual(JSON.parse(stored), privateReport(run))
  assert(!stored.includes('secret'))
  assert.equal((await worker.fetch(new Request(endpoint), env)).status, 404)
  assert.equal((await worker.fetch(post(JSON.stringify(run)), env)).status, 403)
})
test('unexpected data, a foreign origin, a wrong ticket or cancellation cannot store a report', async () => {
  const { env, db } = setup()
  const run = fakeRun()
  const body = JSON.stringify(run)
  for (const req of [
    post('bad'),
    post('{}'),
    post(body, ticket, 'https://invalid.example'),
    post(body, 'f'.repeat(32)),
    post(body, 'x'),
    post(JSON.stringify({ ...run, frames: 500 })),
    post(JSON.stringify({ ...run, seconds: 0 })),
    post(' '.repeat(12290)),
    post(JSON.stringify({ ...run, mean: 'bad' })),
  ]) {
    assert((await worker.fetch(req, env)).status >= 400)
  }
  assert.equal(db.size, 1)
  assert(db.has('invite-' + hash))
})

test('Chrome no-referrer POST needs same-origin Fetch Metadata when the Origin is null', async () => {
  const { env } = setup()
  const request = post(JSON.stringify(fakeRun()), ticket, 'null')
  assert.equal((await worker.fetch(request.clone(), env)).status, 404)
  request.headers.set('Sec-Fetch-Site', 'cross-site')
  assert.equal((await worker.fetch(request.clone(), env)).status, 404)
  request.headers.set('Sec-Fetch-Site', 'same-origin')
  request.headers.set('Sec-Fetch-Mode', 'same-origin')
  assert.equal((await worker.fetch(request, env)).status, 204)
})
