// One opt-in route smoke. SwiftShader confirms a real browser worker + island
// render path; its timings are not performance evidence for a physical phone.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { launchGpu } from './browser.mjs'
const origin = 'http://127.0.0.1:45886', root = resolve('dist')
const browser = await launchGpu(), errors = []
try {
  const page = await browser.newPage({ hasTouch: true, isMobile: true,
    viewport: { width: 216, height: 384 }, deviceScaleFactor: 1 })
  page.setDefaultTimeout(240000)
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/*', async route => {
    const u = new URL(route.request().url())
    if (u.protocol === 'blob:') return route.continue()
    const path = resolve(root, '.' + (u.pathname.endsWith('/') ? u.pathname + 'index.html' : u.pathname))
    if (u.origin !== origin || !path.startsWith(root + '/') || u.pathname.startsWith('/api/'))
      return route.abort()
    return route.fulfill({ path })
  })
  await page.goto(origin + '/gpu/?verify&inletForecast=1&stats=0')
  await page.waitForFunction(() => document.body.dataset.ready && window.anua?.view.swash.inletForecast)
  const result = await page.evaluate(async () => {
    const { view, player } = anua
    anua.stop()
    const start = anua.t, swash = view.swash, f = swash.inletForecast
    let t = start
    // Exercise actual coupled survey/atlas, not just the cache facade. A
    // short controlled display interval lets the transferable worker reply.
    for (let i = 1; i <= 36; i++) {
      t = start + i / 30
      if (i === 13) swash.sand.splash(-1.59, 0.5, 0.7)
      swash.update(t, 12, player)
      await new Promise(r => setTimeout(r, 30))
    }
    anua.frame(player.x, player.z, player.yaw, player.pitch, t, 12)
    return { route: location.pathname, renderer: anua.driver, stats: { ...f.stats },
      poolSteps: swash.pool.stats.steps, sandSteps: swash.sand.stats.steps, t,
      poolClock: swash.pool.time, sandClock: swash.sand.time }
  })
  assert.equal(result.route, '/gpu/')
  assert.ok(result.stats.poolHits > 0 && result.stats.sandHits > 0)
  assert.ok(!result.stats.circuitOpen)
  for (const key of ['poolClock', 'sandClock']) assert.ok(Math.abs(result[key] - result.t) <= 1 / 30)
  assert.deepEqual(errors, [])
  console.log(JSON.stringify(result))
} finally { await browser.close() }
