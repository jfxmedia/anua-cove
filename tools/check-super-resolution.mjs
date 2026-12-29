// Numeric checks for live gear-menu changes. Run against the local build, with PC=1 for /pc/.
import assert from 'node:assert/strict'
import { launchGpu } from './browser.mjs'

const pc = process.env.PC === '1'
const origin = 'http://127.0.0.1:' + (process.env.PORT || 3000)
assert.equal(new URL(origin).hostname, '127.0.0.1')
const route = pc ? '/pc/' : '/gpu/'
const browser = await launchGpu()
const errors = []
try {
  const page = await browser.newPage({
    // Exercise the full menu layout while keeping software rendering at 192 × 288.
    viewport: { width: 320, height: 480 },
    deviceScaleFactor: 0.6,
    isMobile: !pc,
    hasTouch: !pc,
  })
  page.setDefaultTimeout(process.env.CLIP_PI === '1' ? 540000 : 240000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.route('**/*', (request) => {
    const url = new URL(request.request().url())
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return request.continue()
    errors.push('Unexpected request ' + url.pathname)
    return request.abort()
  })
  await page.addInitScript(() =>
    new MutationObserver((_, observer) => {
      if (document.body?.dataset.ready === 'true') {
        window.anua?.stop()
        observer.disconnect()
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-ready'] }),
  )
  await page.goto(origin + route + '?verify&stats=0')
  await page.waitForFunction(
    () => document.body.dataset.ready === 'true' || document.querySelector('#state a'),
    null, { polling: 100 },
  )
  assert.equal(
    await page.getAttribute('body', 'data-ready'),
    'true',
    JSON.stringify(errors) + ' ' + (await page.locator('#state').textContent()),
  )
  assert.equal(new URL(page.url()).pathname, route)
  assert.match(await page.locator('#resolution').textContent(), /WebGPU/)
  page.setDefaultTimeout(30000)
  // A software adapter can wait for presentation long after the game is
  // ready. Keep UI activation independent of the paused animation loop.
  await page.locator('#gear').evaluate(button => button.click())
  await page.locator('#settings').evaluate(button => button.click())
  const mode = page.locator('#superResolution')
  const scale = page.locator('#renderScale')
  assert(await mode.isVisible())
  assert.equal(await page.locator('#mobileGraphics').isVisible(), !pc)
  const output = await page.evaluate(() => [anua.renderer.domElement.width, anua.renderer.domElement.height])
  const states = []
  async function check(name, percent) {
    const state = await page.evaluate(() => {
      const { view, renderer } = anua
      return {
        output: [renderer.domElement.width, renderer.domElement.height],
        samples: view.samples,
        active: !!view.reconstruction?.active,
        bytes: view.reconstruction?.bytes ?? 0,
      }
    })
    const temporal = name !== 'native' && name !== 'custom'
    assert.equal(await mode.inputValue(), name)
    assert.equal(await scale.inputValue(), String(percent))
    assert.deepEqual(state.output, output)
    assert.equal(state.samples, temporal ? 0 : 4)
    assert.equal(state.active, temporal)
    assert.equal(state.bytes > 0, temporal)
    states.push([name, percent, state.samples, state.bytes])
  }
  let t = 4
  async function step(offset = 0, yaw = 0.83) {
    const frame = await page.evaluate(async ({ t, offset, yaw }) => {
      anua.frame(-8.7 + offset, -3.6, yaw, -0.2, t, 12)
      await anua.renderer.settle()
      return anua.view.reconstruction?.inspect() ?? null
    }, { t, offset, yaw })
    t += 0.03
    assert.deepEqual(errors, [])
    return frame
  }

  await check('native', 100)
  await page.evaluate(() => {
    for (const id of ['waterMesh', 'waterParticles', 'waterParticleEffects']) {
      const input = document.getElementById(id)
      if (input.checked) input.click()
    }
  })
  // Cross the MSAA / temporal boundary at the very same target size.
  await scale.selectOption('75')
  await check('custom', 75)
  assert.equal(await step(), null)
  await mode.selectOption('quality')
  await check('quality', 75)
  const first = await step()
  const move = await step(0.05, 0.85)
  const cut = await step(0.05, -2.4)
  assert.deepEqual(first.input, output.map((n) => Math.round(n * 0.75)))
  assert(first.reuse.every((n) => n === 0))
  assert(move.reuse[1] > 50 && move.reuse[2] > 5, 'missing terrain or hull history in motion')
  assert(move.tags[4] > 50 && move.reuse[4] === 0, 'reactive water must use current samples')
  assert(cut.reuse.every((n) => n === 0), 'camera cut retained history')

  await scale.selectOption('80')
  await check('custom', 80)
  assert.equal(await step(), null)
  for (const [name, percent] of [['ultra', 85], ['balanced', 67], ['performance', 50]]) {
    await mode.selectOption(name)
    await check(name, percent)
    const frame = await step()
    assert.deepEqual(frame.input, output.map((n) => Math.round(n * percent / 100)))
    assert(frame.reuse.every((n) => n === 0), name + ' retained stale history')
  }
  await mode.selectOption('native')
  await check('native', 100)
  assert.equal(await step(), null)
  await mode.selectOption('quality')
  await scale.selectOption('100')
  await check('native', 100)
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ route, driver: await page.evaluate(() => anua.driver), output, states }))

  // Ordinary play reads storage. Seed the browser profile, load the first
  // real frame in that mode, then switch back through the actual controls.
  if (process.env.RETURNING === '1') {
    page.setDefaultTimeout(process.env.CLIP_PI === '1' ? 540000 : 240000)
    await page.evaluate(() => {
      localStorage.setItem('anua.renderScale', '67')
      localStorage.setItem('anua.superResolution', 'balanced')
    })
    await page.goto(origin + route)
    await page.waitForFunction(() => document.body.dataset.ready || document.querySelector('#state a'),
      null, { polling: 100 })
    assert.equal(await page.getAttribute('body', 'data-ready'), 'true', JSON.stringify(errors))
    assert.equal(await mode.inputValue(), 'balanced')
    assert.equal(await scale.inputValue(), '67')
    assert.match(await page.locator('#internal').textContent(), /Temporal reconstruction/)
    await mode.evaluate(select => {
      select.value = 'native'
      select.dispatchEvent(new Event('change'))
    })
    assert.deepEqual(await page.evaluate(() => [
      localStorage.getItem('anua.renderScale'), localStorage.getItem('anua.superResolution'),
    ]), ['100', 'native'])
    assert.deepEqual(errors, [])
    console.log('Saved Balanced loaded and Native persisted')
  }
} finally {
  await browser.close()
}
