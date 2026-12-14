import { launch } from './browser.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const browser = await launch()
const html = await readFile(process.argv[2] || '../Anua-Cove-lighting.html', 'utf8')
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 1090, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const url = 'http://localhost/Anua-Cove-lighting.html'
  await page.route(url, (r) => r.fulfill({ contentType: 'text/html', body: html }))
  await page.goto(url)
  for (const name of ['trail', 'tide', 'stone']) {
    await page.locator('[data-name="' + name + '"]').click()
    assert(
      await page.evaluate(async () => {
        for (const img of document.images) {
          await img.decode()
          if (img.naturalWidth !== 800 || img.naturalHeight !== 450 || !img.src.startsWith('data:'))
            return false
        }
        return true
      }),
    )
  }
  const divider = page.locator('#divider')
  await divider.focus()
  await page.keyboard.press('ArrowRight')
  assert.equal(await divider.inputValue(), '49')
  const b = await divider.boundingBox()
  await page.mouse.move(b.x + b.width * 0.49, b.y + b.height * 0.5)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width * 0.86, b.y + b.height * 0.5, { steps: 7 })
  await page.mouse.up()
  assert(+(await divider.inputValue()) >= 85)
  await page.keyboard.press('Home')
  assert.equal(await divider.inputValue(), '0')
  await divider.fill('48')
  await divider.blur()
  if (process.argv[3]) await page.screenshot({ path: process.argv[3] })
  for (const [width, height] of [
    [390, 844],
    [844, 390],
    [320, 720],
  ]) {
    await page.setViewportSize({ width, height })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    const { width: w, height: h } = await divider.boundingBox()
    assert(Math.abs(w / h - 16 / 9) < 0.01)
  }
  assert.deepEqual(errors, [])
  console.log('All six matched frames, playback controls and mobile sizes passed.')
} finally {
  await browser.close()
}
