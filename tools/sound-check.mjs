// Exercise the actual game and audio output. Run after npm run build.
// This page intercepts all requests locally, including the Ogg bank.
import { launch } from './browser.mjs'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const root = resolve('dist')
const offline = !!process.env.STANDALONE
const out = 'captures/sound/' + (offline ? 'offline' : process.env.TOUCH ? 'touch' : 'keyboard')
await mkdir(out, { recursive: true })
const browser = await launch()
try {
  const errors = [],
    requests = []
  const page = await browser.newPage({ viewport: { width: 786, height: 410 }, hasTouch: true })
  page.setDefaultTimeout(180000)
  page.on('pageerror', (e) => errors.push(e.message.slice(-250)))
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text().slice(-250))
  })
  await page.route('**/*', (r) => {
    const url = new URL(r.request().url())
    const file = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname))
    if (!file.startsWith(root + '/') || url.hostname !== '127.0.0.1') return r.abort()
    if (offline) {
      if (url.pathname === '/') return r.fulfill({ path: resolve('Anua-Cove.html') })
      errors.push('Unexpected request ' + url.pathname)
      return r.abort()
    }
    if (file.endsWith('.ogg')) {
      requests.push(file)
      if (process.env.MISSING && file.endsWith('-leaves.ogg')) return r.fulfill({ status: 404 })
    }
    return r.fulfill({ path: file })
  })
  // Tap the final digital mix only inside this test. No microphone.
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect
    AudioNode.prototype.connect = function (other, ...args) {
      if (other instanceof AudioDestinationNode && this.context instanceof AudioContext) {
        const analyser = (window.meter = this.context.createAnalyser())
        analyser.fftSize = 4096
        connect.call(this, analyser)
      }
      return connect.call(this, other, ...args)
    }
    window.peak = () => {
      const data = new Float32Array(4096)
      window.meter.getFloatTimeDomainData(data)
      return data.reduce((peak, n) => Math.max(peak, Math.abs(n)), 0)
    }
  })
  await page.goto('http://127.0.0.1:3191/?verify&hour=9.7')
  await page.waitForFunction(() => {
    window.anua?.stop()
    return document.body.dataset.ready === 'true'
  })
  const state = () => page.evaluate(() => anua.audio)
  const initial = await state()
  console.log('initial', browser.version(), initial, await page.evaluate(() => anua.driver))
  assert.equal(initial.context, 'idle')
  assert.equal(requests.length, 0)
  if (process.env.TOUCH) await page.touchscreen.tap(590, 223)
  else await page.keyboard.press('v')
  await page.waitForFunction(() => anua.audio.loaded.length + anua.audio.failed.length === 6)
  assert.equal(requests.length, offline ? 0 : 6)
  assert.deepEqual((await state()).failed, process.env.MISSING ? ['leaves'] : [])
  await page.evaluate(() => anua.advance(0.08))
  await page.waitForFunction(() => window.peak() > 0.001, undefined, { timeout: 8000 })
  console.log('mixed', await state(), await page.evaluate(() => peak()))
  if (process.env.TOUCH) {
    const session = await page.context().newCDPSession(page)
    const touch = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints })
    const stick = await page.locator('#joystick').boundingBox()
    const a = { x: stick.x + stick.width / 2, y: stick.y + stick.height / 2, id: 1 },
      b = { x: 565, y: 188, id: 2 }
    const before = await page.evaluate(() => anua.player.yaw)
    await touch('touchStart', [a])
    await touch('touchStart', [a, b])
    await touch('touchMove', [
      { ...a, y: a.y - 59 },
      { ...b, x: 630 },
    ])
    const motion = await page.evaluate(() => [anua.read().forward, anua.player.yaw])
    assert(motion[0] > 0.7 && Math.abs(motion[1] - before) > 0.1)
    console.log('Simultaneous touch', motion)
    await touch('touchEnd', [])
  }
  await page.locator('#gear').tap()
  await page.locator('#settings').tap()
  await page.tap('#islandTab')
  await page.screenshot({ path: out + '/settings.png' })
  await page.locator('#mute').tap()
  await page.waitForFunction(() => anua.audio.context === 'suspended', undefined, { timeout: 4000 })
  assert.equal((await state()).voices, 0)
  await page.locator('#mute').tap()
  await page.waitForFunction(() => anua.audio.context === 'running')
  await page.locator('#volume').focus()
  await page.keyboard.press('ArrowLeft')
  assert.equal((await state()).volume, 77)
  await page.locator('#dismiss').tap()
  await page.evaluate(() => anua.frame(-2.3, -6, -0.25, -0.5, 5.54))
  await page.keyboard.down('w')
  await page.evaluate(() => anua.advance(0.62))
  await page.keyboard.up('w')
  await page.keyboard.press('f')
  await page.evaluate(() => anua.advance(0.8))
  const wet = await state()
  console.log('wade', wet)
  assert(wet.wet >= 1)
  assert.equal(wet.stones, 1)
  assert.equal(wet.wet, await page.evaluate(() => anua.player.wetSteps))
  await page.evaluate(() => {
    anua.frame(6.92, 15.55, 0, -0.45, 9.1)
    anua.player.drop()
    anua.advance(0.67)
  })
  assert.equal((await state()).stones, 2)
  await page.evaluate(() => {
    anua.player.third = false
    anua.frame(-2.27, -19, 0, -0.3, 11.6, 22)
    anua.advance(0.8)
  })
  await page.keyboard.press('Space')
  await page.evaluate(() => anua.advance(0.87))
  console.log('dive', await state())
  assert((await state()).dives > 0)
  // Exercise the page visibility handler without depending on which
  // desktop window a headless runner has focused.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.waitForFunction(() => anua.audio.context === 'suspended')
  assert.equal((await state()).voices, 0)
  await page.evaluate(() => {
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.waitForFunction(() => anua.audio.context === 'running')
  await page.keyboard.press('r')
  await page.evaluate(() => anua.advance(0.08))
  assert.equal((await state()).stones, 0)
  assert.equal((await state()).wet, 0)
  assert.equal(requests.length, offline ? 0 : 6)
  await page.waitForFunction(() => peak() > 0.001)
  await page.screenshot({ path: out + '/trail.png' })
  assert.deepEqual(errors, [])
  await writeFile(out + '/checks.json', JSON.stringify({ initial, wet, errors }, null, 2))
  console.log('Game sound checks passed')
} finally {
  await browser.close()
}
