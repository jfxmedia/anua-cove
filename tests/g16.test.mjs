import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { isArc, measure, pair } from '../tools/g16/measure.js'
import { snapshot, station } from '../tools/g16/server.mjs'
import { summarize, walkProfile } from '../src/telemetry.js'

function walk(ms = 20) {
  const frames = Array(40000 / ms).fill(ms)
  const samples = frames.map((_, i) => ({
    at: (i * ms) / 1000,
    shoreMs: 1,
    shoreUpdated: true,
    draws: 10,
    triangles: 5000,
    effectsMs: 1,
    callbackMs: 4,
    gpu: { exposure: 0.3, unknown: 1 },
  }))
  return {
    driver: 'ANGLE (Intel, Intel(R) Arc(TM) Graphics (0x00007D55), D3D11)',
    gi: 'Off',
    view: 'First person',
    resolution: '1280 × 720',
    scale: 1,
    seconds: 40,
    shoreImplementation: 'WebAssembly',
    gpuTimerAvailable: true,
    ...summarize(frames),
    sections: walkProfile(frames, samples),
    browser: 'private',
    frameIntervalsMs: frames,
  }
}
function build(t) {
  const root = mkdtempSync(join(tmpdir(), 'anua-g16-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const dir of ['assets', 'water']) mkdirSync(join(root, dir))
  const html =
    '<canvas id="scene"></canvas><button id="benchmark"></button><script type="module" crossorigin src="/assets/index-a.js"></script><link href="/assets/index-a.css">'
  writeFileSync(join(root, 'index.html'), html)
  writeFileSync(
    join(root, 'water/index.html'),
    '<base href="/">' + html.replace('assets/index-a.js', 'water/app-0123456789abcdef.js'),
  )
  for (const file of [
    'assets/index-a.js',
    'assets/index-a.css',
    'assets/leaf.webp',
    'mark.svg',
    'water/app-0123456789abcdef.js',
    'assets/dev.js',
    '.env',
  ])
    writeFileSync(join(root, file), file)
  return root
}

test('only verified Arc walks with matching settings are compared', () => {
  const a = walk(),
    b = walk(16)
  for (const value of [
    null,
    'ANGLE (NVIDIA, GeForce RTX 4090)',
    'ANGLE (Intel, Intel(R) UHD)',
    'Intel Arc SwiftShader',
    'Intel Arc\n',
    'Intel Arc NVIDIA',
    'WebKit WebGL',
  ])
    assert.equal(isArc(value), false)
  for (const change of [
    { seconds: 45 },
    { mean: 10 },
    { fps: 0 },
    { scale: 0.8 },
    { gi: 'On' },
    { driver: 'Intel Xe' },
    { resolution: '1920 × 1080' },
    { view: 'Third person' },
  ])
    assert.throws(() => measure({ ...a, ...change }))
  for (const change of [
    { driver: 'Intel Arc Graphics' },
    { resolution: '1281 × 720' },
    { gpuTimerAvailable: false },
    { shoreImplementation: 'JavaScript' },
  ])
    assert.throws(() => pair([a, { ...b, ...change }]))
  const result = pair([measure(a), measure(b)])
  assert.deepEqual(result.delta, { fps: 25, mean: -20, p95: -20 })
  assert(!/private|frameIntervalsMs|unknown/.test(JSON.stringify(result)))
})

test('each staged build freezes the standard or water bundle and its assets', (t) => {
  const root = build(t)
  const original = snapshot(root),
    water = snapshot(join(root, 'water'))
  assert.notEqual(original.hash, water.hash)
  assert.equal(original.hash, snapshot(root).hash)
  assert(!original.entries.has('assets/dev.js'))
  assert(!original.entries.has('.env'))
  assert(!original.entries.has('water/app-0123456789abcdef.js'))
  const study = water.entries.get('index.html').toString()
  assert(!study.includes('<base'))
  assert(study.includes('data-game="./water/app-0123456789abcdef.js"'))
  writeFileSync(join(root, 'assets/leaf.webp'), 'different')
  assert.notEqual(snapshot(root).hash, original.hash)
  assert.equal(original.entries.get('assets/leaf.webp').toString(), 'assets/leaf.webp')
  symlinkSync(join(root, '.env'), join(root, 'assets/map.png'))
  assert.throws(() => snapshot(root))
})

test('the browser can submit one complete pair to the current job and cannot read results', async (t) => {
  const root = build(t)
  const received = []
  const app = station((value) => received.push(value))
  app.queue(root)
  const server = createServer(app.handle)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port + '/g16/'
  const job = () => fetch(base + 'job').then((r) => r.json())
  const { key, builds } = await job()
  const result = JSON.stringify([walk(), walk()])
  const send = (body = result, site = 'same-origin', id = key) =>
    fetch(base + id + '/report', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': site },
      body,
    }).then((r) => r.status)
  assert.equal(builds[0], builds[1])
  for (const path of [
    '',
    key + '/1/?bench&verify',
    key + '/0/assets/index-a.js',
    'tools/g16/load.js',
    'src/walk-report.js',
  ])
    assert.equal((await fetch(base + path)).status, 200, path)
  for (const path of [
    'results',
    key + '/report',
    key + '/0/.env',
    key + '/0/assets/dev.js',
    'tools/g16/server.mjs',
  ])
    assert.equal((await fetch(base + path)).status, 404, path)
  assert.equal(await send(result, 'cross-site'), 400)
  assert.equal(await send('[]'), 400)
  assert.equal(await send('x'.repeat(27001)), 400)
  assert.equal(received.length, 0)
  assert.equal(await send(), 204)
  assert.equal(await send(), 409)
  assert.equal(received.length, 1)
  assert.deepEqual(received[0].builds, builds)
  assert(!JSON.stringify(received).includes('private'))
  assert.deepEqual(await job(), { key, builds, done: true })
  app.queue(root)
  assert.notEqual((await job()).key, key)
  assert.equal(await send(), 405)
  assert.equal((await fetch(base + key + '/0/')).status, 404)
})
