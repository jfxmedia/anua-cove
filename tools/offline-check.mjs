import { launch } from './browser.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const browser = await launch()
try {
  const page = await browser.newPage({
    viewport: { width: 720, height: 450 },
    offline: true,
    deviceScaleFactor: 1.25,
  })
  page.setDefaultTimeout(180000)
  const errors = []
  page.on('pageerror', (e) => {
    console.error(e.message)
    errors.push(e.message)
  })
  page.on('console', (e) => {
    if (e.type() === 'error') {
      console.error(e.text())
      errors.push(e.text())
    }
  })
  page.on('request', (r) => {
    if (r.url().startsWith('http') && r.resourceType() !== 'document') errors.push(r.url())
  })
  const html = await readFile('Anua-Cove.html', 'utf8')
  await page.route('http://localhost/Anua-Cove.html**', (route) =>
    route.fulfill({ body: html, contentType: 'text/html' }),
  )
  await page.goto('http://localhost/Anua-Cove.html?verify&quality=mobile')
  await page.waitForFunction(
    () => {
      window.anua?.stop()
      return document.body.dataset.ready
    },
    null,
    { timeout: 180000 },
  )
  const actual = await page.evaluate(() => {
    const g = anua.renderer.getContext()
    return [g.drawingBufferWidth, g.drawingBufferHeight, anua.view.indirect.mode, anua.view.swash.pool.w]
  })
  assert.deepEqual(actual, [900, 563, 'off', 80])
  console.log('Drawing buffer, GI, pool width', actual)
  assert.deepEqual(await page.evaluate(() => [anua.player.x, anua.player.z, anua.player.third]), [
    -5.1,
    1.51,
    false,
  ])
  const before = await page.evaluate(() => anua.player.z)
  await page.keyboard.down('w')
  await page.evaluate(() => anua.advance(0.6))
  await page.keyboard.up('w')
  const after = await page.evaluate(() => anua.player.z)
  assert(before - after > 1)
  assert.deepEqual(errors, [])
  console.log('Offline launch and forward movement', before, after, 'errors', errors)
  await page.screenshot({ path: 'docs/start/offline.png' })
} finally {
  await browser.close()
}
