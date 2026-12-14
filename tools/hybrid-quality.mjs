// Test the quality presets on a landscape phone using actual menu taps.
import { launch } from './browser.mjs'
import { writeFile, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
const inlet = process.argv.includes('--inlet')
const url = process.env.COVE_URL || 'http://127.0.0.1:3000/'
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy
const args = proxy && url.startsWith('https:') ? ['--proxy-server=' + new URL(proxy).origin] : []
const browser = await launch(args)
const dir = process.env.SCREENSHOTS || 'docs/surf/touch'
await mkdir(dir, { recursive: true })
try {
  const page = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 844, height: 390 },
  })
  const errors = [],
    maps = []
  const result = { url, errors, maps }
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('INVALID_')) errors.push(m.text().slice(0, 250))
  })
  page.on('response', (r) => {
    if (!r.ok()) errors.push(r.status() + ' ' + r.url())
    if (r.url().includes('/assets/gi-')) maps.push(new URL(r.url()).pathname)
  })
  page.setDefaultTimeout(180000)
  assert.equal((await page.context().cookies()).length, 0)
  result.link =
    url + '?quality=high&view=first&start=' + (inlet ? 'inlet&hour=13.65' : 'surf') + '&verify'
  await page.goto(result.link)
  await page.waitForFunction(() => {
    window.anua?.stop()
    return document.body.dataset.ready
  })
  const read = () =>
    page.evaluate(() => {
      const { view, renderer } = anua
      return {
        quality:
          document.querySelector('#high').getAttribute('aria-pressed') === 'true' ? 'High' : 'Mobile',
        gi: view.indirect.mode,
        lighting: view.lighting.mode,
        graphics: anua.graphics,
        size: [renderer.domElement.width, renderer.domElement.height],
        location: [anua.player.x, anua.player.z, anua.player.third],
        grid: view.ground.target.width,
        poolWidth: view.swash.pool.w,
        bytes: view.indirect.bytes,
        gl: renderer.getContext().getError(),
      }
    })
  const tap = (id) => page.locator('#' + id).tap()
  result.initial = await read()
  console.log(result.initial)
  assert.equal(result.initial.gi, 'off')
  assert.deepEqual(result.initial.location, inlet ? [-6.9, -4.05, false] : [-1.4, -0.69, false])
  assert.equal(result.initial.quality, 'High')
  assert.deepEqual(maps, [])
  await page.screenshot({ path: dir + (inlet ? '/inlet.png' : '/surf.png') })
  await tap('settings')
  await tap('waterTab')
  const render = () => page.evaluate(() => anua.advance(0.06))
  const noOverflow = () => page.locator('#panel').evaluate((el) => el.clientWidth === el.scrollWidth)
  assert(await noOverflow())
  await page.screenshot({ path: dir + '/water.png' })
  const passes = await page.evaluate(() => anua.view.caustics.passes)
  assert(result.initial.graphics.wavelets === 2)
  await tap('wave1')
  await render()
  assert.equal((await read()).graphics.wavelets, 1)
  assert((await page.evaluate(() => anua.view.water.wavelets.stats.steps)) > 0)
  const afterSoft = await page.evaluate(() => anua.view.caustics.passes)
  await tap('wave0')
  await tap('mist0')
  await tap('rays0')
  await tap('mirror0')
  await page.locator('#foam').fill('125')
  await render()
  result.waterToggles = await read()
  assert.equal(result.waterToggles.gl, 0)
  assert.deepEqual(result.waterToggles.graphics, {
    wavelets: 0,
    foam: 1.25,
    caustics: 0,
    mist: false,
    reflections: 0,
  })
  assert.equal(await page.evaluate(() => anua.view.caustics.passes), afterSoft)
  assert(afterSoft > passes)
  assert.equal(await page.evaluate(() => anua.view.water.wavelets.stats.steps), 0)
  assert.equal(await page.evaluate(() => anua.view.water.haze.count), 0)
  await tap('graphicsReset')
  await render()
  assert.equal(await page.evaluate(() => anua.view.caustics.passes), afterSoft + 1)
  assert((await page.evaluate(() => anua.view.water.wavelets.stats.steps)) > 0)
  await tap('graphicsTab')
  assert(await noOverflow())
  await page.screenshot({ path: dir + '/graphics.png' })
  await tap('mobile')
  await render()
  result.mobile = await read()
  assert.equal(result.mobile.gi, 'off')
  assert.equal(result.mobile.poolWidth, 60)
  assert.equal(result.initial.poolWidth, 80)
  assert.deepEqual(result.mobile.graphics, {
    wavelets: 2,
    foam: 1,
    caustics: 1,
    mist: true,
    reflections: 1,
  })
  assert.deepEqual(maps, [])
  await tap('giCompact')
  await page.waitForFunction(() => anua.view.indirect.mode === 'compact')
  await render()
  result.compact = await read()
  assert.equal(result.compact.grid, 64)
  await tap('high')
  await render()
  result.kept = await read()
  assert.equal(result.kept.quality, 'High')
  assert.equal(result.kept.gi, 'compact')
  await tap('giFull')
  await page.waitForFunction(() => anua.view.indirect.mode === 'full')
  await render()
  result.full = await read()
  assert.equal(result.full.grid, 128)
  await tap('giOff')
  await render()
  result.restored = await read()
  assert.equal(result.restored.gi, 'off')
  assert.equal(result.restored.poolWidth, 80)
  assert.equal(result.restored.bytes, result.initial.bytes)
  assert.deepEqual(maps.slice().sort(), ['/assets/gi-bounce.png', '/assets/gi-shape.png'])
  for (const state of [result.mobile, result.compact, result.kept, result.full, result.restored]) {
    assert.equal(state.lighting, 'advanced')
    assert.equal(state.gl, 0)
  }
  assert.deepEqual(errors, [])
  console.log('Surf link and touch choices passed', maps, result.restored)
  await writeFile(dir + '/quality.json', JSON.stringify(result, null, 2) + '\n')
} finally {
  await browser.close()
}
