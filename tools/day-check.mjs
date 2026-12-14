// Advance the wall clock only. Use the normal app and verify the local
// slider, clock persistence and rollover with animation frames running.
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { launch } from './browser.mjs'
const browser = await launch()
const folder = 'docs/performance/cycle'
await mkdir(folder, { recursive: true })
try {
  const page = await browser.newPage({
    viewport: { width: 780, height: 360 },
    hasTouch: true,
    isMobile: true,
  })
  const errors = [],
    report = {
      browser: browser.version(),
      clock: 'injected wall time in ms',
      emulatedTouch: true,
      samples: [],
      errors,
    }
  page.setDefaultTimeout(185000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('INVALID_OPERATION')) errors.push(m.text().slice(-250))
  })
  await page.addInitScript(() => {
    let time = Number(sessionStorage.getItem('testWall') || 1777000000000)
    Date.now = () => time
    // Avoid queuing intervening simulation frames while inspecting the UI
    // on a software renderer. Each advance draws one whole application frame.
    const raf = window.requestAnimationFrame.bind(window)
    const frames = []
    window.requestAnimationFrame = (fn) => {
      if (!document.body?.dataset.ready) return raf(fn)
      frames.push(fn)
      return frames.length
    }
    window.advanceWall = (ms) => {
      time += ms
      sessionStorage.setItem('testWall', String(time))
      for (const draw of frames.splice(0)) draw(performance.now())
    }
    const gl = WebGL2RenderingContext.prototype,
      link = gl.linkProgram
    window.samplerCount = 0
    gl.linkProgram = function (program) {
      link.call(this, program)
      let count = 0
      const types = [
        this.SAMPLER_2D,
        this.SAMPLER_3D,
        this.SAMPLER_2D_ARRAY,
        this.SAMPLER_2D_SHADOW,
        this.SAMPLER_CUBE,
      ]
      for (let i = 0; i < this.getProgramParameter(program, this.ACTIVE_UNIFORMS); i++) {
        const u = this.getActiveUniform(program, i)
        if (types.includes(u.type)) count += u.size
      }
      window.samplerCount = Math.max(count, window.samplerCount)
    }
  })
  await page.goto('http://127.0.0.1:' + (process.env.PORT || 3191) + '/')
  const sample = async (ms, expected, icon) => {
    await page.evaluate((dt) => advanceWall(dt), ms)
    await page.waitForFunction(
      (stamp) =>
        document.body.dataset.ready === 'true' && document.getElementById('time').textContent === stamp,
      expected,
      { polling: 100, timeout: 90000 },
    )
    const read = await page.evaluate(() => ({
      time: document.getElementById('time').textContent,
      icon: document.querySelector('#clock use').getAttribute('href'),
      selected: document.querySelector('#hour').getAttribute('aria-valuetext'),
      first: document.getElementById('firstPerson').getAttribute('aria-pressed'),
    }))
    assert.deepEqual(read, { time: expected, icon: '#' + icon, selected: expected, first: 'true' })
    console.log(ms, read.time, read.icon)
    report.samples.push({ advance: ms, ...read })
  }
  await sample(0, '09:42', 'sun')
  console.log('Active shader samplers', await page.evaluate(() => window.samplerCount))
  const box = await page.locator('#clock').boundingBox()
  await page.touchscreen.tap(box.x + box.width * 0.5, box.y + box.height * 0.5)
  console.log('Panel visible', await page.locator('#panel').isVisible())
  await page.locator('#hour').fill('6')
  await sample(0, '06:00', 'sun')
  await sample(10785000, '17:59', 'sun')
  await sample(15000, '18:00', 'moon')
  await sample(5400000, '00:00', 'moon')
  await page.screenshot({ path: folder + '/settings.png' })
  await sample(5400000, '06:00', 'sun')
  await page.locator('#hour').fill('23.95')
  await sample(0, '23:57', 'moon')
  await page.evaluate(() => advanceWall(60000))
  await page.reload()
  await sample(0, '00:01', 'moon')
  const device = await page.evaluate(() => {
    const c = document.querySelector('canvas'),
      gl = c.getContext('webgl2')
    return {
      samplerCount,
      maxTextures: gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS),
      renderer: gl.getParameter(gl.RENDERER),
      size: [gl.drawingBufferWidth, gl.drawingBufferHeight],
      error: gl.getError(),
    }
  })
  console.log(device)
  await page.screenshot({ path: folder + '/midnight.png' })
  await writeFile(folder + '/clock.json', JSON.stringify({ ...report, ...device }, null, 2))
  assert.equal(device.error, 0)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
