// Numeric checks for live gear-menu changes. Run against the local build, with PC=1 for /pc/.
import assert from 'node:assert/strict'
import { launchGpu } from './browser.mjs'

const pc = process.env.PC === '1'
const origin = 'http://127.0.0.1:' + (process.env.PORT || 3000)
assert.equal(new URL(origin).hostname, '127.0.0.1')
const route = pc ? '/pc/' : '/gpu/'
const tiled = process.env.RESOLVE_TILES === '1'
const tiles = tiled ? '&resolveTiles=1' : ''
const browser = await launchGpu()
const errors = []
try {
  const page = await browser.newPage({
    // Normal checks use 192 × 288. A denser reference can resolve small
    // patches of exposed foam on a targeted offline history replay.
    viewport: { width: 320, height: 480 },
    deviceScaleFactor: (process.env.HISTORY_MODEL || process.env.SPATIAL_RUN) && process.env.HISTORY_DENSE === '1' ? 1.8 : 0.6,
    isMobile: !pc,
    hasTouch: !pc,
  })
  page.setDefaultTimeout(process.env.CLIP_PI === '1' ? 540000 : 240000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.route('**/*', (request) => {
    const url = new URL(request.request().url())
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return request.continue()
    errors.push('Unexpected request ' + url.pathname)
    return request.abort()
  })
  await page.addInitScript(() =>
    new MutationObserver((_, observer) => {
      if (document.body?.dataset.ready === 'true') {
        window.anua?.stop()
        observer.disconnect()
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-ready'] }),
  )
  await page.goto(origin + route + '?verify&stats=0' + tiles)
  await page.waitForFunction(
    () => document.body.dataset.ready === 'true' || document.querySelector('#state a'),
    null, { polling: 100 },
  )
  assert.equal(
    await page.getAttribute('body', 'data-ready'),
    'true',
    JSON.stringify(errors) + ' ' + (await page.locator('#state').textContent()),
  )
  assert.equal(new URL(page.url()).pathname, route)
  assert.match(await page.locator('#resolution').textContent(), /WebGPU/)
  page.setDefaultTimeout(30000)
  if (process.env.SPATIAL_RUN) {
    const { SPATIAL_RUN, SPATIAL_OUT } = process.env
    assert.ok(['train', 'score'].includes(SPATIAL_RUN) && SPATIAL_OUT)
    const { collectHistory } = await import('./collect-history.mjs')
    const model = SPATIAL_RUN === 'score' ? { version: 'spatial-v1' } : null
    for (const scale of (process.env.HISTORY_SCALE || '67,75,50').split(',')) {
      const env = { ...process.env, HISTORY_SCALE: scale }
      await collectHistory(page, SPATIAL_OUT + '-' + scale + '.jsonl', false, env, model)
      assert.deepEqual(errors, [])
    }
  } else if (process.env.HISTORY_MODEL) {
    const { checkNeuralHistory } = await import('./check-neural-history.mjs')
    await checkNeuralHistory(page)
    assert.deepEqual(errors, [])
  } else await checkModes(page)
} finally {
  await browser.close()
}

async function checkModes(page) {
  if (!pc) {
    const quick = page.locator('#quickResolution')
    const value = (id) => page.locator('#' + id).inputValue()
    assert.equal(await value('superResolution'), 'native')
    assert.equal(await value('effectScale'), 'balanced')
    await quick.evaluate(button => button.click())
    assert.equal(await value('superResolution'), 'automatic')
    assert.equal(await value('effectScale'), 'auto')
    await quick.evaluate(button => button.click())
    assert.equal(await value('superResolution'), 'native')
    assert.equal(await value('effectScale'), 'balanced')
    assert.equal(await quick.getAttribute('aria-pressed'), 'false')
  }
  // A software adapter can wait for presentation long after the game is
  // ready. Keep UI activation independent of the paused animation loop.
  await page.locator('#gear').evaluate(button => button.click())
  await page.locator('#settings').evaluate(button => button.click())
  const mode = page.locator('#superResolution')
  const scale = page.locator('#renderScale')
  const profile = page.locator('#reconstructionProfile')
  const profileInfo = page.locator('#profileInfo')
  const tracking = page.locator('#surfaceTracking')
  const sharpness = page.locator('#sharpness')
  const strength = page.locator('#sharpnessValue')
  const internal = page.locator('#internal')
  async function setSharpness(value) {
    await sharpness.evaluate((input, value) => {
      input.value = String(value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
    }, value)
    assert.equal(await strength.textContent(), value + '%')
  }
  assert(await mode.isVisible())
  assert(await sharpness.isVisible())
  assert.equal(await sharpness.inputValue(), '0')
  assert.equal(await strength.textContent(), '0%')
  assert(await scale.isHidden())
  assert(await page.locator('#mobileGraphics').isHidden())
  await page.locator('#graphicsTab').focus()
  await page.keyboard.press('ArrowRight')
  assert(await page.locator('#hour').isVisible())
  await page.keyboard.press('End')
  assert(await page.locator('#benchmark').isVisible())
  await page.keyboard.press('Home')
  assert(await mode.isVisible())
  const output = await page.evaluate(() => [anua.renderer.domElement.width, anua.renderer.domElement.height])
  const states = []
  async function check(name, percent) {
    const state = await page.evaluate(() => {
      const { view, renderer } = anua
      return {
        output: [renderer.domElement.width, renderer.domElement.height],
        samples: view.samples,
        active: !!view.reconstruction?.active,
        bytes: view.reconstruction?.bytes ?? 0,
      }
    })
    const temporal = name !== 'native' && name !== 'custom'
    assert.equal(await mode.inputValue(), name)
    assert.equal(await scale.inputValue(), name === 'automatic' ? 'auto' : String(percent))
    assert.equal(await scale.isVisible(), name === 'custom')
    assert.equal(await page.locator('#mobileGraphics').isVisible(), !pc && name === 'custom')
    assert.equal(await page.locator('#activeScale').textContent(), percent + '%')
    assert.equal(await profile.isVisible(), temporal)
    assert.equal(await profileInfo.isVisible(), temporal)
    assert.equal(await profile.isEnabled(), temporal)
    if (temporal) {
      assert.equal(await profile.inputValue(), 'advanced')
      assert.equal((await profileInfo.textContent()).includes('Shared samples'), tiled)
    }
    assert.equal(await tracking.isVisible(), temporal)
    assert.equal(await tracking.isEnabled(), temporal)
    if (temporal) assert(await tracking.isChecked())
    const label = await internal.textContent()
    assert.equal(label.includes('Temporal reconstruction'), temporal, label)
    if (name === 'aa') assert.match(label, /Native AA/)
    if (name === 'aa' || name === 'automatic') {
      const overflow = await page.locator('#panel').evaluate(el => el.scrollWidth - el.clientWidth)
      assert(overflow <= 1, name + ' caused horizontal scrolling by ' + overflow + 'px')
    }
    assert.deepEqual(state.output, output)
    assert.equal(state.samples, temporal ? 0 : 4)
    assert.equal(state.active, temporal)
    assert.equal(state.bytes > 0, temporal)
    states.push([name, percent, state.samples, state.bytes])
  }
  let t = 4
  const cove = [-8.7, -3.6, 0.83, -0.2]
  const turn = [-8.65, -3.6, 0.85, -0.2]
  async function step(pose = cove) {
    const frame = await page.evaluate(async ({ t, pose }) => {
      anua.frame(...pose, t, 12)
      await anua.renderer.settle()
      return anua.view.reconstruction?.inspect() ?? null
    }, { t, pose })
    t += 0.03
    assert.deepEqual(errors, [])
    return frame
  }
  function report(motion, { profile, tiled, input, phases, tags, reuse, moved, leafEdges, edgeReuse }) {
    console.log(JSON.stringify({ motion, profile, tiled, input, phases, tags, reuse, moved, leafEdges, edgeReuse }))
    for (const counts of [tags, reuse, moved]) assert.equal(counts.length, 9)
    assert.equal(tags.reduce((sum, n) => sum + n, 0), output[0] * output[1])
    assert.equal(reuse[4], 0, 'reactive surfaces must use current samples')
    assert.equal(moved[7], 0, 'static bed followed the moving water')
  }

  await check('native', 100)
  await page.evaluate(() => {
    for (const id of ['waterMesh', 'waterParticles', 'waterParticleEffects']) {
      const input = document.getElementById(id)
      if (input.checked) input.click()
    }
  })
  // Cross the MSAA / temporal boundary at the very same target size.
  await mode.selectOption('custom')
  await scale.selectOption('75')
  await check('custom', 75)
  assert.equal(await step(), null)
  await mode.selectOption('quality')
  await check('quality', 75)
  await setSharpness(35)
  const first = await step()
  const move = await step(turn)
  // At software-test resolution give subpixel surface drift time to cross
  // a quantization step while staying inside the 100 ms continuity limit.
  t += 0.05
  const hold = await step(turn)
  report('shore turn', move)
  report('moving water', hold)
  assert.deepEqual(first.input, output.map((n) => Math.round(n * 0.75)))
  assert(first.reuse.every((n) => n === 0))
  assert(move.reuse[1] > 50 && move.reuse[2] > 5, 'missing terrain or hull history in motion')
  assert(move.tags[4] + move.tags[6] + move.tags[7] + move.tags[8] > 50, 'missing water coverage')
  assert(move.moved[6] + hold.moved[6] > 0, 'no water motion distinct from camera motion')
  assert(move.tags[6] + hold.tags[6] > 0 && move.reuse[6] + hold.reuse[6] > 0, 'no water history')

  // Effects-only changes must retain depth and coverage at a fixed input.
  const effects = page.locator('#effectScale')
  await effects.selectOption(pc ? 'balanced' : 'full')
  const changed = await step(turn)
  assert(changed.reuse[1] > 0, 'secondary effect resize discarded the terrain history')
  await effects.selectOption('auto')
  assert.equal(first.profile, 'advanced')
  assert.equal(first.tiled, tiled)
  assert.equal(first.phases, 14)
  await profile.selectOption('linear')
  const linear = await step(turn)
  assert.equal(linear.profile, 'linear')
  assert(linear.reuse.every(n => n === 0), 'profile switch retained old pixels')
  const lit = await step(turn)
  report('linear light', lit)
  assert(lit.reuse[1] > 0)
  await profile.selectOption('classic')
  const classic = await step(turn)
  assert.equal(classic.phases, 8)
  assert.equal(classic.leafEdges, 0)
  assert(move.leafEdges + hold.leafEdges > 0, 'missing partially covered leaves')
  assert(classic.reuse.every(n => n === 0))
  await profile.selectOption('advanced')
  await step(turn)
  assert((await step(turn)).reuse[1] > 0)

  // Switch spatial filters without changing the camera, scale or tracking.
  // Both directions must restart jitter and drop the other filter's history.
  for (const name of ['neural', 'advanced']) {
    await profile.selectOption(name)
    const cold = await step(turn)
    assert.equal(cold.profile, name)
    assert.equal(cold.tiled, tiled)
    assert.deepEqual(cold.input, first.input)
    assert.deepEqual(cold.jitter, first.jitter)
    assert.equal(cold.bytes, first.bytes)
    assert(cold.reuse.every(n => n === 0), name + ' retained old pixels')
    const warm = await step(turn)
    report('shore filter switch', warm)
    assert(warm.reuse[1] > 0, name + ' failed to rebuild history')
    assert(warm.tags[6] + warm.tags[7] + warm.tags[8] > 0, name + ' lost tracked water')
  }

  // Hold the camera still so the resets cannot be attributed to a camera cut.
  await tracking.evaluate(input => input.click())
  const off = await step(turn)
  report('tracking off', off)
  assert.equal(await tracking.isChecked(), false)
  assert.equal(off.tags[5] + off.tags[6] + off.tags[7] + off.tags[8], 0)
  assert(off.tags[4] > 50 && off.reuse.every(n => n === 0), 'tracking switch retained history')
  await tracking.evaluate(input => input.click())
  const on = await step(turn)
  report('tracking restored', on)
  assert(await tracking.isChecked())
  assert(on.reuse.every(n => n === 0), 'restored tracking retained history')
  const cut = await step([-8.65, -3.6, -2.4, -0.2])
  assert(cut.reuse.every((n) => n === 0), 'camera cut retained history')

  await mode.selectOption('custom')
  await scale.selectOption('80')
  await check('custom', 80)
  assert.equal(await step(), null)
  for (const [name, percent] of [
    ['ultra', 85], ['balanced', 67], ['performance', 50], ['automatic', pc ? 85 : 75],
  ]) {
    await mode.selectOption(name)
    await check(name, percent)
    if (name === 'automatic') {
      assert.equal(await page.locator('#effectScale').inputValue(), 'auto')
      assert.match(await page.locator('#superInfo').textContent(), pc ? /60 FPS/ : /30 FPS/)
    }
    const frame = await step()
    if (name === 'performance') {
      assert.equal(frame.phases, 32)
      assert.match(await profileInfo.textContent(), /32-frame cycle/)
    }
    assert.deepEqual(frame.input, output.map((n) => Math.round(n * percent / 100)))
    assert(frame.reuse.every((n) => n === 0), name + ' retained stale history')
  }
  await mode.selectOption('native')
  await check('native', 100)
  assert.equal(await step(), null)
  // Enter Native AA at unchanged input dimensions and face the canopy.
  await mode.selectOption('aa')
  await check('aa', 100)
  assert.equal(await sharpness.inputValue(), '35')
  await setSharpness(100)
  const forest = [0.38, 28.13, -1.97, 0.18]
  const cold = await step(forest)
  t += 0.05
  const leaves = await step(forest)
  report('native AA reset', cold)
  report('native AA foliage', leaves)
  assert.deepEqual(cold.input, output)
  assert(cold.reuse.every(n => n === 0), 'Native AA retained stale history')
  assert(cold.tags[5] > 0 && leaves.reuse[5] > 0, 'Native AA failed to seed leaf history after a cut')
  assert(move.tags[5] + leaves.tags[5] > 0 && move.reuse[5] + leaves.reuse[5] > 0, 'no foliage history')
  let wind = move.moved[5] + hold.moved[5] + leaves.moved[5]
  if (!wind) {
    // Gusts are intermittent in the sheltered understory. Also try exposed palms.
    const palms = [-.52, 2.38, -.53, .63]
    await step(palms)
    t += .05
    const gust = await step(palms)
    report('exposed palms', gust)
    wind += gust.moved[5]
  }
  assert(wind > 0, 'no leaf motion distinct from camera motion')
  if (pc) {
    // Warm the swash before following one stone through the retreat.
    // A clock jump alone would start with an empty surface film.
    await page.evaluate(() => {
      const effects = document.getElementById('waterParticleEffects')
      if (!effects.checked) effects.click()
      const { view, player } = anua
      player.reset()
      view.reset()
      Object.assign(player, { x: -4.655, y: .955, z: -.425, yaw: -.65, heading: -.65, pitch: -.96, third: false })
      for (let j = 0; j < 57; j++) {
        const time = 1.3 + j / 30
        view.swash.update(time, 12, player)
        view.water.step(time, player)
      }
    })
    let movingFilm = 0, retainedFilm = 0
    // Keep the early rejection checks. In bright shallow water the
    // first stable patch can appear well after the initial 300 ms.
    for (let j = 0; j < 36; j++) {
      const frame = await page.evaluate(async t => {
        const { view, player, renderer } = anua
        view.render(player, t, 12, null)
        await renderer.settle()
        return view.reconstruction.inspect()
      }, 3.2 + j / 20)
      report('stone ' + j, frame)
      movingFilm += frame.moved[8]
      retainedFilm += frame.reuse[8]
      assert.deepEqual(errors, [])
    }
    assert(movingFilm > 0 && retainedFilm > 0, 'no stable exposed foam in the warmed retreat')
  } else {
    // Exercise opposing sheet motion in a near view and a turn through
    // the wash. Only an opaque, stable water draw may reuse class 8.
    const beach = [-5.83, 2.27, -.888, -.99]
    const wash = [-8.1, -4.3, 1.12, -.48]
    for (const [pose, time] of [[beach, 2.22], [wash, 8.5], [[-4.85,-5.4,2.55,-.72],10.91]]) {
      t = time
      const cut = await step(pose)
      assert(cut.reuse.every(n => n === 0))
      for (let j = 0; j < 2; ++j) report('wash ' + time, await step(pose))
    }
  }
  if (process.env.RESOLVE_ZOOM === '1') {
    await mode.selectOption('quality')
    await profile.selectOption('advanced')
    const previous = await page.evaluate(() => {
      const { view, player } = anua
      player.third = false
      view.cameraCut()
      const effect = view.reconstruction
      const draw = effect.draw
      window.restoreZoomDraw = () => { effect.draw = draw }
      effect.draw = (...args) => {
        const inspect = args[5]
        args[5] = (device, encoder, data, inputs) => {
          window.zoomContinuity = data[50]
          inspect?.(device,encoder,data,inputs)
        }
        return draw(...args)
      }
      return view.camera.zoom
    })
    await step(turn)
    await step(turn)
    await page.evaluate(() => anua.view.zoom(-1, false))
    const zoomed = await step(turn)
    assert.equal(await page.evaluate(() => window.zoomContinuity), .5)
    assert(await page.evaluate(() => anua.view.camera.zoom) > previous)
    assert(zoomed.reuse[1] > 0, 'Optical zoom discarded all visible terrain')
    report('smooth optical zoom', zoomed)
    await profile.selectOption('linear')
    const cut = await step(turn)
    assert.equal(await page.evaluate(() => window.zoomContinuity), 0)
    assert(cut.reuse.every(n => n === 0), 'Profile change retained zoom history')
    await profile.selectOption('advanced')
    await page.evaluate(() => {
      window.restoreZoomDraw()
      delete window.restoreZoomDraw
      delete window.zoomContinuity
    })
  }
  await setSharpness(0)
  await mode.selectOption('quality')
  await mode.selectOption('custom')
  await scale.selectOption('100')
  await check('native', 100)
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ route, driver: await page.evaluate(() => anua.driver), output, states }))

  if (process.env.HISTORY_DATA) {
    const { collectHistory } = await import('./collect-history.mjs')
    await collectHistory(page, process.env.HISTORY_DATA)
    assert.deepEqual(errors, [])
  }

  // Ordinary play reads storage. Seed the browser profile, load the first
  // real frame in that mode, then switch back through the actual controls.
  if (process.env.RETURNING === '1') {
    page.setDefaultTimeout(process.env.CLIP_PI === '1' ? 540000 : 240000)
    await page.evaluate(() => {
      localStorage.setItem('anua.renderScale', '67')
      localStorage.setItem('anua.superResolution', 'balanced')
      localStorage.setItem('anua.sharpness', '42')
      localStorage.setItem('anua.reconstructionProfile', 'linear')
      localStorage.setItem('anua.surfaceTracking', 'false')
    })
    async function returnToGame(expected) {
      await page.goto(origin + route + (tiled ? '?resolveTiles=1' : ''))
      await page.waitForFunction(() => document.body.dataset.ready || document.querySelector('#state a'),
        null, { polling: 100 })
      assert.equal(await page.getAttribute('body', 'data-ready'), 'true', JSON.stringify(errors))
      assert.equal(await mode.inputValue(), 'balanced')
      assert.equal(await scale.inputValue(), '67')
      assert.match(await internal.textContent(), /Temporal reconstruction/)
      assert.equal(await sharpness.inputValue(), '42')
      assert.equal(await strength.textContent(), '42%')
      assert.equal(await tracking.isChecked(), false)
      assert.equal(await profile.inputValue(), expected)
      await page.locator('#gear').evaluate(button => button.click())
      await page.locator('#settings').evaluate(button => button.click())
    }
    await returnToGame('linear')
    await profile.selectOption({ label: 'Neural spatial' })
    assert.equal(await page.evaluate(() => localStorage.getItem('anua.reconstructionProfile')), 'neural')
    await returnToGame('neural')
    await profile.selectOption('classic')
    await setSharpness(58)
    await tracking.evaluate(input => input.click())
    await mode.evaluate(select => {
      select.value = 'native'
      select.dispatchEvent(new Event('change'))
    })
    assert.deepEqual(await page.evaluate(() => [
      localStorage.getItem('anua.renderScale'), localStorage.getItem('anua.superResolution'),
      localStorage.getItem('anua.reconstructionProfile'),
      localStorage.getItem('anua.sharpness'), localStorage.getItem('anua.surfaceTracking'),
    ]), ['100', 'native', 'classic', '58', 'true'])
    assert.deepEqual(errors, [])
    console.log('Balanced restored Linear light and Neural spatial. Native, sharpness and tracking persisted.')
  }
}
