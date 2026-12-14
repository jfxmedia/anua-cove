// Test the direct shallow-water link, a local disturbance and all GI shortcut states.
import { launch } from './browser.mjs'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
const base = process.env.COVE_URL || 'http://127.0.0.1:3000/'
const url = base + '?quality=high&view=first&start=shallows&hour=9.1&verify'
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy
const browser = await launch(
  proxy && base.startsWith('https:') ? ['--proxy-server=' + new URL(proxy).origin] : [],
)
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } })
  page.setDefaultTimeout(180000)
  assert.deepEqual(await page.context().cookies(), [])
  const errors = [],
    maps = [],
    cycle = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('INVALID_')) errors.push(m.text().slice(0, 260))
  })
  page.on('response', (r) => {
    if (!r.ok()) errors.push(r.status() + ' ' + r.url())
    if (r.url().includes('/assets/gi-')) maps.push(new URL(r.url()).pathname)
  })
  await page.goto(url)
  await page.waitForFunction(() => {
    window.anua?.stop()
    return document.body.dataset.ready
  })
  const status = () =>
    page.evaluate(() => {
      const { player, renderer, view } = anua
      return {
        location: [player.x, player.z, player.third],
        gi: view.indirect.mode,
        time: document.querySelector('#time').textContent,
        splashes: player.splashes,
        passes: view.caustics.passes,
        gl: renderer.getContext().getError(),
      }
    })
  const start = await status()
  console.log(start)
  assert.deepEqual(start.location, [-2.3, -6, false])
  assert.equal(start.time, '09:06')
  assert.equal(start.gi, 'off')
  assert.equal(start.gl, 0)
  assert.deepEqual(maps, [])
  await page.keyboard.press('f')
  await page.evaluate(() => anua.advance(0.62))
  const stone = await status()
  assert.equal(stone.splashes, 1)
  assert.equal(stone.passes, start.passes + 1)
  assert.equal(stone.gl, 0)
  if (base.startsWith('https:')) await page.screenshot({ path: 'docs/surf/impact.png' })
  for (const state of ['base', 'compact', 'full', 'off']) {
    await page.keyboard.press('g')
    await page.waitForFunction(() => document.querySelector('#gi').getAttribute('aria-busy') === 'false')
    const next = await status()
    console.log('GI', next.gi)
    assert.equal(next.gi, state)
    cycle.push(next.gi)
  }
  await page.keyboard.press('r')
  await page.evaluate(() => anua.advance(0.08))
  const reset = await status()
  assert.equal(reset.gi, 'off')
  assert.equal(reset.gl, 0)
  assert(reset.location[1] > 14)
  assert.deepEqual(errors, [])
  const report = { url, start, stone, cycle, maps, reset, errors }
  if (base.startsWith('https:'))
    await writeFile('docs/surf/shallows.json', JSON.stringify(report, null, 2) + '\n')
  console.log('Shallows, stone, GI shortcuts and trail reset passed.')
} finally {
  await browser.close()
}
