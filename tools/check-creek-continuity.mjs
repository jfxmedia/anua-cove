// Offline numerical check of the jungle entrance. PC=1 selects the desktop launcher.
// Synthetic intervals drive the water clock. SwiftShader timings are not device FPS.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { land } from '../src/coast.js'
import { section } from '../src/spring-layout.js'
import { launchGpu } from './browser.mjs'

const pc = process.env.PC === '1'
const route = pc ? '/pc/' : '/'
const origin = 'http://127.0.0.1:45872'
const root = resolve('dist')
const errors = []
const browser = await launchGpu()
try {
  const page = await browser.newPage({
    viewport: pc ? { width: 480, height: 320 } : { width: 320, height: 480 },
    deviceScaleFactor: .6, isMobile: !pc, hasTouch: !pc,
  })
  page.setDefaultTimeout(540000)
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 500))
  })
  await page.route('**/*', r => {
    const url = new URL(r.request().url())
    const path = resolve(root, '.' + url.pathname + (url.pathname === route ? 'index.html' : ''))
    if (url.origin !== origin || !path.startsWith(root + '/') || url.pathname.startsWith('/api/')) {
      errors.push('Unexpected request ' + url.pathname)
      return r.abort()
    }
    return r.fulfill({ path })
  })
  await page.addInitScript(() => {
    new MutationObserver((_, observer) => {
      if (document.body?.dataset.ready === 'true') {
        window.anua.stop()
        observer.disconnect()
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-ready'] })
  })
  await page.goto(origin + route + '?verify&stats=0')
  await page.waitForFunction(() => document.body.dataset.ready || document.querySelector('#state a'))
  assert.equal(await page.getAttribute('body', 'data-ready'), 'true', await page.locator('#state').textContent())
  assert.equal(new URL(page.url()).pathname, route)
  assert.equal(await page.evaluate(() => document.body.classList.contains('touch')), !pc)
  assert.match(await page.locator('#resolution').textContent(), /WebGPU/)
  await page.locator('#superResolution').evaluate(menu => {
    menu.value = 'balanced'
    menu.dispatchEvent(new Event('change'))
  })
  assert.match(await page.locator('#internal').textContent(), /67%.*Temporal reconstruction/)
  assert.equal(await page.locator('#reconstructionProfile').inputValue(), 'advanced')
  assert(await page.locator('#surfaceTracking').isChecked())

  // Follow the surveyed stream from z=2 to z=7.1 at 30 Hz. Draw a subset of
  // poses while advancing the real swash and pool on every simulated frame.
  const path = Array.from({ length: 103 }, (_, i) => {
    const z = 2 + i / 20, x = section(z)
    return { x, y: land(x, z) + 1.62, z }
  })
  const result = await page.evaluate(async path => {
    const { player, view, renderer, hour } = anua
    const { swash, water } = view
    const flow = swash.creek.cascade
    let t = Math.ceil(anua.t), draws = 0, steps = 0, resets = 0
    const step = flow.film.step, reset = flow.reset
    flow.film.step = (...args) => {
      steps++
      return step(...args)
    }
    flow.reset = (...args) => {
      resets++
      return reset(...args)
    }
    async function frame(point, dt, draw, yaw = -Math.PI) {
      Object.assign(player, point, { yaw, heading: yaw, pitch: -.3 })
      t += dt
      const prepared = { previous: swash.last }
      const pending = swash.update(t, hour, player, !!swash.parallel, null, prepared)
      const joined = await Promise.all([pending, prepared.creek ?? prepared.falls?.join()])
      if (joined.includes(false)) throw Error('Lost a live water update')
      if (draw) {
        view.render(player, t, hour, null, null, null, null, prepared)
        await renderer.settle()
        if (!view.reconstruction?.active || renderer.info.render.calls < 10) throw Error('Missing temporal scene')
        draws++
      } else water.jetFoam.step(t, player, true)
      if (point.z >= 7.1 && flow.tick !== Math.floor(t * 60 + 1e-6))
        throw Error('Waterfall clock diverged at ' + t + ' s, tick ' + flow.tick)
    }
    for (const [i, point] of path.entries()) await frame(point, 1 / 30, i === 0 || i === 98 || i === 102)
    const inside = path.at(-1)
    const start = flow.tick
    steps = resets = 0
    // A 185.6 ms display interval advances game time by the 180 ms cap.
    for (let i = 0; i < 8; i++) await frame(inside, .18, i === 0 || i === 7)
    const slow = { ticks: flow.tick - start, steps, resets }
    await frame(inside, 1 / 30, true)
    // At z=6.9 the return step takes us just outside the 16 m boundary.
    // The solver is coasting and its foam must still be present.
    await frame(path[98], 1 / 30, true, 0)
    const retreatFoam = water.jetFoam.stats.surface
    if (!retreatFoam || flow.tick === undefined) throw Error('Short retreat cleared live waterfall foam')
    await frame(inside, 1 / 30, true)
    const gpuErrors = flow.fluid.stats.errors
    view.reset()
    if (flow.tick !== undefined) throw Error('Reset left live waterfall state')
    return { driver: anua.driver, draws, slow, retreatFoam, gpuErrors }
  }, path)
  assert.deepEqual(errors, [])
  assert.equal(result.gpuErrors, 0)
  assert.deepEqual(result.slow, { ticks: 86, steps: 86, resets: 0 })
  console.log('Creek approach, slow frames, retreat and reset passed', route, result)
} finally {
  await browser.close()
}
