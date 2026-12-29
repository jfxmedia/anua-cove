// Replay from dist offline. All pixel reads and simulated comparison
// timestamps are test-only. No device timings come from this fixture.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { launchGpu } from './browser.mjs'

const out = 'captures/water-compute'
const browser = await launchGpu()
try {
  await mkdir(out, { recursive: true })
  const root = resolve('dist'),
    errors = []
  const page = await browser.newPage({
    viewport: { width: 690, height: 344 },
    hasTouch: true,
    isMobile: true,
  })
  page.setDefaultTimeout(180000)
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error' || /INVALID_|[Tt]oo many texture/.test(msg.text())) {
      errors.push(msg.text().slice(0, 500))
      console.log(errors.at(-1))
    }
  })
  await page.route('**/*', (route) => {
    const { pathname, origin } = new URL(route.request().url())
    const file = resolve(root, '.' + pathname + (pathname.endsWith('/') ? 'index.html' : ''))
    if (origin !== 'http://127.0.0.1:3191' || !file.startsWith(root + '/')) {
      errors.push('Nonlocal request')
      return route.abort()
    }
    return route.fulfill({ path: file })
  })
  const save = async (name) => {
    await page.screenshot({ path: out + '/' + name + '.png' })
    assert.deepEqual(errors, [])
    console.log('Captured', name)
  }
  await page.goto('http://127.0.0.1:3191/water/?verify&start=spring&hour=9.7')
  await page.waitForFunction(() => {
    window.anua?.stop()
    return document.body.dataset.ready || document.querySelector('#state a')
  })
  assert.deepEqual(errors, [])
  assert(await page.evaluate(() => anua.study.active))
  await save('spring')
  assert.equal(await page.evaluate(() => anua.study.waves.backend), 'WebGPU')
  assert((await page.evaluate(() => anua.study.waves.dispatches)) > 0)
  assert.equal(await page.locator('#waterBar').count(), 0)
  async function waterAction(id) {
    assert(await page.locator(id).isHidden())
    await page.locator('#gear').tap()
    await page.locator('#settings').tap()
    await page.tap('#toolsTab')
    if (!(await page.locator('#waterTools').evaluate((el) => el.open)))
      await page.locator('#waterTools summary').tap()
    await page.locator(id).tap()
    assert(await page.locator('#panel').isHidden())
  }
  await waterAction('#branch')
  const drop = await page.evaluate(() => {
    const { study, view, player } = anua
    const t = anua.t
    for (let i = 1; i <= 48; i++) view.swash.spring.advance(t + i / 40)
    const before = view.water.total
    anua.frame(player.x, player.z, player.yaw, player.pitch, t + 1.2, 9.7)
    return [study.flow.fall, study.flow.dirty, view.water.total - before]
  })
  assert.deepEqual(drop, [1, true, 3])
  await save('impact')
  await page.keyboard.press('j')
  assert.equal(await page.evaluate(() => anua.study.flow.down), false)
  await page.keyboard.press('k')
  assert.equal(await page.evaluate(() => anua.study.active), false)
  await page.keyboard.press('k')
  async function compare() {
    await page.tap('#gear')
    await page.tap('#settings')
    await page.tap('#toolsTab')
    await page.selectOption('#testMode', 'water')
    await page.tap('#benchmark')
    assert(await page.evaluate(() => anua.study.running))
  }
  await compare()
  await page.keyboard.press('Escape')
  assert.equal(await page.evaluate(() => anua.study.running), false)
  await compare()
  for (const [index, name] of ['original', 'enhanced'].entries()) {
    for (const [ms, label] of [
      [0, 'warm'],
      [3000, 'creek'],
      [6100, 'surf'],
      [11000, 'underwater'],
      [12980, 'end'],
    ]) {
      const active = await page.evaluate(
        ({ ms, index }) => {
          anua.study.frame(ms + index * 13000)
          if (![0, 12980].includes(ms)) anua.view.render(anua.player, anua.t, anua.hour)
          return anua.study.active
        },
        { ms, index },
      )
      assert.equal(active, !!index)
      if (![0, 12980].includes(ms)) await save(name + '-' + label)
    }
  }
  const result = await page.evaluate(() => {
    anua.study.frame(26000)
    return [anua.study.running, anua.study.results.passes.length]
  })
  assert.deepEqual(result, [false, 2])
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => anua.advance(0.02))
  await save('portrait')
  await page.locator('#dismissWater').tap()
  await page.tap('#gear')
  await page.locator('#settings').tap()
  await page.tap('#toolsTab')
  await page.locator('#waterTools').scrollIntoViewIfNeeded()
  await save('gear')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
