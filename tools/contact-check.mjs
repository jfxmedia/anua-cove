// A fixed trailhead G-buffer and a synchronized readback. Only the two
// light-field variants are timed. See tools/profile.mjs for the full walk.
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { launch } from './browser.mjs'
const base = process.env.COVE_URL || 'http://127.0.0.1:3000/'
const root = process.env.SCREENSHOTS || 'docs/contact'
await mkdir(root, { recursive: true })
const args = []
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy
if (proxy && base.startsWith('https:')) args.push('--proxy-server=' + new URL(proxy).origin)
const browser = await launch(args)
try {
  const page = await browser.newPage({
    viewport: { width: 640, height: 360 },
    hasTouch: true,
    isMobile: true,
  })
  page.setDefaultTimeout(180000)
  const report = { url: base, browser: browser.version(), errors: [] }
  page.on('pageerror', (e) => report.errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('INVALID_')) {
      report.errors.push(m.text())
      console.error(m.text().slice(0, 550))
    }
  })
  await page.goto(base + '?verify&quality=mobile&lighting=standard&gi=base')
  await page.waitForFunction(() => {
    window.anua?.stop()
    return document.body.dataset.ready
  })
  const tap = (id) => page.locator('#' + id).tap()
  const shot = (name) => page.screenshot({ path: root + '/' + name + '.png' })
  report.setup = await page.evaluate(() => ({
    driver: anua.driver,
    initial: anua.view.lighting.mode,
    size: [anua.renderer.domElement.width, anua.renderer.domElement.height],
  }))
  assert.equal(report.setup.initial, 'standard')
  console.log(report.setup)
  for (const [mode, id] of [
    ['standard', 'lightStandard'],
    ['advanced', 'lightAdvanced'],
    ['ao', 'lightAO'],
  ]) {
    await tap('settings')
    await tap('graphicsTab')
    await tap(id)
    assert.equal(await page.locator('#' + id).getAttribute('aria-pressed'), 'true')
    assert.equal(await page.evaluate(() => anua.view.lighting.mode), mode)
    if (mode === 'advanced') {
      await shot('settings')
      const overflow = await page.locator('#panel').evaluate((el) => el.scrollWidth - el.clientWidth)
      assert(overflow <= 1, 'Lighting buttons exceed panel width')
    }
    await tap('dismiss')
    await page.evaluate(() => {
      anua.view.reset()
      anua.player.reset()
      anua.frame(-0.45, 14.1, -0.027, -0.146, 1.3, 9.7)
    })
    if (mode === 'ao') {
      await shot('diagnostic')
      continue
    }
    report[mode] = await page.evaluate(() => {
      const { view, renderer } = anua,
        { camera, lighting } = view
      const { width, height } = lighting.target
      const gl = renderer.getContext(),
        one = new Uint8Array(4),
        size = width * height
      const measure = () => renderer.readRenderTargetPixels(lighting.target, 0, 0, 1, 1, one)
      const data = (i) => {
        const buf = new Uint8Array(size * 4)
        renderer.readRenderTargetPixels(lighting.target, 0, 0, width, height, buf, undefined, i)
        return buf
      }
      const cost = []
      measure()
      const firstWeight = lighting.historyWeight
      for (let i = 1; i <= 12; i++) {
        const start = performance.now()
        lighting.render(renderer, camera, 1.3 + i / 60)
        measure()
        if (i > 2) cost.push(performance.now() - start)
      }
      const filteredWeight = lighting.historyWeight
      const field = data(0),
        extra = lighting.mode === 'advanced' ? data(1) : null
      let occluded = 0,
        contact = 0,
        bounce = 0
      for (let i = 0; i < field.length; i += 4) {
        if (field[i] > 25) occluded++
        if (extra) {
          if (extra[i + 3] > 25) contact++
          if (Math.max(extra[i], extra[i + 1], extra[i + 2]) > 8) bounce++
        }
      }
      lighting.render(renderer, camera, 2.6)
      measure()
      const afterPause = lighting.historyWeight
      renderer.setRenderTarget(null)
      return {
        field: [width, height],
        firstWeight,
        filteredWeight,
        afterPause,
        glError: gl.getError(),
        occluded,
        contact,
        bounce,
        passMs: cost,
        medianMs: cost
          .slice()
          .sort((a, b) => a - b)
          .slice(4, 6)
          .reduce((a, b) => 0.5 * (a + b)),
      }
    })
    console.log(mode, report[mode])
    const q = report[mode]
    assert(q.occluded > 0 && q.occluded < q.field[0] * q.field[1] && q.glError === 0)
    assert.equal(q.firstWeight, 0)
    assert.equal(q.afterPause, 0)
    if (mode === 'advanced') assert(q.bounce > 0 && q.contact > 0 && q.filteredWeight > 0.5)
  }
  await tap('settings')
  await tap('graphicsTab')
  await tap('lightAdvanced')
  await tap('dismiss')
  report.motion = await page.evaluate(() => {
    const a = anua
    a.frame(-0.45, 14.1, -0.027, -0.146, 1.3, 9.7)
    const start = a.view.shadows.passes.moving
    a.frame(-0.44, 14.06, -0.031, -0.146, 1.317, 9.7)
    const weight = a.view.lighting.historyWeight
    a.frame(-0.43, 14.02, -0.035, -0.146, 1.334, 7.1)
    return {
      weight,
      afterSunChange: a.view.lighting.historyWeight,
      movingShadows: a.view.shadows.passes.moving - start,
      glError: a.renderer.getContext().getError(),
    }
  })
  console.log(report.motion)
  assert(
    report.motion.weight > 0 &&
      report.motion.afterSunChange === 0 &&
      report.motion.movingShadows === 2 &&
      !report.motion.glError,
  )
  assert.deepEqual(report.errors, [])
  await writeFile(root + '/passes.json', JSON.stringify(report, null, 2) + '\n')
} finally {
  await browser.close()
}
