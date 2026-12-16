// Replay from dist offline. All pixel reads and simulated comparison
// timestamps are test-only. No device timings come from this fixture.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { launch } from './browser.mjs'

const gpu = process.argv.includes('--webgpu')
const out = 'captures/water-' + (gpu ? 'compute' : 'webgl')
const browser = await launch(
  gpu
    ? [
        '--enable-unsafe-webgpu',
        '--use-angle=swiftshader',
        '--enable-features=Vulkan',
        '--use-vulkan=swiftshader',
      ]
    : [],
)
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
  if (!gpu) await page.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: undefined }))
  const save = async (name) => {
    await page.screenshot({ path: out + '/' + name + '.png' })
    assert.deepEqual(errors, [])
    console.log('Captured', name)
  }
  await page.goto('http://127.0.0.1:3191/water/?verify&hour=9.7')
  await page.waitForFunction(() => {
    window.anua?.stop()
    return (
      document.body.dataset.ready ||
      document.getElementById('state').textContent.includes('Could not start')
    )
  })
  assert.deepEqual(errors, [])
  assert(await page.evaluate(() => anua.study.active))
  await save('spring')
  if (gpu) {
    const report = await page.evaluate(async () => {
      const { study, view, renderer } = anua
      function sample() {
        view.reset()
        anua.frame(-2.68, 0.85, -0.53, -0.35, 2.22, 9.7)
        const target = view.water.wavelets.resolved
        const data = new Uint8Array(target.width * target.height * 4)
        renderer.readRenderTargetPixels(target, 0, 0, target.width, target.height, data)
        return data
      }
      study.active = false
      const base = sample()
      study.active = true
      const gl = sample()
      await document.getElementById('waveBackend').onclick()
      const wg = sample()
      let difference = 0,
        signal = 0
      for (let i = 0; i < gl.length; i += 4) {
        signal += Math.abs(base[i] - gl[i]) + Math.abs(base[i + 1] - gl[i + 1])
        difference += Math.abs(wg[i] - gl[i]) + Math.abs(wg[i + 1] - gl[i + 1])
      }
      return { backend: study.waves.backend, dispatches: study.waves.dispatches, signal, difference }
    })
    console.log(report)
    assert.equal(report.backend, 'WebGPU')
    assert(report.dispatches > 0 && report.signal > 1000)
    assert(report.difference < 0.05 * report.signal, 'WebGPU wind field differs from WebGL reference')
    await save('compute')
    await page.evaluate(() => {
      document.getElementById('waterView').onchange()
    })
  } else assert(await page.locator('#waveBackend').isDisabled())
  assert.equal(await page.locator('#waterBar').count(), 0)
  async function waterAction(id) {
    assert(await page.locator(id).isHidden())
    await page.locator('#settings').tap()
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
  await waterAction('#waterCompare')
  await page.keyboard.press('Escape')
  assert.equal(await page.evaluate(() => anua.study.running), false)
  await waterAction('#waterCompare')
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
    return [anua.study.running, anua.study.results.passes.length, anua.renderer.getContext().getError()]
  })
  assert.deepEqual(result, [false, 2, 0])
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => anua.advance(0.02))
  await save('portrait')
  await page.locator('#dismissWater').tap()
  await page.locator('#settings').tap()
  await page.locator('#waveBackend').scrollIntoViewIfNeeded()
  await save('gear')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
