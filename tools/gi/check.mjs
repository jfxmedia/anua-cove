import { launch } from '../browser.mjs'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const high = process.argv.includes('--high')
const dir = 'docs/hybrid/' + (high ? 'high' : 'mobile')
await mkdir(dir, { recursive: true })
const size = high ? { width: 800, height: 450 } : { width: 640, height: 360 }
const browser = await launch()
const report = { browser: browser.version(), size, high, errors: [], frames: [] }
try {
  const page = await browser.newPage({ viewport: size, offline: true, isMobile: !high, hasTouch: !high })
  page.setDefaultTimeout(180000)
  page.on('pageerror', (e) => {
    report.errors.push(e.message)
    console.error(e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('INVALID_')) {
      report.errors.push(m.text())
      console.error(m.text().slice(0, 1200))
    }
  })
  page.on('request', (r) => {
    if (r.url().startsWith('http') && r.resourceType() !== 'document') report.errors.push(r.url())
  })
  const html = await readFile(process.argv[2], 'utf8')
  const url =
    'http://localhost/Anua-Cove.html?verify&quality=' + (high ? 'high&gi=full' : 'mobile&gi=compact')
  await page.route(url, (r) => r.fulfill({ body: html, contentType: 'text/html' }))
  await page.goto(url)
  await page.waitForFunction(() => {
    window.anua?.stop()
    return (
      document.body.dataset.ready || document.getElementById('state').textContent.startsWith('Could not')
    )
  })
  report.init = await page.evaluate(() => [
    document.body.dataset.ready,
    document.getElementById('gi').dataset.variant,
    anua.view.lighting.mode,
    anua.renderer.getContext().getError(),
    anua.driver,
  ])
  console.log(report.init)
  assert.deepEqual(report.init.slice(0, 4), ['true', high ? 'Full' : 'Compact', 'advanced', 0])
  await page.screenshot({ path: dir + '/menu.png' })
  if (high) await page.keyboard.press('g')
  else {
    await page.locator('#gi').tap()
    await page.waitForFunction(() => document.getElementById('gi').dataset.variant === 'Full')
    await page.locator('#gi').tap()
  }
  assert.equal(await page.locator('#gi').getAttribute('data-variant'), 'Off')
  await page.keyboard.press('g')
  assert.equal(await page.locator('#gi').getAttribute('data-variant'), 'Base')
  const poses = [
    ['trail', true, -0.45, 14.1, -0.027, -0.146, 1.3, 9.7],
    ['stone', false, -0.41, 0.94, -1.59, -0.44, 3.74, 9.7],
    ['tide', true, -0.81, 1.65, -0.54, -0.38, 6.3, 14.25],
  ]
  await page.evaluate(() => {
    document.getElementById('hud').hidden = true
    document.body.classList.add('clean')
  })
  for (const [name, third, ...v] of poses) {
    if (!high && name === 'tide') continue
    for (const variant of ['Base', 'Compact', 'Full']) {
      if (high && name !== 'trail' && variant === 'Compact') continue
      const frame = await page.evaluate(
        ({ third, variant, v }) => {
          const button = document.getElementById('gi')
          for (let i = 0; i < 4 && button.dataset.variant !== variant; i++) button.click()
          anua.view.reset()
          anua.player.reset()
          anua.player.third = third
          anua.frame(...v)
          const gl = anua.renderer.getContext()
          return {
            mode: button.dataset.variant,
            err: gl.getError(),
            w: gl.drawingBufferWidth,
            h: gl.drawingBufferHeight,
          }
        },
        { third, v, variant },
      )
      assert.equal(frame.mode, variant)
      assert.equal(frame.err, 0)
      assert.equal(frame.w, size.width)
      assert.equal(frame.h, size.height)
      assert.equal(report.errors.length, 0)
      await page.screenshot({ path: dir + '/' + name + '-' + variant + '.png' })
      report.frames.push({ name, ...frame })
      console.log(name, variant)
    }
  }
  // The boulder camera faces across the beach into a collider. Test a
  // forward walk from the unobstructed trailhead in both presets.
  await page.keyboard.press('r')
  await page.keyboard.down('w')
  report.moved = await page.evaluate(() => {
    const { x, z, yaw } = anua.player
    anua.advance(0.5)
    return {
      start: [x, z, yaw],
      metres: Math.hypot(anua.player.x - x, anua.player.z - z),
      forward: z - anua.player.z,
      error: anua.renderer.getContext().getError(),
    }
  })
  console.log('Walk', report.moved)
  assert.deepEqual(report.moved.start, [-0.45, 14.1, -0.027])
  assert(report.moved.metres > 0.4 && report.moved.forward > 0.4 && !report.moved.error)
  assert.deepEqual(report.errors, [])
  await writeFile(dir + '/checks.json', JSON.stringify(report, null, 2) + '\n')
} finally {
  await browser.close()
}
