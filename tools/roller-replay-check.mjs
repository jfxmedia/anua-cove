import { launch } from './browser.mjs'
import { readFile, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
const browser = await launch()
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 1320, height: 864 } })
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.message)
  })
  const html = await readFile('docs/rollers/compare.html')
  await page.route('http://localhost/compare.html', (r) =>
    r.fulfill({ body: html, contentType: 'text/html' }),
  )
  await page.goto('http://localhost/compare.html')
  await page.waitForFunction(() => document.body.dataset.ready === 'yes')
  const id = (s) => page.locator('#' + s)
  const frame = () => id('cursor').inputValue()
  await mkdir('captures', { recursive: true })
  await page.screenshot({ path: 'captures/waves-desktop.png', fullPage: true })
  await page.getByText('First crest', { exact: true }).click()
  assert.equal(await frame(), '33')
  const crest = await id('now').innerText()
  await page.getByText('Retreat', { exact: true }).click()
  assert.equal(await frame(), '57')
  const trough = await id('now').innerText()
  console.log({ crest, trough })
  assert(Number(crest) > Number(trough) + 4)
  await id('probe').click()
  assert(!(await id('pin').isVisible()))
  await id('probe').click()
  await id('graph').click()
  assert(Number(await frame()) > 60 && Number(await frame()) < 80)
  await page.getByText('Next crest', { exact: true }).click()
  await id('play').click()
  await page.waitForFunction(() => Number(document.querySelector('#cursor').value) > 83)
  await id('play').click()
  assert.equal(await id('play').getAttribute('aria-label'), 'Play')
  await id('cursor').press('End')
  assert.equal(await frame(), '134')
  await page.getByText('Next crest', { exact: true }).click()
  for (const width of [1180, 1024, 902, 844, 640, 561, 490, 390, 340, 320]) {
    await page.setViewportSize({ width, height: 844 })
    const state = await page.evaluate(() => {
      const f = document.querySelector('figure').getBoundingClientRect()
      const p = document.getElementById('pin').getBoundingClientRect()
      return (
        document.documentElement.scrollWidth <= innerWidth &&
        p.left > f.left &&
        p.bottom < f.bottom &&
        p.right < f.right &&
        p.top > f.top
      )
    })
    if (width === 390) await page.screenshot({ path: 'captures/waves-phone.png', fullPage: true })
    if (!state) errors.push('layout at ' + width)
  }
  assert.deepEqual(errors, [])
  console.log('Replay checks passed')
} finally {
  await browser.close()
}
