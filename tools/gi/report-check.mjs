import { launch } from '../browser.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const html = await readFile(process.argv[2] || 'Anua-GI-study.html', 'utf8')
const url = 'http://localhost/Anua-GI-study.html'
const browser = await launch()
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 1216, height: 804 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route(url, (r) => r.fulfill({ body: html, contentType: 'text/html' }))
  await page.goto(url)
  assert.equal(await page.locator('#scores b').last().textContent(), '7.1%')
  for (const name of ['tide', 'palms', 'trail', 'stone']) {
    await page.locator('[data-name="' + name + '"]').click()
    await page.evaluate(async () => {
      for (const img of document.images) await img.decode()
    })
    const expected = name === 'trail' ? 640 : 800
    assert(await page.evaluate((w) => [...document.images].every((i) => i.naturalWidth === w), expected))
  }
  await page.locator('#divider').focus()
  await page.keyboard.press('ArrowRight')
  assert.equal(await page.locator('#divider').inputValue(), '50')
  await page.locator('#divider').blur()
  if (process.argv[3]) await page.screenshot({ path: process.argv[3] })
  for (const [width, height] of [
    [390, 844],
    [844, 390],
    [320, 700],
  ]) {
    await page.setViewportSize({ width, height })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  await page.locator('#region').selectOption('trail')
  assert.equal(await page.locator('#scores b').last().textContent(), '24.7%')
  assert.deepEqual(errors, [])
  console.log('Offline study decoded, comparison control, region filter and small viewports passed')
} finally {
  await browser.close()
}
