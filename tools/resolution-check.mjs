// Serve only the built game. Real profile storage is intentionally disabled in
// ?verify, so check persistence separately in two ordinary browser contexts.
import { launchGpu } from './browser.mjs'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { percentages, effectScales, projectorWidth } from '../src/resolution.js'

const archive = resolve(process.env.ARCHIVE || 'dist')
const out = resolve(process.argv[2] || 'captures/scales')
const site = 'http://127.0.0.1:3191/'
await mkdir(out, { recursive: true })
const errors = []
const browser = await launchGpu()
async function open(viewport, touch = false) {
  const page = await browser.newPage({ viewport, isMobile: touch, hasTouch: touch })
  page.setDefaultTimeout(240000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || /INVALID_|feedback loop/i.test(m.text()))
      errors.push(m.text().slice(-500))
  })
  await page.route('**/*', (route) => {
    const path = new URL(route.request().url()).pathname
    const file = resolve(archive, '.' + (path === '/' ? '/index.html' : path))
    return file.startsWith(archive + '/') ? route.fulfill({ path: file }) : route.abort()
  })
  return page
}
async function ready(page) {
  await page.waitForFunction(() => {
    window.anua?.stop()
    return (
      document.body.dataset.ready === 'true' ||
      document.querySelector('#state')?.textContent.includes('Could not start')
    )
  })
  assert.deepEqual(errors, [])
}
async function checkSize(page, percent, mode = String(percent)) {
  const { width, height } = page.viewportSize()
  const scene = [Math.round((width * percent) / 100), Math.round((height * percent) / 100)]
  const info = await page.evaluate(() => {
    const canvas = document.querySelector('#scene')
    return {
      value: document.querySelector('#renderScale').value,
      output: [canvas.width, canvas.height],
      internal: document.querySelector('#internal').textContent,
      resolution: document.querySelector('#resolution').textContent,
    }
  })
  assert.equal(info.value, mode)
  assert.deepEqual(info.output, [width, height])
  assert(info.internal.endsWith(scene.join(' × ')), info.internal)
  assert.match(info.resolution, /WebGPU/)
  console.log(percent, info.internal, info.output)
  return scene
}
async function persist(touch, percent) {
  const name = touch ? 'phone' : 'desktop'
  const page = await open(touch ? { width: 384, height: 760 } : { width: 800, height: 480 }, touch)
  // Pause the game loop immediately after the real opening frame. A
  // software renderer can otherwise starve input while loading the panel.
  // Reload still renders the saved size. The camera loop below draws at
  // every setting, including after switching back to native.
  await page.addInitScript(() => {
    const schedule = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = (callback) => {
      if (document.body?.dataset.ready === 'true') {
        window.requestAnimationFrame = schedule
        return 0
      }
      return schedule(callback)
    }
  })
  await page.goto(site)
  await ready(page)
  await checkSize(page, 100)
  const effects = page.locator('#effectScale')
  assert.equal(await effects.inputValue(), touch ? 'balanced' : 'full')
  if (touch) {
    await page.tap('#gear')
    await page.tap('#settings')
    await page.selectOption('#superResolution', 'custom')
    await page.tap('#smoothGraphics')
    await checkSize(page, 75)
    assert.equal(await effects.inputValue(), 'balanced')
    await page.tap('#maxGraphics')
    await checkSize(page, 100, 'auto')
    assert.equal(await effects.inputValue(), 'auto')
    assert.equal(await page.evaluate(() => localStorage.getItem('anua.renderScale')), 'auto')
  } else {
    await page.click('#gear')
    await page.click('#settings')
    await page.selectOption('#superResolution', 'custom')
  }
  const reflections = page.locator('#reflections')
  assert.equal(await reflections.inputValue(), touch ? 'adaptive' : 'standard')
  const preset = touch ? 'full' : 'economy'
  await effects.selectOption(preset)
  const choice = touch ? 'standard' : 'adaptive'
  await reflections.selectOption(choice)
  await page.selectOption('#renderScale', String(percent))
  await checkSize(page, percent)
  assert(
    await page.locator('#panel').evaluate((el) => !el.hidden && el.scrollWidth <= el.clientWidth + 1),
  )
  await page.screenshot({ path: out + '/' + name + '.png' })
  await page.reload()
  await ready(page)
  await checkSize(page, percent)
  assert.equal(await reflections.inputValue(), choice)
  assert.equal(await effects.inputValue(), preset)
  if (touch) {
    await page.setViewportSize({ width: 760, height: 384 })
    await page.waitForFunction(() => document.querySelector('#scene').width > 384, null, {
      polling: 100,
      timeout: 15000,
    })
    await checkSize(page, percent)
    await page.tap('#gear')
    await page.tap('#settings')
    await page.screenshot({ path: out + '/landscape.png' })
    // All controls fit with renderer details collapsed.
    assert(
      await page.locator('#panel').evaluate((el) => {
        const box = el.getBoundingClientRect()
        const visible = [...el.querySelectorAll('button,select,input,summary')].filter((item) =>
          item.checkVisibility(),
        )
        const fit = visible.every((item) => {
          const r = item.getBoundingClientRect()
          return r.top >= box.top && r.bottom <= box.bottom && r.left >= box.left && r.right <= box.right
        })
        return fit && el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1
      }),
    )
  }
  assert.deepEqual(errors, [])
  await page.close()
}
try {
  if (!process.env.SCALE_ONLY) {
    await persist(false, 85)
    await persist(true, 80)
  }
  const page = await open({ width: 720, height: 432 })
  await page.goto(site + '?verify')
  await ready(page)
  assert.deepEqual(
    await page.locator('#renderScale option').evaluateAll((items) => items.map((o) => +o.value)),
    percentages,
  )
  // Reconfigure in place, including a return to the reference projector.
  for (const preset of ['balanced', 'economy', 'full']) {
    await page.click('#gear')
    await page.click('#settings')
    await page.selectOption('#effectScale', preset)
    await page.click('#dismiss')
    const scene = await checkSize(page, 100)
    const actual = await page.evaluate(() => {
      anua.frame(-5.1, 1.51, 0.245, -0.43, 2.1, 9.7)
      return anua.view.effects
    })
    const size = (scale) => scene.map((side) => Math.ceil(side * scale)).join(' × ')
    const { lighting, mirror } = effectScales[preset]
    const caustics = projectorWidth(effectScales[preset], ...scene)
    assert.deepEqual(actual, {
      lighting: size(lighting),
      mirror: size(mirror),
      caustics: caustics + ' × ' + caustics * 1.25,
    })
    assert.deepEqual(errors, [])
  }
  for (const percent of [...percentages, 100]) {
    await page.evaluate(() => {
      document.querySelector('#hud').hidden = false
    })
    await page.click('#gear')
    await page.click('#settings')
    await page.selectOption('#superResolution', 'custom')
    await page.selectOption('#renderScale', String(percent))
    await page.click('#dismiss')
    const scene = await checkSize(page, percent)
    const observed = await page.evaluate(() => {
      document.querySelector('#hud').hidden = true
      anua.view.reset()
      anua.player.reset()
      anua.frame(-0.34, 18.15, 3.07, 0.19, 1.375, 9.7)
      const target = anua.view.lighting.target
      return [target.width, target.height]
    })
    assert.deepEqual(observed, scene.map((side) => Math.ceil(side * 0.69)))
    await page.screenshot({ path: out + '/arch-' + percent + '.png' })
    if (percent === 80) {
      await page.evaluate(() => anua.frame(-5.1, 1.51, 0.245, -0.43, 2.1, 9.7))
      await page.screenshot({ path: out + '/sea-80.png' })
      await page.evaluate(() => anua.frame(-5.1, 1.51, 3.15, 0.04, 2.14, 9.7))
      await checkSize(page, 80)
    }
    assert.deepEqual(errors, [])
  }
} finally {
  await browser.close()
}
