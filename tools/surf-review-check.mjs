import { launch } from './browser.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const browser = await launch()
const wavelets = process.argv.includes('--wavelets')
const html = await readFile(
  wavelets ? '../Anua-Rock-Pools.html' : process.argv[2] || '../Anua-Cove-water.html',
  'utf8',
)
const [w, h] = wavelets ? [1008, 567] : [960, 540]
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 1090, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const url = 'http://localhost/Anua-Cove-water.html'
  await page.route(url, (r) => r.fulfill({ contentType: 'text/html', body: html }))
  await page.goto(url)
  for (const name of wavelets ? ['stone', 'waves'] : ['mist', 'rock', 'rays']) {
    await page.locator('[data-name="' + name + '"]').click()
    assert(
      await page.evaluate(
        async ([w, h]) => {
          for (const img of document.images) {
            await img.decode()
            if (img.naturalWidth !== w || img.naturalHeight !== h || !img.src.startsWith('data:'))
              return false
          }
          return true
        },
        [w, h],
      ),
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
  if (wavelets) {
    await page.locator('[data-name="stone"]').click()
    const scrub = page.locator('#scrub')
    assert(await scrub.isVisible())
    assert.equal(await page.locator('#skin').innerText(), 'Film 1%')
    await scrub.focus()
    await page.keyboard.press('Home')
    assert.equal(await page.locator('#seconds').innerText(), '0.00 s')
    await scrub.fill('40')
    assert.equal(await page.locator('#skin').innerText(), 'Film 98%')
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.setViewportSize({ width: 990, height: 1150 })
    if (process.argv[4]) await page.screenshot({ path: process.argv[4], fullPage: true })
  }
  assert.deepEqual(errors, [])
  console.log('All matched frames, comparison controls and mobile sizes passed.')
} finally {
  await browser.close()
}
