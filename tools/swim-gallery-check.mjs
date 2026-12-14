import { launch } from './browser.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const b = await launch()
const errors = []
try {
  for (const [width, height] of [
    [1100, 850],
    [390, 844],
    [844, 390],
  ]) {
    const p = await b.newPage({ viewport: { width, height }, offline: true, hasTouch: width < 850 })
    p.on('pageerror', (e) => errors.push(e.message))
    await p.setContent(await readFile(process.env.GALLERY || 'docs/swim/compare.html', 'utf8'))
    const btn = p.locator('button')
    assert.equal(await btn.count(), 5)
    for (let j = 0; j < 5; j++) {
      const current = btn.nth(j)
      if (width < 850) await current.tap()
      else await current.click()
      await p.evaluate(() => Promise.all([...document.images].map((i) => i.decode())))
      assert.equal(await current.getAttribute('aria-pressed'), 'true')
      await p.locator('input').press('ArrowRight')
      assert.equal(await p.locator('input').inputValue(), '49')
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      if (process.env.CAPTURE && j === (width === 390 ? 2 : 0))
        await p.screenshot({ path: process.env.CAPTURE + '/' + width + '.png', fullPage: true })
    }
    await p.close()
    console.log(width, height, 'five comparisons loaded')
  }
  assert.deepEqual(errors, [])
} finally {
  await b.close()
}
