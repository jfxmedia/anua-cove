import { launch } from './browser.mjs'
import { writeFile, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const readyFirst = process.argv.includes('--after-load')
const suffix = '-coast' + (readyFirst ? '-loaded' : '')
const browser = await launch()
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } })
  page.setDefaultTimeout(150000)
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push(m.text())
      console.error(m.text())
    }
  })
  await page.goto(
    'http://127.0.0.1:' + (process.env.PORT || 3000) + '/?verify' + (readyFirst ? '' : '&bench'),
  )
  if (readyFirst) {
    await page.waitForFunction(
      () => {
        window.anua?.stop()
        return document.body.dataset.ready
      },
      null,
      { timeout: 180000 },
    )
    await page.screenshot()
    await page.keyboard.press('b')
    await page.evaluate(() => anua.resume())
  }
  await page.waitForFunction(() => document.body.dataset.ready, null, { timeout: 180000 })
  await page.waitForFunction(() => window.anua?.result, null, { timeout: 180000, polling: 500 })
  const data = await page.evaluate(() => {
    window.anua.stop()
    return window.anua.result
  })
  await writeFile('docs/performance/walk' + suffix + '.json', JSON.stringify(data, null, 2))
  console.log({ ...data, frameIntervalsMs: undefined })
  assert.equal(errors.length, 0)
  assert.equal(data.movingShadowFrames, data.frames)
  assert.equal(data.quality, 'High')
  assert.equal(data.scale, 1)
  assert.equal(data.shoreImplementation, 'WebAssembly')
  const sections = Object.values(data.sections)
  assert.equal(
    sections.reduce((n, q) => n + q.frames, 0),
    data.frames,
  )
  assert(sections.every((q) => q.meanTriangles > 0 && q.meanDraws > 0 && q.shoreCpuMs >= 0))
  assert(data.sections.trail && data.sections.wade)
  assert.equal(data.resolution, '640 × 360')
  assert.equal(data.lighting, 'Advanced')
  assert.equal(data.gi, 'Off')
  assert.equal(data.localProbeFrames, 0)
  assert.deepEqual(data.water, { caustics: 2, reflections: 2, wavelets: 2, mist: true, foam: 1.5 })
  assert.equal(data.causticFrames, data.frames)
  assert(data.shallowWater.steps > 0 && data.shallowWater.addedFoam > 0)
  assert(data.waveletSteps > 0 && data.sprayReturns > 0 && data.rippleImpacts > 0)
  assert.equal(data.view, 'First person')
  assert(data.stoneSplashes === 1 && data.wetSteps > 0)
  await page.screenshot({ path: 'docs/performance/test-report' + suffix + '.png' })
  const pending = page.waitForEvent('download')
  await page.locator('#save').click()
  const result = await pending
  assert.deepEqual(JSON.parse(await readFile(await result.path(), 'utf8')), data)
  console.log('Downloaded JSON matches all measured fields and frame intervals.')
} finally {
  await browser.close()
}
