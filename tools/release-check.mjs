// Signed-out smoke test for the public Worker and its daylight deep link.
import { launch } from './browser.mjs'
import assert from 'node:assert/strict'
import { writeFile, readFile, mkdir } from 'node:fs/promises'
const args = []
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy
if (proxy) args.push('--proxy-server=' + new URL(proxy).origin)
const browser = await launch(args)
const folder = 'docs/swim/release'
const url = 'https://anua-cove.jesf777.workers.dev/?view=first&start=rollers&hour=9.5'
await mkdir(folder, { recursive: true })
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } })
  page.setDefaultTimeout(210000)
  const errors = [],
    requests = []
  const ctx = page.context()
  assert.equal((await ctx.cookies()).length, 0)
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('INVALID_OPERATION')) {
      errors.push(m.text().slice(0, 250))
      console.log(m.text().slice(0, 250))
    }
  })
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  page.on('requestfailed', (r) => {
    errors.push(r.failure()?.errorText)
  })
  page.on('response', (r) => {
    const u = new URL(r.url())
    if (!r.ok() || u.host !== new URL(url).host) errors.push(r.status() + ' ' + u.pathname)
    requests.push(u.pathname)
  })
  const r = await page.goto(url + '&verify', { waitUntil: 'domcontentloaded' })
  assert.equal(r.status(), 200)
  assert.equal(page.url(), url + '&verify')
  assert((await r.body()).equals(await readFile('dist/index.html')))
  await page.waitForFunction(() => {
    window.anua?.stop()
    return document.body.dataset.ready === 'true'
  })
  const start = await page.evaluate(() => {
    const { renderer, driver, player, view } = window.anua
    const gl = renderer.getContext()
    const result = {
      driver,
      renderer: 'Three.js r187 · WebGL 2',
      size: [gl.drawingBufferWidth, gl.drawingBufferHeight],
      clock: document.getElementById('time').textContent,
      lighting: view.lighting.mode,
      gi: view.indirect.mode,
      graphics: anua.graphics,
      shallowWater: { ...view.swash.pool.stats },
      wavelets: { ...view.water.wavelets.stats },
      caustics: view.caustics.passes,
      hasLocalProbePass: 'ground' in view,
      probeBytes: view.indirect.bytes,
      poolWidth: view.swash.pool.w,
      hasControls: !!document.querySelector(
        '#giFull, #giOff, #graphicsPage, #waterPage, #graphicsTab, #waterTab, #scale, #foam, #high, #mobile',
      ),
      player: [player.x, player.z, player.yaw, player.third],
      movingPasses: view.shadows.passes.moving,
      desktopCanvas: document.querySelectorAll('#scene').length,
      landscapeButtonVisible: !!document.getElementById('landscape').offsetWidth,
      glError: gl.getError(),
      programs: renderer.info.programs.length,
    }
    document.body.classList.add('clean')
    return result
  })
  console.log('Ready', requests.length, start)
  assert.equal(start.gi, 'off')
  assert.equal(start.hasLocalProbePass, false)
  assert.equal(start.hasControls, false)
  assert(start.caustics > 0)
  assert.deepEqual(start.graphics, { caustics: 2, reflections: 2, wavelets: 2, mist: true, foam: 1.5 })
  assert(requests.includes('/assets/swell.png') && !requests.some((url) => url.includes('/assets/gi-')))
  assert.equal(start.glError, 0)
  assert.equal(start.desktopCanvas, 1)
  assert.equal(start.landscapeButtonVisible, false)
  assert.deepEqual(start.size, [960, 540])
  assert.equal(start.poolWidth, 80)
  assert.equal(start.lighting, 'advanced')
  assert(start.wavelets.steps >= 100 && start.wavelets.drops > 0)
  assert.deepEqual(start.player, [-2.68, 0.85, -0.53, false])
  assert.equal(start.clock, '09:30')
  assert(requests.includes('/assets/light.png') && requests.includes('/assets/sky.webp'))
  await page.evaluate(() => {
    document.getElementById('hud').hidden = true
  })
  await page.screenshot({ path: folder + '/live.png' })
  {
    assert(start.shallowWater.steps > 230 && start.shallowWater.addedFoam > 0)
    await page.keyboard.press('f')
    start.stone = await page.evaluate(() => {
      anua.advance(0.18)
      anua.advance(0.18)
      anua.advance(0.18)
      anua.advance(0.18)
      const {
        player,
        view: {
          swash: { pool },
        },
      } = anua
      return { splashes: player.splashes, hits: pool.stats.impacts, steps: pool.stats.steps }
    })
    console.log('Drop', start.stone)
    assert(start.stone.splashes === 1 && start.stone.hits === 0)
  }
  await page.keyboard.press('r')
  await page.keyboard.press('v')
  await page.keyboard.down('w')
  await page.mouse.move(427, 269)
  await page.mouse.down()
  await page.mouse.move(476, 305, { steps: 3 })
  await page.mouse.up()
  const end = await page.evaluate(() => {
    const { player: p, view, renderer } = anua
    const yaw = p.yaw
    anua.advance(0.55)
    return {
      x: p.x,
      z: p.z,
      third: p.third,
      yaw,
      travel: p.distance,
      movingPasses: view.shadows.passes.moving,
      glError: renderer.getContext().getError(),
    }
  })
  await page.keyboard.up('w')
  assert(end.travel > 0.6 && end.z < 13.5 && end.third && Math.abs(end.yaw + 0.027) > 0.06)
  assert(end.movingPasses > start.movingPasses)
  assert.equal(end.glError, 0)
  // A tall, narrow desktop window must remain an ordinary desktop view.
  await page.setViewportSize({ width: 440, height: 700 })
  await page.waitForFunction(() => document.getElementById('scene').width === 440)
  const narrow = await page.evaluate(() => ({
    desktop: !document.body.classList.contains('touch'),
    turned: document.body.classList.contains('turned'),
    landscapeButtonVisible: !!document.getElementById('landscape').offsetWidth,
    canvas: [document.getElementById('scene').width, document.getElementById('scene').height],
  }))
  assert.deepEqual(narrow, {
    desktop: true,
    turned: false,
    landscapeButtonVisible: false,
    canvas: [440, 700],
  })
  const report = {
    narrow,
    url,
    verifiedAt: new Date().toISOString(),
    chromium: browser.version(),
    freshContext: true,
    signedIn: false,
    requests: requests.length,
    errors,
    start,
    end,
  }
  assert.deepEqual(errors, [])
  await writeFile(folder + '/public.json', JSON.stringify(report, null, 2))
  console.log('Live movement', end)
  await page.close()
} finally {
  await browser.close()
}
