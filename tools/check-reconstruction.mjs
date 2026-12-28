// Numeric browser check (no rendered previews). Serve the built game locally.
import assert from 'node:assert/strict'
import { launchGpu } from './browser.mjs'
const origin = 'http://127.0.0.1:' + (process.env.PORT || 3000)
assert.equal(new URL(origin).hostname, '127.0.0.1')
const extra = new URLSearchParams((process.env.EXTRA || '').replace(/^[?&]/, ''))
for (const [key, value] of extra)
  assert(
    ['gpuFoliage', 'clusterLod', 'adaptiveWater'].includes(key) && ['0', '1'].includes(value),
    'Unsupported extra ' + key,
  )
const browser = await launchGpu(),
  errors = []
try {
  const pc = process.env.PC === '1'
  const page = await browser.newPage({
    viewport: { width: 192, height: 288 },
    deviceScaleFactor: 1,
    isMobile: !pc,
    hasTouch: !pc,
  })
  page.setDefaultTimeout(process.env.CLIP_PI === '1' ? 540000 : 240000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.route('**/*', (r) => {
    const url = new URL(r.request().url())
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return r.continue()
    errors.push('Unexpected request ' + url.pathname)
    return r.abort()
  })
  await page.addInitScript(() =>
    new MutationObserver((_, o) => {
      if (document.body?.dataset.ready === 'true') {
        anua.stop()
        o.disconnect()
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-ready'] }),
  )
  await page.goto(
    origin + (pc ? '/pc/' : '/gpu/') + '?verify&msaa=1&upscale=reconstruct&stats=0&' + extra,
  )
  await page.waitForFunction(
    () => document.body.dataset.ready === 'true' || document.querySelector('#state a'),
  )
  assert.equal(
    await page.getAttribute('body', 'data-ready'),
    'true',
    JSON.stringify(errors) + ' ' + (await page.locator('#state').textContent()),
  )
  const result = await page.evaluate(async () => {
    const v = anua.view,
      capture = async () => {
        await anua.renderer.settle()
        return v.reconstruction.inspect()
      }
    const scale = document.getElementById('renderScale')
    scale.value = '75'
    scale.dispatchEvent(new Event('change'))
    for (const id of ['waterMesh', 'waterParticles', 'waterParticleEffects'])
      if (document.getElementById(id).checked) document.getElementById(id).click()
    const step = (t, offset = 0, yaw = 0.83, h = 12) =>
      anua.frame(-8.7 + offset, -3.6, yaw, -0.2, t, h)
    step(4)
    const cold = await capture()
    step(4.03)
    const hold = await capture()
    step(4.06, 0.05, 0.85)
    const move = await capture()
    step(4.09, 0.05, -2.4)
    const cut = await capture()
    v.reset()
    step(4.1, 0.05, -2.4)
    const reset = await capture()
    step(4.13, 0.05, -2.4, 16)
    const hour = await capture()
    return {
      driver: anua.driver,
      route: location.pathname,
      adaptiveWater: v.water.adaptive,
      gpuFoliage: v.gpuFoliage,
      gpuFoliageDraws: v.gpuFoliageDraws,
      clusterLod: v.clusterLod,
      samples: v.samples,
      legacyTemporal: v.temporal,
      active: v.reconstruction.active,
      motionOnly: !!v.motion,
      nominalRestored: v.reconstruction.nominalProjection === null,
      cold,
      hold,
      move,
      cut,
      reset,
      hour,
    }
  })
  console.log(JSON.stringify(result))
  assert.deepEqual(errors, [])
  assert.equal(result.route, pc ? '/pc/' : '/gpu/')
  for (const key of ['gpuFoliage', 'clusterLod', 'adaptiveWater'])
    assert.equal(result[key], extra.get(key) === '1', key)
  if (result.gpuFoliage) assert(result.gpuFoliageDraws > 0, 'no indirect forest draws')
  assert.equal(result.samples, 0)
  assert.equal(result.legacyTemporal, false)
  assert(result.active && !result.motionOnly && result.nominalRestored)
  assert.deepEqual(result.hold.input, [144, 216])
  for (const f of [result.cold, result.hold, result.move, result.cut, result.reset, result.hour]) {
    assert.equal(
      f.tags.reduce((a, b) => a + b, 0),
      f.width * f.height,
    )
    assert.equal(f.reuse[0], 0)
    assert.equal(f.reuse[4], 0)
  }
  for (const f of [result.cold, result.cut, result.reset, result.hour])
    assert.equal(
      f.reuse.reduce((a, b) => a + b, 0),
      0,
      'invalid frame reused history',
    )
  assert(result.hold.tags[4] > 50, 'no reactive water')
  assert(result.hold.reuse[1] > 50, 'no stable visible terrain history')
  assert(result.hold.reuse[2] > 5, 'no independently moving hull history')
  assert(result.move.reuse[1] > 50 && result.move.reuse[2] > 5, 'motion lost terrain or hull history')
  assert.notDeepEqual(result.cold.jitter, result.hold.jitter)
} finally {
  await browser.close()
}
