// Validate the live return from the ground independently of camera and
// material changes. Use the actual shadow maps, swash field and renderer.
import { launch } from './browser.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const folder = 'docs/hybrid'
await mkdir(folder, { recursive: true })
const browser = await launch()
try {
  const page = await browser.newPage({
    viewport: { width: 640, height: 360 },
    isMobile: true,
    hasTouch: true,
  })
  page.setDefaultTimeout(160000)
  const requests = [],
    errors = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('INVALID_')) {
      errors.push(m.text())
      console.error(m.text().slice(0, 850))
    }
  })
  page.on('request', (r) => requests.push(new URL(r.url()).pathname))
  await page.goto('http://127.0.0.1:3000/?verify&quality=mobile&gi=compact')
  await page.waitForFunction(() => {
    window.anua?.stop()
    return document.body.dataset.ready
  })
  const state = () =>
    page.evaluate(() => {
      const { view, renderer } = anua
      return {
        gi: view.indirect.mode,
        lighting: view.lighting.mode,
        sunPair: view.indirect.pair,
        bytes: view.indirect.bytes,
        size: view.ground.target.width,
        updates: view.ground.updates,
        gl: renderer.getContext().getError(),
      }
    })
  const report = {
    initial: await state(),
    initialAssets: requests.filter((u) => u.includes('/gi-')),
    errors,
  }
  console.log('Initial', report.initial, report.initialAssets)
  assert.deepEqual(report.initialAssets, ['/assets/gi-bounce.png'])
  assert.equal(report.initial.gi, 'compact')
  assert.equal(report.initial.sunPair, 2)
  assert.equal(report.initial.size, 64)
  assert.equal(report.initial.bytes, 131625 * 16)
  assert(!report.initial.gl)
  await page.locator('#settings').tap()
  await page.locator('#graphicsTab').tap()
  await page.screenshot({ path: folder + '/settings.png' })
  await page.locator('#dismiss').tap()
  report.ground = await page.evaluate(() => {
    const { view, renderer } = anua,
      { ground } = view
    const read = () => {
      const t = ground.target,
        w = t.width,
        b = new Uint8Array(w * w * 4)
      renderer.readRenderTargetPixels(t, 0, 0, w, w, b)
      return b
    }
    // Keep the direct shadow textures fixed during the two-meter window move.
    // One grid cell spans 25 cm in Compact. Compare the common interior.
    const a = read(),
      w = ground.target.width,
      [x, z] = ground.center.toArray()
    ground.render(renderer, { x: x + 2, z })
    const b = read()
    let max = 0,
      compared = 0
    for (let row = 2; row < w - 2; row++)
      for (let col = 10; col < w - 2; col++) {
        const i = (row * w + col) * 4
        for (let k = 0; k < 4; k++) {
          max = Math.max(max, Math.abs(a[i + k] - b[i - 32 + k]))
          compared++
        }
      }
    ground.render(renderer, { x, z })
    renderer.setRenderTarget(null)
    // Keep everything but the live canopy fixed by only advancing the clock.
    anua.frame(-0.45, 14.1, -0.027, -0.146, 2.1, 9.7)
    const c = read()
    let sunChanges = 0
    for (let i = 0; i < c.length; i += 4) if (Math.abs(c[i] - a[i]) > 2) sunChanges++
    // Change just the moisture field with the actual shadow maps frozen.
    anua.frame(-0.6, 2.6, -0.54, -0.38, 3.2, 9.7)
    const wet = read(),
      { swash } = view
    const restore = swash.data.slice()
    for (let j = 0; j < swash.w * swash.h * 4; j += 4) swash.data[j] = 0
    swash.map.needsUpdate = true
    ground.render(renderer, anua.player)
    const dry = read()
    let darker = 0,
      brighter = 0
    for (let i = 0; i < wet.length; i += 4) {
      if (wet[i] + 1 < dry[i]) darker++
      if (wet[i] > dry[i] + 1) brighter++
    }
    swash.data.set(restore)
    swash.map.needsUpdate = true
    ground.render(renderer, anua.player)
    renderer.setRenderTarget(null)
    return {
      maxByteDifference: max,
      compared,
      changedWithMotion: sunChanges,
      darkerWhenWet: darker,
      brighterWhenWet: brighter,
    }
  })
  console.log('World-space response', report.ground)
  assert(report.ground.maxByteDifference <= 1)
  assert(report.ground.changedWithMotion > 0)
  assert(report.ground.darkerWhenWet > 0 && report.ground.brighterWhenWet === 0)
  await page.locator('#gi').tap()
  await page.waitForFunction(() => anua.view.indirect.mode === 'full')
  await page.evaluate(() => anua.frame(-0.6, 2.6, -0.54, -0.38, 3.22, 15.2))
  report.full = await state()
  console.log('Full', report.full)
  assert.equal(report.full.size, 128)
  assert.equal(report.full.bytes, 131625 * 28)
  assert.equal(report.full.sunPair, 6)
  assert.equal(requests.filter((u) => u.includes('/gi-shape.png')).length, 1)
  await page.keyboard.press('g')
  await page.evaluate(() => anua.advance(0.02))
  report.off = await state()
  assert.equal(report.off.gi, 'off')
  await page.keyboard.press('g')
  await page.evaluate(() => anua.advance(0.02))
  report.base = await state()
  assert.equal(report.base.gi, 'base')
  assert.equal(report.base.updates, report.full.updates)
  await page.keyboard.press('g')
  await page.evaluate(() => anua.frame(-0.6, 2.6, -0.54, -0.38, 3.26, 6.25))
  report.restored = await state()
  assert.equal(report.restored.gi, 'compact')
  assert.equal(report.restored.sunPair, 0)
  assert.equal(report.restored.gl, 0)
  assert.equal(report.restored.updates, report.base.updates + 1)
  assert.deepEqual(errors, [])
  await writeFile(folder + '/dynamic.json', JSON.stringify(report, null, 2) + '\n')
  console.log('Dynamic field, illumination switching, daylight and texture checks passed')
} finally {
  await browser.close()
}
