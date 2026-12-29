// Real game on a portrait touch viewport. The second attempt denies both
// optional browser APIs to test the rotated fallback and multitouch.
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { launch } from './browser.mjs'
const url = process.env.COVE_URL || 'http://127.0.0.1:3000/'
const retired =
  '?verify&quality=mobile&lighting=standard&gi=full&scale=30&foam=50&wavelets=off&mist=off&reflections=off&caustics=off'
const dir = process.env.SCREENSHOTS || 'docs/high/touch'
const args = []
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy
if (proxy && url.startsWith('https:')) args.push('--proxy-server=' + new URL(proxy).origin)
const browser = await launch(args)
const portrait = { width: 390, height: 844 },
  wide = { width: 844, height: 390 }
const report = { url, browser: browser.version(), errors: [] }
try {
  await mkdir(dir, { recursive: true })
  const page = await browser.newPage({ viewport: portrait, isMobile: true, hasTouch: true })
  page.setDefaultTimeout(180000)
  page.on('pageerror', (e) => {
    report.errors.push(e.message)
    console.log(e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') {
      report.errors.push(m.text())
      console.log(m.text().slice(0, 240))
    }
  })
  page.on('response', (r) => {
    if (!r.ok()) report.errors.push(r.status() + ' ' + r.url())
  })
  const state = () =>
    page.evaluate(() => {
      const el = (id) => document.getElementById(id),
        canvas = el('scene'),
        rect = canvas.getBoundingClientRect()
      return {
        viewport: [innerWidth, innerHeight],
        size: [canvas.width, canvas.height],
        lighting: anua.view.lighting.mode,
        gi: anua.view.indirect.mode,
        water: anua.graphics,
        poolWidth: anua.view.swash.pool.w,
        hasControls: !!document.querySelector(
          '#giFull, #giOff, #graphicsTab, #waterTab, #graphicsPage, #waterPage, #scale, #foam, #high, #mobile',
        ),
        hasSwitches: !!(
          anua.view.selectGI ||
          anua.view.graphics ||
          anua.view.lighting.choose ||
          anua.view.water.wavelets.choose
        ),
        aspect: anua.view.camera.aspect,
        turned: document.body.classList.contains('turned'),
        button: !!el('landscape').offsetWidth,
        full: !!document.fullscreenElement,
        exit: el('fullscreen').getAttribute('aria-label'),
        bounds: [rect.x, rect.y, rect.width, rect.height].map(Math.round),
        x: anua.player.x,
        z: anua.player.z,
        yaw: anua.player.yaw,
        pitch: anua.player.pitch,
        forward: anua.read().forward,
        lift: anua.player.lift,
      }
    })
  const tap = async (id) => {
    if (await page.locator('#quick[inert] #' + id).count()) await page.tap('#gear')
    await page.tap('#' + id)
  }
  const shot = (name) => page.screenshot({ path: dir + '/' + name + '.png' })
  await page.goto(url + retired)
  await page.waitForFunction(() => {
    window.anua?.stop()
    return document.body.dataset.ready === 'true'
  })
  assert.equal(await page.locator('#gi').getAttribute('aria-pressed'), 'false')
  report.portrait = await state()
  console.log('Ready', report.portrait)
  assert(report.portrait.button)
  assert.equal(report.portrait.lighting, 'advanced')
  assert.deepEqual(report.portrait.size, [390, 844])
  assert.deepEqual(report.portrait.water, {
    caustics: 2,
    reflections: 2,
    wavelets: 2,
    mist: true,
    foam: 1.5,
  })
  assert.equal(report.portrait.poolWidth, 80)
  assert.equal(report.portrait.hasControls, false)
  assert.equal(report.portrait.hasSwitches, false)
  assert.equal(report.portrait.gi, 'off')
  await shot('portrait')
  await tap('landscape')
  await page.waitForFunction(
    () => document.getElementById('scene').width > document.getElementById('scene').height,
  )
  report.firstTap = await state()
  console.log('Chrome', report.firstTap)
  assert.equal(report.firstTap.exit, 'Exit landscape')
  await tap('fullscreen')
  await page.waitForFunction(
    () => !document.fullscreenElement && !document.body.classList.contains('turned'),
  )
  await page.setViewportSize(portrait)
  await page.evaluate(() => {
    window.denials = []
    document.documentElement.requestFullscreen = async () => {
      denials.push('fullscreen')
      throw new Error('test denial')
    }
    Object.defineProperty(screen.orientation, 'lock', {
      configurable: true,
      value: async (mode) => {
        denials.push(mode)
        throw new Error('test denial')
      },
    })
  })
  await tap('landscape')
  await page.waitForFunction(() => document.body.classList.contains('turned'))
  await page.evaluate(() => anua.advance(1 / 60))
  report.denials = await page.evaluate(() => denials)
  report.fallback = await state()
  const s = report.fallback
  console.log('Fallback', s, report.denials)
  assert.deepEqual(report.denials, ['fullscreen', 'landscape'])
  assert.deepEqual(s.size, [844, 390])
  assert.deepEqual(s.bounds, [0, 0, 390, 844])
  assert(!s.button && s.turned && !s.full && Math.abs(s.aspect - 844 / 390) < 0.00001)
  await shot('fallback')
  const session = await page.context().newCDPSession(page)
  const touch = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints })
  const stick = await page.locator('#joystick').boundingBox(),
    jump = await page.locator('#jump').boundingBox()
  const a = { x: stick.x + stick.width / 2, y: stick.y + stick.height / 2, id: 17 }
  const b = { x: 210, y: 575, id: 25 }
  const forward = { ...a, x: a.x + 46 },
    pan = { ...b, x: b.x - 27, y: b.y + 93 }
  const hop = { x: jump.x + jump.width / 2, y: jump.y + jump.height / 2, id: 33 }
  await touch('touchStart', [a])
  await touch('touchStart', [a, b])
  await touch('touchMove', [forward, pan])
  await touch('touchStart', [forward, pan, hop])
  await page.evaluate(() => anua.advance(0.28))
  const moved = (report.gesture = await state())
  console.log('Moved', moved)
  assert(
    moved.forward > 0.93 &&
      moved.yaw < s.yaw - 0.33 &&
      moved.pitch < s.pitch - 0.1 &&
      moved.z < s.z - 0.14 &&
      moved.lift > 0.26,
  )
  await touch('touchEnd', [])
  await tap('settings')
  await page.tap('#islandTab')
  await page.locator('#hour').fill('12.5')
  assert.equal(await page.locator('#time').textContent(), '12:30')
  const panelSize = () =>
    page
      .locator('#panel')
      .evaluate((el) => [el.clientHeight, el.scrollHeight, el.clientWidth, el.scrollWidth])
  const fits = ([h, sh, w, sw]) => h >= sh && w >= sw
  report.rotatedPanel = await panelSize()
  assert(fits(report.rotatedPanel), JSON.stringify(report.rotatedPanel))
  await shot('panel')
  await page.locator('#firstPerson').tap()
  assert.equal(await page.evaluate(() => anua.player.third), false)
  await tap('dismiss')
  await page.setViewportSize(wide)
  await page.waitForFunction(() => !document.body.classList.contains('turned'))
  await page.evaluate(() => anua.advance(0.6))
  report.physicalRotation = await state()
  assert.deepEqual(report.physicalRotation.size, [844, 390])
  assert(!report.physicalRotation.button && !report.physicalRotation.turned)
  await shot('wide')
  await tap('settings')
  await page.tap('#islandTab')
  report.widePanel = await panelSize()
  assert(fits(report.widePanel), JSON.stringify(report.widePanel))
  await shot('landscape-panel')
  await tap('dismiss')
  await tap('fullscreen')
  await page.setViewportSize(portrait)
  await page.waitForFunction(() => document.getElementById('landscape').offsetWidth)
  report.return = await state()
  assert.deepEqual(report.return.size, [390, 844])
  assert.equal(report.return.forward, 0)
  assert.equal(report.return.z, report.physicalRotation.z)
  report.gl = await page.evaluate(() => anua.renderer.getContext().getError())
  assert.equal(report.gl, 0)
  assert.deepEqual(report.errors, [])
  await writeFile(dir + '/checks.json', JSON.stringify(report, null, 2))
  console.log('Landscape checks passed')
} finally {
  await browser.close()
}
