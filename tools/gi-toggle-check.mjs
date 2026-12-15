// Exercise the real build offline. Compare the same seeded camera and time
// without HUD pixels. Network and pixel inspection stay in this test.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import sharp from 'sharp'
import { launch } from './browser.mjs'
const root = resolve('dist')
const touch = !!process.env.TOUCH
const dir = process.argv[2] || 'captures/gi-toggle'
await mkdir(dir, { recursive: true })
const browser = await launch()
try {
  const page = await browser.newPage({
    viewport: touch ? { width: 740, height: 360 } : { width: 680, height: 412 },
    isMobile: touch,
    hasTouch: touch,
  })
  const errors = []
  let downloads = 0
  page.setDefaultTimeout(240000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(-370))
  })
  await page.route('**/*', (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname === '/assets/gi-island.png') downloads++
    const file = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname))
    return file.startsWith(root + '/') ? route.fulfill({ path: file }) : route.abort()
  })
  const url = 'http://127.0.0.1:3191/?verify&hour=9.7'
  const gi = page.locator('#gi')
  async function state(expected) {
    await page.waitForFunction(
      (mode) => document.querySelector('#gi').ariaBusy === 'false' && anua.view.indirect.mode === mode,
      expected,
    )
    assert.equal(await gi.getAttribute('aria-pressed'), String(expected === 'on'))
    assert.deepEqual(errors, [])
  }
  await page.goto(url)
  await page.waitForFunction(() => {
    window.anua?.stop()
    return document.body.dataset.ready === 'true'
  })
  await state('off')
  assert.equal(downloads, 0)
  if (!touch) {
    await page.keyboard.press('h')
    assert(await page.locator('body.clean').count())
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('body.clean').count(), 0)
    await gi.hover()
    await page.waitForFunction(
      () => {
        const b = document.getElementById('gi')
        const label = getComputedStyle(b, '::before')
        return label.visibility === 'visible' && label.content.includes('Global illumination')
      },
      null,
      { timeout: 10000 },
    )
    await page.mouse.move(0, 0)
  }
  await page.screenshot({ path: dir + '/before.png' })
  const capture = async (name, pose) => {
    const stats = await page.evaluate((pose) => {
      const { view, player, renderer } = anua
      document.getElementById('hud').hidden = true
      player.reset()
      view.reset()
      anua.frame(...pose)
      const gl = renderer.getContext()
      return [
        gl.getError(),
        gl.drawingBufferWidth,
        gl.drawingBufferHeight,
        renderer.info.render.calls,
        view.indirect.bytes,
      ]
    }, pose)
    assert.equal(stats[0], 0)
    const data = await page.screenshot({ path: dir + '/' + name + '.png' })
    await page.evaluate(() => {
      document.getElementById('hud').hidden = false
    })
    console.log(name, stats)
    return sharp(data).removeAlpha().raw().toBuffer()
  }
  const press = () => (touch ? gi.tap() : gi.click())
  const pose = touch
    ? [-0.45, 19.35, -0.027, -0.146, 1.375, 9.7]
    : [-5.1, 1.51, 0.245, -0.43, 1.375, 9.7]
  const off = await capture('off', pose)
  await press()
  await state('on')
  assert.equal(downloads, 1)
  const on = await capture('on', pose)
  await page.screenshot({ path: dir + '/enabled.png' })
  if (touch) await press()
  else await page.keyboard.press('g')
  await state('off')
  const restored = await capture('restored', pose)
  let changed = 0,
    reverted = 0
  for (let i = 0; i < off.length; i += 3) {
    const delta = (p) => Math.max(...[0, 1, 2].map((c) => Math.abs(p[i + c] - off[i + c])))
    if (delta(on) >= 3) changed++
    if (delta(restored) >= 3) reverted++
  }
  console.log({ changed, reverted, total: off.length / 3 })
  assert(changed > off.length / 3000)
  assert(reverted < changed * 0.05 + 1)
  await page.keyboard.press('g')
  await state('on')
  assert.equal(downloads, 1)
  await page.keyboard.press('b')
  assert(await gi.isDisabled())
  await page.keyboard.press('g')
  await state('on')
  await page.keyboard.press('Escape')
  assert(await gi.isEnabled())
  assert.deepEqual(errors, [])
  console.log('Toggle verified', touch ? 'touch' : 'desktop')
} finally {
  await browser.close()
}
