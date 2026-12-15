import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { launch } from './browser.mjs'
import { files } from '../inlet/assets.js'

const gpu = process.argv.includes('--webgpu')
const hosted = process.argv.includes('--hosted')
const backend = gpu ? 'webgpu' : 'webgl'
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
const origin = 'http://127.0.0.1:59621'
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, hasTouch: true })
  page.setDefaultTimeout(100000)
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message.slice(0, 450))
  })
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(msg.text())
      console.error(msg.text().slice(0, 450))
    }
  })
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url())
    if (hosted && u.origin === origin) {
      if (u.pathname === '/inlet/')
        return route.fulfill({ path: resolve('dist/inlet/index.html'), contentType: 'text/html' })
      if (
        /^\/inlet\/app-[a-f0-9]{16}\.js$/.test(u.pathname) ||
        files.some((name) => u.pathname === '/assets/' + name)
      )
        return route.fulfill({ path: resolve('dist' + u.pathname) })
    }
    if (u.origin === origin && u.pathname === '/inlet/')
      return route.fulfill({ path: resolve('captures/Anua-Inlet.html'), contentType: 'text/html' })
    errors.push('Unexpected external request ' + u.origin)
    return route.abort()
  })
  await page.goto(origin + '/inlet/?verify&backend=' + backend)
  await page.waitForFunction(() => window.inlet || window.inletError)
  const api = await page.evaluate(() => window.inlet?.api || window.inletError)
  assert.equal(api, gpu ? 'WebGPU' : 'WebGL 2')
  async function step(ticks) {
    return page.evaluate(async (n) => {
      const sim = window.inlet
      sim.advance(n)
      if (sim.renderer.backend.isWebGPUBackend)
        await sim.renderer.backend.device.queue.onSubmittedWorkDone()
      const s = sim.model
      return {
        view: sim.view,
        yaw: sim.yaw,
        paused: sim.paused,
        comparing: sim.comparing,
        tick: s.tick,
        rain: s.rain,
        fall: s.fall,
        events: s.events.length,
        stuck: s.leaves.filter((l) => l.stuck).length,
        fish: s.fish.map((f) => f.mode),
      }
    }, ticks)
  }
  async function capture(name) {
    const png = await page.screenshot({ path: 'captures/inlet-' + backend + '-' + name + '.png' })
    const { width, height } = await sharp(png).metadata()
    const stats = await sharp(
      await sharp(png)
        .extract({
          left: Math.floor(width / 4),
          top: Math.floor(height / 4),
          width: Math.floor(width / 2),
          height: Math.floor(height / 2),
        })
        .toBuffer(),
    ).stats()
    assert.ok(Math.max(...stats.channels.map((c) => c.stdev)) > 10, 'blank scene')
    assert.deepEqual(errors, [])
    const fit = await page.evaluate(() =>
      Array.from(document.querySelectorAll('header button,footer button')).every((b) => {
        const r = b.getBoundingClientRect()
        return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && r.top >= 0
      }),
    )
    assert.ok(fit, 'controls outside viewport')
    console.log(backend, name, width, height)
  }
  const click = (id) => page.locator('#' + id).click()
  await capture('mouth')
  await click('next')
  await click('storm')
  const impact = await step(277)
  assert.equal(impact.view, 1)
  assert.equal(impact.fall, 1)
  assert.equal(impact.rain, 1)
  assert.ok(impact.fish.includes('dart'))
  await capture('impact')
  await click('next')
  const downstream = await step(143)
  assert.ok(downstream.stuck > 0)
  assert.ok(downstream.fish.every((mode) => mode === 'shelter'))
  await capture('overhead')
  // Compare the simulated fields and object states at the same tick across APIs.
  const state = await page.evaluate(() => {
    const { flow, fish, leaves, film, foam } = window.inlet.model
    return JSON.stringify([
      fish,
      leaves,
      ...[flow.depth, flow.bed, flow.u, flow.v, flow.c, film, foam].map((a) => Array.from(a)),
    ])
  })
  console.log('tick 420 state', createHash('sha256').update(state).digest('hex'))
  await click('pause')
  assert.equal(await page.evaluate(() => window.inlet.paused), true)
  await click('branch')
  const restored = await step(720)
  assert.equal(restored.fall, 0)
  assert.equal(restored.stuck, 0)
  assert.equal(restored.rain, 0)
  assert.equal(restored.paused, false)
  await click('next')
  assert.equal((await step(0)).view, 3)
  await capture('dive')
  await click('reset')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForFunction(() => document.querySelector('canvas').width === 390)
  assert.equal((await step(0)).tick, 0)
  await capture('phone')
  await page.touchscreen.tap(195, 475)
  assert.equal((await step(10)).events, 1)
  await page.mouse.move(191, 244)
  await page.mouse.down()
  await page.mouse.move(251, 286)
  await page.mouse.up()
  assert.ok(Math.abs((await step(2)).yaw) > 0.1)
  await page.setViewportSize({ width: 844, height: 390 })
  await page.waitForFunction(() => document.querySelector('canvas').width === 844)
  await click('settings')
  await page.selectOption('#scale', '67')
  assert.deepEqual(
    await page.evaluate(() => [
      document.querySelector('canvas').width,
      localStorage.getItem('anua.renderScale'),
    ]),
    [565, null],
  )
  await click('run')
  const trial = await step(330)
  assert.ok(trial.comparing)
  assert.equal(trial.tick, 330)
  await capture('landscape')
  await step(396)
  await capture('submerge')
  await step(252)
  await capture('resurface')
  assert.equal((await step(222)).comparing, false)
  assert.ok(await page.locator('#results').isVisible())
  await click('close')
  await click('reset')
  assert.equal((await step(0)).tick, 0)
  await click('storm')
  await page.setViewportSize({ width: 320, height: 650 })
  await page.waitForFunction(() => document.querySelector('canvas').width === 214)
  await step(30)
  await capture('narrow')
  assert.deepEqual(errors, [])
  console.log('Verified', api, await page.locator('#hardware').innerText())
} finally {
  await browser.close()
}
