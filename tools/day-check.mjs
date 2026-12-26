// Exercise the normal game with real storage and an injected wall clock.
// The inspection URL disables storage, so use the public controls here.
import assert from 'node:assert/strict'
import { launchGpu } from './browser.mjs'

const browser = await launchGpu()
try {
  const page = await browser.newPage({
    viewport: { width: 640, height: 360 },
    hasTouch: true,
    isMobile: true,
  })
  const errors = []
  page.setDefaultTimeout(process.env.CLIP_PI === '1' ? 540000 : 185000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(-250))
  })
  await page.addInitScript(() => {
    let time = Number(sessionStorage.getItem('testWall') || 1777000000000)
    Date.now = () => time
    // Simulate returning from an old build that saved a night-time clock.
    if (!sessionStorage.getItem('testWall')) {
      localStorage.setItem('anua.cove.clock.1', String(time - 21 * 900000))
    }
    const raf = window.requestAnimationFrame.bind(window)
    const frames = []
    window.requestAnimationFrame = (fn) => {
      if (!document.body?.dataset.ready) return raf(fn)
      return frames.push(fn)
    }
    window.advanceWall = (ms) => {
      time += ms
      sessionStorage.setItem('testWall', String(time))
      for (const draw of frames.splice(0)) draw(performance.now())
    }
  })
  const sample = async (ms, expected, icon) => {
    await page.waitForFunction(() => document.body.dataset.ready, null, { polling: 100 })
    const read = await page.evaluate((dt) => {
      window.advanceWall(dt)
      return {
        time: document.getElementById('time').textContent,
        icon: document.querySelector('#clock use').getAttribute('href'),
        selected: document.getElementById('hour').getAttribute('aria-valuetext'),
        first: document.getElementById('firstPerson').getAttribute('aria-pressed'),
        start: document.getElementById('waterView').value,
      }
    }, ms)
    console.log(ms, read.time, read.icon, read.start)
    assert.deepEqual(read, {
      time: expected,
      icon: '#' + icon,
      selected: expected,
      first: 'true',
      start: 'cove',
    })
    assert.deepEqual(errors, [])
  }
  await page.goto('http://127.0.0.1:' + (process.env.PORT || 3191) + '/')
  await sample(0, '08:30', 'sun')
  await page.locator('#gear').tap()
  await page.locator('#clock').tap()
  await page.locator('#hour').fill('6')
  await sample(0, '06:00', 'sun')
  await sample(10785000, '17:59', 'sun')
  await sample(15000, '18:00', 'moon')
  await sample(5400000, '00:00', 'moon')
  await sample(5400000, '06:00', 'sun')
  await page.locator('#hour').fill('23.95')
  await sample(0, '23:57', 'moon')
  await page.locator('#dismiss').tap()
  await page.keyboard.press('p')
  await sample(900000, '23:57', 'moon')
  await page.keyboard.press('p')
  await sample(60000, '00:01', 'moon')
  await page.reload()
  await sample(0, '08:30', 'sun')
} finally {
  await browser.close()
}
