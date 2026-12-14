import { launch } from './browser.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const browser = await launch()
try {
  const compare = await browser.newPage({ offline: true, viewport: { width: 760, height: 650 } })
  const contact = process.argv.includes('--contact')
  const html = await readFile(
    contact ? process.argv[3] || 'Anua-Occlusion.html' : 'Anua-Light.html',
    'utf8',
  )
  const url = 'http://localhost/Anua-Light.html'
  await compare.route(url, (r) => r.fulfill({ contentType: 'text/html', body: html }))
  await compare.goto(url)
  for (const id of contact ? ['stone', 'roots', 'tide', 'dawn'] : ['trail', 'shore', 'sun', 'dawn']) {
    await compare.locator('[data-name="' + id + '"]').click()
    const ready = await compare.evaluate(
      async (width) => {
        for (const img of document.images) {
          await img.decode()
          if (img.naturalWidth !== width) return false
        }
        return true
      },
      contact ? 880 : 800,
    )
    assert.equal(ready, true)
    if (contact) {
      await compare.locator('#ao').click()
      assert(await compare.locator('#compare').isHidden())
      await compare.locator('#now').evaluate((image) => image.decode())
      assert.equal(await compare.locator('#now').evaluate((image) => image.naturalWidth), 880)
      await compare.locator('#split').click()
    }
  }
  await compare.locator('#compare').focus()
  await compare.keyboard.press('ArrowRight')
  assert.equal(await compare.locator('#compare').inputValue(), '47')
  const box = await compare.locator('#compare').boundingBox()
  await compare.mouse.move(box.x + box.width * 0.47, box.y + box.height / 2)
  await compare.mouse.down()
  await compare.mouse.move(box.x + box.width * 0.85, box.y + box.height / 2, { steps: 6 })
  await compare.mouse.up()
  assert(+(await compare.locator('#compare').inputValue()) > 80)
  console.log('All four comparisons decoded and divider moved')
} finally {
  await browser.close()
}
