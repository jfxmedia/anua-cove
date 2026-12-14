import { launch } from './browser.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const remote = process.env.COVE_URL
const base = remote || 'http://127.0.0.1:3000/'
const url = base + '?verify&start=swim&hour=9.7'
const dir = process.env.SHOTS || 'docs/swim'
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy
const browser = await launch(remote && proxy ? ['--proxy-server=' + new URL(proxy).origin] : [])
await mkdir(dir, { recursive: true })
const touch = process.argv.includes('--touch')
const errors = [],
  report = { url, errors, browser: browser.version(), touch }
try {
  const page = await browser.newPage({
    viewport: { width: touch ? 844 : 864, height: touch ? 390 : 486 },
    hasTouch: touch,
    isMobile: touch,
  })
  page.setDefaultTimeout(210000)
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message.slice(0, 900))
  })
  page.on('console', (m) => {
    if (m.type() === 'error' || /INVALID_|too many active/i.test(m.text())) {
      errors.push(m.text())
      console.error(m.text().slice(-1900))
    }
  })
  page.on('response', (r) => {
    if (!r.ok()) {
      errors.push(r.status() + ' ' + r.url())
      console.error(r.status(), r.url())
    }
  })
  await page.goto(url)
  await page.waitForFunction(() => {
    window.anua?.stop()
    return (
      document.body.dataset.ready || document.querySelector('#state').textContent.includes('Could not')
    )
  })
  assert(!errors.length)
  const state = async (name) => {
    const data = await page.evaluate(() => {
      const { player: p, renderer, view, driver } = anua
      const g = renderer.getContext()
      return {
        renderer: driver,
        gl: g.getError(),
        size: [g.drawingBufferWidth, g.drawingBufferHeight],
        gi: view.indirect.mode,
        action: document.getElementById('jump').getAttribute('aria-label'),
        pos: [p.x, p.y, p.z],
        camera: view.camera.position.toArray(),
        angle: [p.yaw, p.pitch, p.swimTilt],
        depth: p.depth,
        waterY: p.waterY,
        swimming: p.swimming,
        diving: p.diving,
        strokes: p.strokes,
        bubbles: view.water.air.total,
        dives: p.dives,
        under: p.underTime,
        swam: p.swam,
      }
    })
    console.log(name, JSON.stringify(data))
    report[name] = data
    return data
  }
  const snapshot = async (name, hud = false) => {
    await page.evaluate(
      (h) => (document.getElementById('hud').style.visibility = h ? 'visible' : 'hidden'),
      hud,
    )
    await page.screenshot({ path: dir + '/' + name + '.png' })
    await page.evaluate(() => (document.getElementById('hud').style.visibility = 'visible'))
  }
  const advance = (dt) => page.evaluate((d) => anua.advance(d), dt)
  const jump = () => (touch ? page.locator('#jump').tap() : page.keyboard.press('Space'))
  assert.equal(await page.evaluate(() => anua.player.third), false)
  // Keep the orbit camera coverage after the switch to first-person launch.
  await page.keyboard.press('v')
  await advance(0)
  assert.equal(await page.evaluate(() => anua.player.third), true)
  const start = await state('launch')
  assert(start.swimming && start.action === 'Dive' && start.pos[1] > 0)
  await snapshot('float', touch)
  let cdp
  if (touch) {
    cdp = await page.context().newCDPSession(page)
    const stick = await page.locator('#joystick').boundingBox()
    const a = { x: stick.x + stick.width / 2, y: stick.y + stick.height / 2, id: 1 },
      b = { x: 638, y: 129, id: 2 }
    const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
    await send('touchStart', [a])
    await send('touchStart', [a, b])
    await send('touchMove', [
      { ...a, y: a.y - 38 },
      { ...b, x: b.x + 44, y: b.y + 18 },
    ])
    await advance(1.07)
    await send('touchEnd', [])
  } else {
    await page.keyboard.down('w')
    await advance(1.34)
  }
  const swim = await state('swimming')
  assert(swim.swam > 0.5 && swim.strokes > 0)
  await snapshot('swimming')
  await jump()
  await advance(1.48)
  const dive = await state('dive')
  assert(
    dive.action === 'Surface' &&
      dive.diving &&
      dive.bubbles > 0 &&
      dive.camera[1] < -0.2 &&
      dive.pos[1] < -0.56,
  )
  await snapshot('dive', touch)
  if (!touch) {
    await page.keyboard.up('w')
    await page.keyboard.press('v')
    await page.evaluate(() => {
      anua.player.pitch = 1.04
      anua.advance(0.15)
    })
    await snapshot('window')
    await page.evaluate(() => {
      anua.player.pitch = -0.72
      anua.player.yaw = 2.95
      anua.advance(0.15)
    })
    await snapshot('bottom')
    await page.keyboard.press('v')
  }
  await jump()
  await advance(2.59)
  const end = await state('surface')
  assert(!end.diving && end.action === 'Dive' && end.pos[1] > 0.0 && end.gl === 0 && end.gi === 'off')
  assert.deepEqual(errors, [])
  await writeFile(dir + '/swim.json', JSON.stringify(report, null, 2))
} finally {
  await browser.close()
}
