import { launch } from './browser.mjs'
import { readFile, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
const browser = await launch()
await mkdir('captures', { recursive: true })
try {
  const html = await readFile('docs/pool/replay.html')
  const page = await browser.newPage({ viewport: { width: 1380, height: 860 }, offline: true })
  const errors = []
  page.on('pageerror', (e) => {
    console.log(e.message)
    errors.push(e.message)
  })
  await page.route('http://localhost/replay.html', (r) =>
    r.fulfill({ body: html, contentType: 'text/html' }),
  )
  await page.goto('http://localhost/replay.html')
  await page.waitForFunction(() => document.body.dataset.ready === 'yes')
  const get = (id) => page.locator('#' + id)
  const read = () =>
    page.evaluate(() => ({
      i: document.querySelector('#cursor').value,
      d: document.querySelector('#pool').value,
      direction: document.querySelector('#direction').textContent,
      spill: document.documentElement.scrollWidth > innerWidth,
    }))
  console.log('Initial', await read())
  await page.screenshot({ path: 'captures/replay.png', fullPage: true })
  await page.getByText('Backwash', { exact: true }).click()
  let r = await read()
  assert(r.direction === 'Out to sea' && Number(r.d) > 20 && r.i === '47' && !r.spill)
  await get('probes').click()
  assert(!(await get('a').isVisible()))
  await get('probes').click()
  await get('graph').click()
  assert(Math.abs(Number((await read()).i) - 34) < 3)
  await get('cursor').press('ArrowRight')
  await page.getByText('Next wave', { exact: true }).click()
  await get('play').click()
  await page.waitForFunction(() => document.querySelector('#cursor').value === '77')
  await page.waitForFunction(() => document.querySelector('#play').getAttribute('aria-label') === 'Play')
  await page.getByText('Backwash', { exact: true }).click()
  for (const width of [1040, 904, 844, 700, 561, 470, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 844 })
    const result = await page.evaluate(() => {
      const rect = (e) => e.getBoundingClientRect()
      const f = rect(document.querySelector('figure'))
      return [
        document.documentElement.scrollWidth <= innerWidth,
        ...[...document.querySelectorAll('.pin span')].map(
          (e) => rect(e).x >= f.x && rect(e).right <= f.right,
        ),
      ]
    })
    console.log(width, result)
    if (width === 390) await page.screenshot({ path: 'captures/replay-phone.png', fullPage: true })
    if (result.some((q) => !q)) errors.push('Overflow at ' + width)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
