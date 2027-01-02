// Exercise the built island offline, including real WebGPU draws and compute.
// SwiftShader checks correctness only. Do not publish these timings as FPS.
import { falls as brink, fallsView, landing, pool } from '../src/jungle-creek.js'
import { launchGpu } from './browser.mjs'
import { checkSwashFront } from './swash-front-check.mjs'
import { checkWaveInput } from './wave-input-check.mjs'
import { covePose } from './cove-start.mjs'
import { trailStart } from '../src/mountain.js'
import { cliffStart, pocketStart, summit } from '../src/headland.js'
import { checkRockClusters } from './check-rock-clusters.mjs'
import { checkSpringFluid } from './check-spring-fluid.mjs'
import { checkTerrainShadows } from './terrain-shadow-check.mjs'
import { checkBreakers } from './breaker-check.mjs'
import { checkRefraction } from './refraction-check.mjs'
import { checkStreamOptics, checkStreamAir } from './stream-optics-check.mjs'
import { checkBeachOptics } from './beach-optics-check.mjs'
import { checkAdaptiveWater } from './adaptive-water-check.mjs'
import { checkRain } from './rain-check.mjs'
import { checkFallsMirror } from './check-falls-mirror.mjs'
import { checkClouds } from './check-clouds.mjs'
import { checkShafts } from './check-shafts.mjs'
import { checkCloudProbe } from './cloud-probe.mjs'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import sharp from 'sharp'

const root = resolve('dist')
const folder = process.env.TOUCH ? 'captures/webgpu-touch' : 'captures/webgpu'
const previews = process.env.PREVIEWS === '1'
if (previews) await mkdir(folder, { recursive: true })
const browser = await launchGpu()
const errors = []
const touch = !!process.env.TOUCH
const route = touch ? '/' : '/gpu/'
const url = 'http://127.0.0.1:45872' + route + '?verify&stats=0' +
  (process.env.RESOLVE_TILES === '1' ? '&resolveTiles=1' : '')
async function open(supported) {
  const page = await browser.newPage({
    viewport: touch ? { width: 320, height: 480 } : { width: 480, height: 288 },
    isMobile: touch,
    hasTouch: touch,
  })
  page.setDefaultTimeout(process.env.CLIP_PI === '1' ? 540000 : 240000)
  // Gate the shader response to prove that rendering assets can load in
  // parallel. Unsupported browsers must skip both heavy downloads.
  const firstAsset = Promise.withResolvers()
  let shaders = false,
    assets = false
  await page.route('**/*', async (r) => {
    const { pathname, origin } = new URL(r.request().url())
    const path = resolve(root, '.' + (pathname === route ? route + 'index.html' : pathname))
    if (
      origin !== 'http://127.0.0.1:45872' ||
      !path.startsWith(root + '/') ||
      pathname.startsWith('/api/')
    ) {
      errors.push('Unexpected request ' + pathname)
      return r.abort()
    }
    if (/^\/assets\/.*\.(webp|glb)$/.test(pathname)) {
      assets = true
      firstAsset.resolve()
    }
    if (/^\/gpu\/island-.*\.json$/.test(pathname)) {
      shaders = true
      const timeout = setTimeout(() => firstAsset.resolve(), 10000)
      await firstAsset.promise
      clearTimeout(timeout)
      if (!assets) errors.push('Asset downloads waited for the shader library')
    }
    return r.fulfill({ path })
  })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' && (supported || !m.text().includes('WebGPU adapter')))
      errors.push(m.text().slice(0, 500))
  })
  await page.addInitScript((supported) => {
    if (!supported) Object.defineProperty(navigator, 'gpu', { value: undefined })
    const proto = HTMLCanvasElement.prototype,
      get = proto.getContext
    window.graphics = []
    proto.getContext = function (type, ...args) {
      if (type === 'webgpu' || type.startsWith('webgl')) graphics.push(type)
      const context = get.call(this, type, ...args)
      if (type === 'webgpu') window.islandContext = context
      return context
    }
    // Stop before the first free-running frame, even on very fast adapters.
    new MutationObserver(() => {
      if (document.body?.dataset.ready && !window.stopped) {
        window.stopped = true
        window.anua.stop()
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-ready'] })
  }, supported)
  await page.goto(url)
  await page.waitForFunction(() => document.body.dataset.ready || document.querySelector('#state a'))
  assert.equal(shaders, supported)
  assert.equal(assets, supported)
  return page
}
async function verifyIsland() {
  const unsupported = await open(false)
  assert.match(await unsupported.locator('#state').textContent(), /needs WebGPU/)
  assert.equal(await unsupported.locator('#state a').getAttribute('href'), url)
  assert.deepEqual(await unsupported.evaluate(() => window.graphics), [])
  await unsupported.close()
  // The standalone compute probes create their own GPU devices. Release
  // their compiler memory before allocating the full island and mirrors.
  const compute = await browser.newPage()
  await compute.route('**/*', r => r.fulfill({ body: '', contentType: 'text/html' }))
  await compute.goto('http://127.0.0.1:45872/')
  await checkRockClusters(compute)
  await checkSwashFront(compute)
  await checkBreakers(compute)
  await checkRefraction(compute)
  await checkStreamOptics(compute)
  await checkStreamAir(compute)
  await checkBeachOptics(compute)
  await checkCloudProbe(compute)
  await checkAdaptiveWater(compute)
  await compute.close()
  const page = await open(true)
  assert.deepEqual(errors, [])
  assert.equal(await page.getAttribute('body', 'data-ready'), 'true', await page.locator('#state').textContent())
  assert.deepEqual(await page.evaluate(() => window.graphics), ['webgpu'])
  assert.match(await page.locator('#resolution').textContent(), /WebGPU/)
  assert.equal(await page.locator('#renderScale').inputValue(), '100')
  assert.equal(await page.locator('#renderScale option[value="auto"]').count(), Number(touch))
  const caps = await page.evaluate(() => anua.renderer.capabilities)
  assert(caps.enabledTextures <= caps.maxTextures && caps.enabledSamplers <= caps.maxSamplers)
  assert.equal(caps.separateSea, caps.enabledTextures >= 17 && caps.enabledSamplers >= 16)
  const limits = await page.locator('#textureLimits').innerText()
  assert(limits.includes(caps.enabledTextures + ' of ' + caps.maxTextures + ' textures'))
  assert(limits.includes(caps.enabledSamplers + ' of ' + caps.maxSamplers + ' samplers'))
  console.log('WebGPU texture limits', limits)
  assert.equal(await page.evaluate(() => anua.view.indirect.mode), 'off')
  assert.equal(await page.evaluate(() => anua.study.waves.backend), 'WebGPU')
  assert((await page.evaluate(() => anua.study.waves.dispatches)) > 0)
  assert.equal(await page.locator('#waterBar').count(), 0)
  assert(await page.locator('#branch').isHidden())
  assert(await page.locator('#benchmark').isHidden())
  assert(await page.locator('#telemetry').isHidden())
  assert(await page.locator('#settings').isHidden())
  assert.equal(await page.locator('#run').isVisible(), touch)
  await page.locator('#gear').click()
  await page.locator('#settings').click()
  assert(await page.locator('#panel').isVisible())
  assert(await page.locator('#mobileGraphics').isHidden())
  await page.click('#toolsTab')
  await page.click('#waterTools summary')
  assert(await page.locator('#waterView').isVisible())
  await page.click('#waterTools summary')
  await page.click('#data summary')
  assert(await page.locator('#resolution').isVisible())
  await page.click('#data summary')
  assert(await page.locator('#resolution').isHidden())
  assert(await page.locator('#waterSurface').isChecked())
  assert(!(await page.locator('#waterMesh').isChecked()))
  assert(!(await page.locator('#waterParticles').isChecked()))
  assert(await page.locator('#waterParticleEffects').isChecked())
  if (process.env.RAIN_ONLY === '1') {
    await page.keyboard.press('Escape')
    await checkRain(page)
    assert.deepEqual(errors, [])
    console.log('WebGPU rain passed on', route, await page.evaluate(() => anua.driver))
    return
  }
  // Hold a single pose for every layer combination. End with just the shaded
  // surface for the optical checks below.
  const layers = ['#waterSurface', '#waterMesh', '#waterParticles']
  for (const mask of [3, 7, 6, 2, 0, 4, 5, 1]) {
    for (const [i, selector] of layers.entries()) {
      await page.locator(selector).setChecked(!!(mask & (1 << i)))
    }
    const actual = await page.evaluate(async () => {
      const { view, player, renderer, t, hour } = anua
      view.render(player, t, hour, null)
      await renderer.settle()
      const water = view.water
      return [water.air.particles.material.visible, water.films.material.uniforms.showMesh.value,
        water.films.material.visible]
    })
    assert.deepEqual(actual, [!!(mask & 1), !!(mask & 2), !!(mask & 3)])
    assert.deepEqual(errors, [])
  }
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('#gear').getAttribute('aria-expanded'), 'false')
  // Retain the actual stick bounds for the two-thumb test.
  const hideHud = await page.addStyleTag({ content: '#hud { visibility:hidden!important }' })
  const frames = new Set()
  async function capture(name) {
    const info = await page.evaluate(async () => {
      await anua.renderer.settle()
      return anua.renderer.info.render
    })
    assert(
      info.calls > 10 && info.calls < 600 && info.triangles > 10000,
      name + ' ' + JSON.stringify(info),
    )
    if (previews) {
      const image = await page.screenshot({ path: folder + '/' + name + '.png' })
      const stats = await sharp(image).stats()
      assert(stats.channels[0].stdev > 2, name + ' has no detail')
      frames.add(image.toString('base64'))
    }
    console.log(name, info.calls, 'draws', info.triangles, 'triangles')
    assert.deepEqual(errors, [])
  }
  assert.equal(await page.locator('#waterView').inputValue(), 'cove')
  assert.equal(await page.locator('#time').textContent(), '08:30')
  const pose = await page.evaluate(() => {
    const { x, z, yaw, pitch, third } = anua.player
    return [x, z, yaw, pitch, third]
  })
  assert.deepEqual(pose, [...covePose, false])
  assert.equal(await page.getAttribute('#nextView', 'aria-label'), 'Next view, Falls')
  await capture('opening-cove')
  const reference = touch ? 'balanced' : 'full'
  assert.equal(await page.locator('#effectScale').inputValue(), reference)
  const original = await page.evaluate(() => anua.view.effects)
  assert.equal(await page.evaluate(() => anua.view.phoneEffects), touch)
  assert.equal(original.caustics, touch ? '640 × 800' : '1536 × 1920')
  if (touch) {
    const apply = (id) => page.evaluate(async (id) => {
      document.getElementById(id).click()
      anua.frame(-0.52, 2.38, -0.53, -0.27, 3.1, 9.7)
      await anua.renderer.settle()
      return ['renderScale', 'effectScale', 'reflections'].map((key) => document.getElementById(key).value)
    }, id)
    assert.deepEqual(await apply('maxGraphics'), ['auto', 'auto', 'adaptive'])
    assert.equal((await page.evaluate(() => anua.view.effects)).caustics, '1536 × 1920')
    assert.equal(await page.evaluate(() => anua.view.phoneEffects), false)
    assert.match(await page.locator('#internal').textContent(), /full · 100%/)
    assert.deepEqual(await apply('smoothGraphics'), ['75', 'balanced', 'adaptive'])
    assert.equal(await page.evaluate(() => anua.view.phoneEffects), true)
    assert.match(await page.locator('#internal').textContent(), /balanced · 75%/)
    assert.match(await page.locator('#textureLimits').textContent(), /16 visible breakers/)
    await page.evaluate(() => {
      const selector = document.querySelector('#renderScale')
      selector.value = '100'
      selector.dispatchEvent(new Event('change'))
    })
    assert.equal(await page.getAttribute('#smoothGraphics', 'aria-pressed'), 'false')
    console.log('Max Auto, Smooth and manual overrides passed')
  }
  // Rebuild the ray grid and all dependent bindings in a live WebGPU session.
  const changeEffects = (preset) =>
    page.evaluate(async (choice) => {
      const selector = document.querySelector('#effectScale')
      selector.value = choice
      selector.dispatchEvent(new Event('change'))
      anua.frame(-0.52, 2.38, -0.53, -0.27, 3.1, 9.7)
      await anua.renderer.settle()
      return anua.view.effects
    }, preset)
  const economy = await changeEffects('economy')
  assert.equal(await page.evaluate(() => anua.view.phoneEffects), touch)
  assert.equal(economy.caustics, '512 × 640')
  assert.notEqual(economy.lighting, original.lighting)
  assert.notEqual(economy.mirror, original.mirror)
  assert.deepEqual(await changeEffects(reference), original)
  assert.deepEqual(errors, [])
  if (touch) {
    const session = await page.context().newCDPSession(page)
    const send = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints })
    const stick = await page.locator('#joystick').boundingBox()
    const a = { x: stick.x + stick.width / 2, y: stick.y + stick.height / 2, id: 17 },
      b = { x: 201, y: 218, id: 25 }
    const initial = await page.evaluate(() => anua.player.yaw)
    await send('touchStart', [{ ...a, y: 232 }])
    await send('touchMove', [{ ...a, x: a.x + 56, y: 185 }])
    assert.equal(await page.evaluate(() => anua.read().forward), 0)
    assert.equal(await page.evaluate(() => anua.read().side), 0)
    assert((await page.evaluate(() => anua.player.yaw)) < initial - 0.2)
    assert.deepEqual(await page.locator('#joystick').boundingBox(), stick)
    await send('touchEnd', [])
    const yaw = await page.evaluate(() => anua.player.yaw)
    await send('touchStart', [a])
    await send('touchStart', [a, b])
    await send('touchMove', [
      { ...a, y: a.y - 100 },
      { ...b, x: 255 },
    ])
    const state = await page.evaluate(() => ({ forward: anua.read().forward, yaw: anua.player.yaw }))
    assert(state.forward > 0.9 && state.yaw < yaw - 0.2)
    await send('touchEnd', [])
    assert.equal(await page.evaluate(() => anua.read().forward), 0)
  }
  await page.evaluate(() => anua.frame(-0.52, 2.38, -0.53, -0.27, 3.2, 9.7))
  await capture('beach')
  await page.evaluate(() => anua.frame(-1.06, -5.6, Math.PI + 0.24, 0.13, 4, 9.7))
  await capture('turn')
  const sight = await page.evaluate(() => {
    const { aboveSurface, surface } = anua.view.grackle.habitat
    let skipped = 0
    for (let i = 0; i < 5000; i++) {
      const x = -23.5 + (i * 1.271) % 42.5, z = -13.8 + (i * 1.783) % 31.8
      if (aboveSurface(x, surface(x, z), z)) throw Error('Sight test missed ground or a rock')
      if (aboveSurface(x, 5, z)) skipped++
    }
    return skipped
  })
  assert(sight > 1000)
  // Follow a real hunt. The opening no longer places a kingfisher
  // on the closest fork or guarantees a strike on a particular frame.
  const hunt = await page.evaluate(async () => {
    const { view, player, renderer } = anua
    const river = view.riverBirds
    river.reset()
    anua.frame(5.12, 6.67, 3.055, -0.296, 2.22, 8.5)
    // Check the live planting and the same frame that draws the creek.
    // The pair can be airborne or hidden among the leaves on this visit.
    const pair = view.todies.birds
    if (pair.length !== 2 || pair.some(b => !b.active || !b.site || !Number.isFinite(b.x + b.y + b.z)))
      throw Error('Missing flycatcher or streamside support')
    const king = river.birds[0]
    const start = Math.hypot(king.x - player.x, king.z - player.z)
    let t = 2.22
    for (let i = 1; i <= 600 && !king.events.hits; i++) {
      t = 2.22 + i / 10
      river.step(t, player, 8.5)
    }
    anua.frame(king.x, king.z - 3, Math.PI, -0.42, t, 8.5)
    await renderer.settle()
    return [river.birds.length, river.fish.length, start > 5, king.events.moves > 0,
      king.events.hits, !!river.splash]
  })
  assert.deepEqual(hunt, [3, 15, true, true, 1, true])
  assert.deepEqual(errors, [])
  console.log('Creek hunt reached the water after a change of perch')
  const forest = await page.evaluate(async starts => {
    const { view, player, renderer } = anua
    const flock = view.canopyBirds
    const flights = []
    for (const [i, [x, z, yaw, pitch, start]] of starts.entries()) {
      flock.reset()
      anua.frame(x, z, yaw, pitch, start, 8.5)
      if (view.grackle.rigs.some(r => r.root.visible)) throw Error('Beach flock still active inland')
      const pair = flock.birds.slice(2 * i, 2 * i + 2)
      for (let frame = 1; frame <= 1200; frame++) {
        const t = start + frame / 20
        flock.step(t, player, 8.5)
        const bird = pair.find(b => b.air > 0.65 && b.open > 0.5)
        if (!bird) continue
        const dx = bird.x - x, dz = bird.z - z
        anua.frame(x, z, Math.atan2(-dx, -dz),
          Math.atan2(bird.y - player.y, Math.hypot(dx, dz)), t, 8.5)
        await renderer.settle()
        flights.push(bird.species)
        break
      }
    }
    return flights
  }, [trailStart(243, -1.58, 0.18), trailStart(622, -0.993, 0.406)])
  assert.deepEqual(forest, ['tanager', 'trogon'])
  assert.deepEqual(errors, [])
  console.log('Both forest pairs flew under WebGPU')
  const visit = await page.evaluate(async () => {
    const { view, player, renderer } = anua
    const flock = view.seabirds, [pelican, frigate] = flock.birds
    const beach = [-2.54, 0.68, -0.368, -0.068], start = 2.22
    flock.reset(true)
    anua.frame(...beach, start, 8.5)
    if (!view.grackle.rigs.every(r => r.root.visible)) throw Error('Beach flock failed to resume')
    for (let i = 1; i <= 245; i++) flock.step(start + i / 20, player, 8.5)
    const t = start + 12.25
    anua.frame(...beach, t, 8.5)
    await renderer.settle()
    const cap = pelican.site
    if (!cap || cap.broken || pelican.y !== cap.top) throw Error('Pelican missed its piling')
    anua.frame(...beach, t + 0.1, 22)
    const asleep = pelican.state === 'rest' && pelican.blink === 1
    anua.frame(cap.x, cap.z + 4.6, 0, 0.08, t + 0.2, 22)
    const awake = pelican.state === 'launch' && pelican.blink === 0
    anua.frame(cap.x, cap.z + 4.6, 0, 0.08, t + 0.95, 22)
    await renderer.settle()
    return [pelican.events.landings, asleep, awake, pelican.events.alarms, pelican.air > 0, frigate.y > 10]
  })
  assert.deepEqual(visit, [1, true, true, 1, true, true])
  assert.deepEqual(errors, [])
  console.log('Pelican landed and flushed at the old pilings with a frigatebird offshore')
  await page.keyboard.press('v')
  await page.keyboard.down('w')
  const moved = await page.evaluate(() => {
    anua.frame(-0.45, 19.35, -0.027, -0.146, 5, 9.7)
    const z = anua.player.z
    anua.advance(0.12)
    return anua.player.third && anua.player.z < z
  })
  await page.keyboard.up('w')
  assert(moved)
  await capture('traveler')
  await page.keyboard.press('v')
  await page.keyboard.press('g')
  await page.waitForFunction(() => anua.view.indirect.mode === 'on')
  if (touch) {
    const option = await page.evaluate(() => {
      const selector = document.querySelector('#renderScale')
      selector.value = 'auto'
      selector.dispatchEvent(new Event('change'))
      return selector.selectedOptions[0].text
    })
    assert.equal(option, 'Auto · 100%')
  }
  await page.evaluate(() => {
    const selector = document.querySelector('#renderScale')
    selector.value = '67'
    selector.dispatchEvent(new Event('change'))
    anua.frame(0.38, 28.13, -1.97, -0.13, 6, 9.7)
  })
  await capture('forest')
  const forestCycle = await page.evaluate(async () => {
    const samples = []
    for (const hour of [6.4, 12, 17.8, 9.7]) {
      anua.frame(0.38, 28.13, -1.97, -0.13, 6, hour)
      await anua.renderer.settle()
      const state = anua.view.dew.points.material.uniforms.forestWeather.value
      samples.push([state.x, state.y])
    }
    return samples
  })
  const [dawn, noon, dusk] = forestCycle
  for (const i of [0, 1]) assert(dawn[i] > dusk[i] && dusk[i] > noon[i] + .1)
  assert.deepEqual(errors, [])
  console.log('Forest leaf water and mist at dawn, noon and dusk', forestCycle.slice(0, 3))
  await page.waitForFunction(() => {
    const detail = anua.view.plantDetail
    return detail.loaded.length > 0 || detail.failures > 0
  })
  const detail = await page.evaluate(() => anua.view.plantDetail)
  assert.equal(detail.failures, 0, JSON.stringify(detail))
  assert(detail.loaded.length && (!touch || detail.MiB <= 512))
  console.log('Close forest textures', detail.loaded, detail.MiB, 'MiB')
  assert.match(await page.locator('#internal').textContent(), touch ? /214 × 322/ : /322 × 193/)
  const timer = await page.evaluate(async (mobile) => {
    const { renderer, view, player, t, hour } = anua
    const gpu = renderer.timing()
    if (!gpu) return null
    const run = { gpu, elapsed: 1, tickStart: performance.now(), workload: [] }
    // Exercise the independent Auto timing path on touch, the walk on PC.
    const stamp = mobile ? gpu.sample(1) : null
    view.render(player, t + 0.05, hour, undefined, mobile ? null : run, null, stamp)
    await renderer.settle()
    await new Promise((r) => setTimeout(r, 50))
    gpu.dispose()
    return mobile ? { values: stamp.values, total: stamp.totalMs } : { values: run.workload[0].gpu }
  }, touch)
  if (timer) {
    for (const name of ['scenery', 'sea', 'exposure', 'compaction'])
      assert(Number.isFinite(timer.values[name]), name + ' timing')
    // These are aliases of timestamp pairs already included in their
    // owning passes. Still verify their bounds, but never add them twice.
    const { compaction, seaRaster, seaBreaker = 0, ...passes } = timer.values
    const sum = Object.values(passes).reduce((a, b) => a + b, 0)
    assert(compaction >= 0 && compaction <= sum)
    assert(Number.isFinite(seaRaster) && seaRaster >= 0 && seaBreaker >= 0)
    assert(seaRaster + seaBreaker <= passes.sea + 1e-6)
    if (touch) assert(Math.abs(sum - timer.total) < 1e-6)
    console.log('Timestamp samples', Object.keys(timer.values))
  }
  await page.keyboard.press('g')
  await page.evaluate(() => {
    anua.study.active = false
    anua.frame(-1.1, 1.2, 0.25, -0.21, 8, 21)
  })
  await capture('night')
  await page.evaluate(() => {
    anua.study.active = true
    Object.assign(anua.player, { x: -2.27, z: -15.65, y: -0.86, yaw: 2.83, pitch: 0.08, diving: true })
    anua.view.render(anua.player, 9.6, 9.7)
  })
  await capture('dive')
  if (previews) assert.equal(frames.size, 7)
  if (touch) {
    await hideHud.evaluate((style) => style.remove())
    const session = await page.context().newCDPSession(page)
    const send = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints })
    await page.keyboard.press('r')
    const slots = await Promise.all(['drop', 'jump', 'run'].map(
      id => page.locator('#' + id).boundingBox(),
    ))
    for (let i = 1; i < slots.length; i++) {
      assert(slots[i - 1].x + slots[i - 1].width <= slots[i].x)
      assert(slots[i].y === slots[0].y)
    }
    const gearBounds = await page.locator('#gear').boundingBox()
    const viewBounds = await page.locator('#quickView').boundingBox()
    const upscaleBounds = await page.locator('#quickResolution').boundingBox()
    assert(gearBounds.y + gearBounds.height < viewBounds.y)
    assert(viewBounds.y + viewBounds.height < upscaleBounds.y)
    assert(upscaleBounds.y + upscaleBounds.height < slots[0].y)
    const run = slots[2]
    assert(run.width >= 44 && run.height >= 44)
    const thumb = { x: run.x + run.width / 2, y: run.y + run.height / 2, id: 11 }
    const running = page.locator('#run')
    const neutral = { side: 0, forward: 0, fast: false }
    const stick = await page.locator('#joystick').boundingBox()
    const pad = { x: stick.x + stick.width / 2, y: stick.y + stick.height / 2, id: 13 }
    await send('touchStart', [thumb])
    await send('touchEnd', [])
    assert.equal(await running.getAttribute('aria-pressed'), 'true')
    assert.deepEqual(await page.evaluate(() => anua.read()), neutral)
    const yaw = await page.evaluate(() => anua.player.yaw)
    await send('touchStart', [{ x: 190, y: 200, id: 12 }])
    await send('touchMove', [{ x: 115, y: 200, id: 12 }])
    await page.waitForFunction(yaw => anua.player.yaw > yaw + 0.2, yaw)
    await send('touchEnd', [])
    assert.deepEqual(await page.evaluate(() => anua.read()), neutral)
    // Sprint sideways, then backwards. The quick toggle changes speed,
    // never the intended direction. Centering and releasing stop movement.
    await send('touchStart', [pad])
    await send('touchMove', [{ ...pad, x: pad.x + 52 }])
    await page.waitForFunction(() => anua.read().side > 0.95)
    assert.deepEqual(await page.evaluate(() => anua.read()), { side: 1, forward: 0, fast: true })
    await send('touchMove', [{ ...pad, y: pad.y + 52 }])
    await page.waitForFunction(() => anua.read().forward < -0.95)
    assert.deepEqual(await page.evaluate(() => anua.read()), { side: 0, forward: -1, fast: true })
    await send('touchMove', [pad])
    await page.waitForFunction(() => !anua.read().fast)
    assert.deepEqual(await page.evaluate(() => anua.read()), neutral)
    await send('touchEnd', [])
    assert.equal(await running.getAttribute('aria-pressed'), 'true')
    assert.deepEqual(await page.evaluate(() => anua.read()), neutral)
    await send('touchStart', [thumb])
    await send('touchEnd', [])
    assert.equal(await running.getAttribute('aria-pressed'), 'false')
    assert.deepEqual(await page.evaluate(() => anua.read()), neutral)
    await send('touchStart', [thumb])
    await send('touchCancel', [])
    await page.locator('#run[aria-pressed="false"]').waitFor({ state: 'attached', timeout: 15000 })
    assert.deepEqual(await page.evaluate(() => anua.read()), neutral)
    await send('touchStart', [thumb])
    await send('touchEnd', [])
    await page.keyboard.press('p')
    assert(await page.locator('#run').isHidden())
    await page.tap('#resume')
    assert.equal(await page.evaluate(() => anua.read().fast), false)
    const third = await page.evaluate(() => anua.player.third)
    await page.tap('#quickView')
    assert.equal(await page.evaluate(() => anua.player.third), !third)
    await page.tap('#quickView')
    assert.equal(await page.evaluate(() => anua.player.third), third)
    const srSettings = () => page.evaluate(() =>
      ['effectScale', 'reflections', 'reconstructionProfile'].map(
        id => document.getElementById(id).value,
      ))
    const before = await srSettings()
    await page.tap('#quickResolution')
    assert.equal(await page.locator('#quickResolution').getAttribute('aria-pressed'), 'true')
    assert.equal(await page.locator('#superResolution').inputValue(), 'automatic')
    await page.evaluate(() => {
      const menu = document.getElementById('superResolution')
      menu.value = 'quality'
      menu.dispatchEvent(new Event('change'))
    })
    await page.tap('#quickResolution')
    assert.equal(await page.locator('#quickResolution').getAttribute('aria-pressed'), 'false')
    assert.equal(await page.locator('#superResolution').inputValue(), 'native')
    await page.tap('#quickResolution')
    assert.equal(await page.locator('#superResolution').inputValue(), 'quality')
    assert.deepEqual(await srSettings(), before)
    await page.tap('#quickResolution')
    assert.equal(await page.locator('#superResolution').inputValue(), 'native')
    await checkWaveInput(page, true)
  }
  // These checks change the player, splash history and clock. Keep the
  // opening cove and optical checks above on their original timeline.
  if (!touch) await hideHud.evaluate((style) => style.remove())
  await page.keyboard.press('r')
  await page.locator('#gear').click()
  await page.locator('#settings').click()
  const master = page.locator('#waterParticleEffects')
  await master.uncheck()
  assert(await page.locator('#waterParticles').isDisabled())
  await page.locator('#dismiss').click()
  const disabled = await page.evaluate(async () => {
    const { view, player, t, hour, renderer } = anua
    const { water, swash, dew } = view
    water.impact(-4.12, -1.22, t, 1, { kind: 'stone', vx: 1, vy: -6, vz: -1, depth: .18 })
    view.render(player, t + .05, hour, null)
    await renderer.settle()
    return [swash.sand.trails.enabled, !!swash.sand.roller.front, !!swash.pool.churn,
      !!swash.spring.churn, water.air.particles.material.visible, water.films.material.visible,
      water.sprayCount, water.air.impacts, water.breakers.count, water.haze.count,
      water.drifting.points.geometry.drawRange.count, dew.points.geometry.drawRange.count,
      water.entry.mesh.visible, water.entry.mesh.material.visible]
  })
  assert.deepEqual(disabled, [false, false, false, false, false, false, 0, 0, 0, 0, 0, 0, true, true])
  const jobs = await page.evaluate(async () => {
    const { view } = anua, s = view.swash
    if (!s.parallel?.pipeline) return null
    if (!s.basins) throw Error('Pool worker was not installed on particle shutdown')
    const player = { x: -5.83, z: 2.27 }
    let completed = 0
    const jobs = []
    async function replay(split) {
      view.reset()
      // Alternate short pairs, a normal frame and a ten-step catch-up.
      const ticks = [0, 2, 4, 12, 14, 16, 26, 30, 32, 34, 38, 40, 48]
      for (const [i, tick] of ticks.entries()) {
        const profile = {}
        // Real frames yield to the worker-ready and message events. Awaiting
        // a local update alone only yields to microtasks.
        if (split) await new Promise(resolve => setTimeout(resolve, 0))
        await s.update(1.3 + tick / 120, 12, player, split, profile)
        // Hold survey cadence fixed even when browser scheduling varies.
        s.flushSurvey()
        if (profile.poolWorker === 'completed') completed++
        if (split) jobs.push(profile.poolWorker || 'local')
        if (i === 3) view.water.impact(-8, -2, 1.4, 0.8)
      }
      return [s.pool.model.depth, s.pool.model.u, s.pool.model.c, s.pool.bytes,
        s.sand.model.depth, s.spring.model.depth, s.previousHeight, s.foam, s.contact.bytes]
        .map(a => new Uint8Array(a.buffer, a.byteOffset, a.byteLength).slice())
    }
    const local = await replay(false), parallel = await replay(true)
    if (!local.every((field, i) => field.every((byte, j) => parallel[i][j] === byte)))
      throw Error('Basin state changed under parallel stepping')
    if (!completed) throw Error('Pool did not complete any jobs. Schedule ' + jobs.join(', '))
    return completed
  })
  if (jobs !== null) {
    console.log('Matched serial water, contacts and foam with', jobs, 'parallel pool jobs')
  }
  if (touch) {
    const updates = await page.evaluate(async () => {
      const { view, player, renderer } = anua
      for (const [id, choice] of [['effectScale', 'balanced'], ['reflections', 'adaptive']]) {
        const el = document.getElementById(id)
        el.value = choice
        el.dispatchEvent(new Event('change'))
      }
      view.reset()
      player.reset()
      player.third = false
      const frames = []
      // The late frame needs new light. The next mirror can share that
      // projection for 32 ms. A turn immediately requires new coverage.
      for (const t of [3, 3.044, 3.079, 3.111, 3.125]) {
        const before = view.caustics.passes
        anua.frame(-2.68, 0.85, t === 3.125 ? 0.5 : -0.53, -0.35, t, 12)
        await renderer.settle()
        frames.push(view.caustics.passes - before)
      }
      return frames
    })
    assert.deepEqual(updates, [1, 1, 1, 0, 1])
    console.log('Steady adaptive mirror shared projected light until the turn')
  }
  await page.keyboard.press('m')
  await master.check()
  await page.locator('#dismiss').click()
  assert(await master.isChecked())
  assert(await page.evaluate(() => !!anua.view.swash.sand.roller.front))
  console.log('Particle simulation shutdown and live restart passed')
  await page.keyboard.press('m')
  const modes = ['cove', 'motion', 'water-detail', 'water', 'walk', 'island', 'endurance']
  assert.deepEqual(await page.locator('#testMode option').evaluateAll((items) => items.map((o) => o.value)), modes)
  for (const mode of modes) {
    await page.selectOption('#testMode', mode)
    assert(await page.locator('#running').isHidden())
    await page.click('#benchmark')
    if (mode === 'water') {
      assert(await page.evaluate(() => anua.study.running))
      await page.click('#stopWater')
      assert(!(await page.evaluate(() => anua.study.running)))
      await page.keyboard.press('m')
      continue
    }
    assert(await page.locator('#running').isVisible())
    await page.click('#stopWalk')
    assert(await page.locator('#running').isHidden())
    assert.equal(await page.locator('#note').count(), 0)
    assert(await page.locator('#swapView').isEnabled())
    await page.keyboard.press('m')
  }
  if (process.env.WATER_DETAIL === '1') {
    await page.selectOption('#testMode', 'water-detail')
    await page.locator('#waterParticleEffects').uncheck()
    await page.click('#graphicsTab')
    await page.selectOption('#superResolution', 'custom')
    await page.selectOption('#renderScale', '67')
    await page.click('#toolsTab')
    await page.evaluate(() => anua.resume())
    await page.click('#benchmark')
    await page.waitForFunction(() => anua.result?.island?.mode === 'water-detail')
    assert.deepEqual(errors, [])
    await page.locator('#result').waitFor({ state: 'visible' })
    await page.evaluate(() => anua.stop())
    const result = await page.evaluate(() => {
      const r = anua.result
      return {
        names: Object.keys(r.sections), sections: r.island.segments.map(s =>
          [s.name, s.stats.frames, s.stats.sampledGpuMs?.samples, !!s.stats.shorePhases?.byBasin, s.diving]),
        path: r.renderPath, summary: r.island.summary,
        frames: r.frames, work: r.island.workload.length,
      }
    })
    assert.deepEqual(result.names, ['Cove first', 'Clear shallows', 'Foam lip', 'Rock runoff', 'East pools', 'Dive', 'Cove last'])
    assert.equal(result.frames, result.work)
    assert(result.sections.every(([, frames, , basins]) => frames > 0 && basins))
    assert(result.path.sea && Array.isArray(result.path.compressedMaps))
    assert(result.summary.some(s => s.startsWith('Same cove, start → end')))
    console.log('Complete water detail diagnostic', JSON.stringify(result))
    await page.click('#closeResult')
    await page.keyboard.press('m')
    await page.locator('#waterParticleEffects').check()
    await page.click('#graphicsTab')
    await page.selectOption('#renderScale', '100')
  }
  await page.keyboard.press('Escape')
  console.log('All seven auto tests started and stopped from Settings')
  // Replay the same two seconds of swash with different display cadences
  // and lighting budgets. Compare the physical state before rendering.
  const parity = await page.evaluate(async () => {
    const { view, player, renderer } = anua
    const { swash } = view
    anua.stop()
    async function replay(hz, effects, mirror) {
      for (const [id, value] of [['effectScale', effects], ['reflections', mirror]]) {
        const el = document.getElementById(id)
        el.value = value
        el.dispatchEvent(new Event('change'))
        if (el.value !== value) throw Error('Missing graphics setting ' + value)
      }
      view.reset()
      Object.assign(player, { x: -4.54, z: -0.575, y: 0.69, yaw: -0.65, pitch: -0.96, third: false })
      for (let j = 0; j <= 2 * hz; j++) swash.update(1.3 + j / hz, 12, player)
      const { bank, model, trails } = swash.sand
      const parcels = bank.live.map(p => [p.x, p.z, p.u, p.v, p.age, p.air, p.liquid, p.height, p.y, p.up])
      const strands = trails.live.filter(p => p.strand)
        .map(p => [p.x, p.z, p.grip, p.vx, p.vz, p.liquid, p.prev?.x, p.prev?.z])
      const state = JSON.stringify([parcels, strands, Array.from(model.depth), Array.from(model.c)])
      view.render(player, 3.3, 12, null)
      await renderer.settle()
      return { count: parcels.length, state, lighting: view.effects.lighting }
    }
    const low = await replay(30, 'balanced', 'adaptive')
    const high = await replay(60, 'full', 'standard')
    return { count: low.count, same: low.state === high.state, changed: low.lighting !== high.lighting }
  })
  assert(parity.count > 0 && parity.same && parity.changed, JSON.stringify(parity))
  console.log('Balanced and Full matched water, air and', parity.count, 'foam parcels')
  const ripple = await page.evaluate(async () => {
    const { view, study, renderer } = anua, field = view.water.wavelets
    study.active = true
    field.reset()
    const dry = { x: 0, z: 0, depth: 0, lift: 0 }
    field.advance(1, dry)
    const start = study.waves.dispatches, steps = field.stats.steps
    const submit = GPUQueue.prototype.submit
    let submissions = 0
    try {
      GPUQueue.prototype.submit = function (commands) {
        submissions++
        return submit.call(this, commands)
      }
      field.advance(1 + 1 / 30, dry)
    } finally {
      GPUQueue.prototype.submit = submit
    }
    await renderer.settle()
    return [study.waves.dispatches - start, field.stats.steps - steps, submissions]
  })
  assert.deepEqual(ripple, [1, 2, 1])
  console.log('One WebGPU submission for wind, two ripple steps and their gradient')
  // Look up the spring, then stand in the dense bed above it. Exercise
  // both shader paths on the same installed materials, including shadows.
  const walk = await page.evaluate(async () => {
    const { view, player, renderer } = anua
    const { brush } = view
    view.reset()
    player.reset()
    player.third = false
    let resting = false, bending = false
    for (const [x, z, yaw, time] of [
      [3.5, 7.5, -2.79, 10],
      [5.35, 8.2, Math.PI, 11],
      [-0.45, 20.25, 3.14, 12],
    ]) {
      player.heading = yaw
      anua.frame(x, z, yaw, -0.33, time, 8.5)
      await renderer.settle()
      const range = brush.activeHinges
      if (renderer.info.render.calls < 10) throw Error('Missing scenery on spring walk')
      if (range.x > range.y) resting = true
      for (const { id } of brush.active) {
        if (id < range.x || id > range.y) throw Error('Missing live hinge')
        bending = true
      }
    }
    return { resting, bending }
  })
  assert.deepEqual(walk, { resting: true, bending: true })
  console.log('Spring approach and live foliage contact passed')
  await checkSpringFluid(page)
  await page.evaluate(async () => {
    const { view, renderer, player } = anua
    view.reset()
    player.reset()
    const scene = view.water.waterScene
    const reach = scene.getObjectByName('Upper creek')
    if (!reach?.userData.flowSurface || !reach.material.visible || !reach.material.depthWrite)
      throw Error('Missing upper water or depth and motion classification')
    const spray = scene.getObjectByName('Water spray').geometry
    async function run(time) {
      anua.frame(165.486, 44.8, -1.14, -.44, time, 12)
      await renderer.settle()
      const wet = view.swash.level(165.486, 44.8, time)
      if (!(wet > player.y - 1.62 && wet < player.y)) throw Error('Player lost the upper bed')
      const points = []
      for (let i = 0; i < spray.drawRange.count; i++)
        if (spray.attributes.position.getX(i) > 150 && spray.attributes.flight.getW(i) <= -3)
          points.push(spray.attributes.position.getY(i))
      return points
    }
    // Follow the same lip through recession. The waterline in the
    // pool below the chutes falls, leaving the centre wet.
    const marks = []
    for (const time of [8.2, 200, 8.2]) {
      anua.frame(57.168, 38.012, -1.96, -.31, time, 12)
      await renderer.settle()
      const water = view.swash.level(57.168, 38.012, time)
      if (!(water > player.y - 1.62 && water < player.y)) throw Error('Dry pool below chutes')
      marks.push(water)
    }
    if (marks[0] !== marks[2] || marks[0] - marks[1] < .045)
      throw Error('Chute drawdown and recovery')
    anua.frame(92.064, 38.976, -1.23, -.49, 8.2, 12)
    await renderer.settle()
    const a = await run(8.2), b = await run(8.3), quiet = await run(200)
    const { solar, mirrorDetail, mirrorHeight } = reach.material.uniforms
    for (const [hour, yaw] of [[12, 2.29], [1, 1.72]]) {
      anua.frame(186.8, 44.68, yaw, -.78, 8.2, hour)
      await renderer.settle()
      if (hour === 12 ? !(solar.value.y > 0) : !(solar.value.y < 0))
        throw Error('Deadfall lost the day/night solar direction')
      const level = view.swash.level(186.8, 44.68, 8.2)
      if (mirrorDetail.value > 0 && !(Math.abs(mirrorHeight.value - level) < .52))
        throw Error('Mirror lost the reach beside the log')
    }
    anua.frame(242.3, 54.96, -1.35, -.25, 8.2, 12)
    await renderer.settle()
    anua.frame(240.19, 55.12, -1.35, -.34, 8.2, 12)
    await renderer.settle()
    const back = await run(8.2)
    if (!a.length || !b.length || a[0] === b[0] || quiet.length ||
        a.length !== back.length || a.some((y, i) => y !== back[i]))
      throw Error('Unstable rapid spray after recession or re-entry')
    view.reset()
    player.reset()
  })
  console.log('Glide, chute drawdown, upper rapids, recession, deadfall lighting, headwaters and return passed')
  const falls = await page.evaluate(async ({ pose, strike, centerZ }) => {
    const { view, renderer } = anua
    const { water, swash } = view
    await view.springClusters.ready
    const samples = [], positions = []
    const spray = water.waterScene.getObjectByName('Water spray')
    const lowland = view.canopyBirds.birds.slice(4)
    if (!lowland.some(b => b.species === 'tanager') || !lowland.some(b => b.species === 'trogon'))
      throw Error('Missing lowland forest pairs')
    let mist = false, lifted = 0, foam = 0, submerged = 0, attached = 0, knots = 0
    const sheet = water.waterScene.getObjectByName('Spring waterfall')
    const [x, z, yaw, pitch] = pose
    for (const offset of [0, .1, .2]) {
      const time = 13 + offset
      anua.frame(x + 2 * offset, z + offset, yaw + .8 * offset, pitch, time, 12)
      await renderer.settle()
      if (renderer.info.render.calls < 10) throw Error('Missing jungle scenery')
      if (swash.sectors.cove || !(swash.spring.time > time - .026))
        throw Error('Unexpected beach or sleeping stream at the falls')
      for (const group of [view.canopyBirds, view.grackle, view.sanderlings, view.riverBirds, view.seabirds])
        if (group.birds.some(b => !Number.isFinite(b.senses?.alarm + b.senses?.wind)))
          throw Error('Lost bird sensory bindings after seek')
      samples.push(swash.level(strike, centerZ, time))
      if (!sheet?.material.visible || !sheet.geometry.drawRange.count)
        throw Error('Missing spring waterfall')
      const sources = sheet.material.uniforms.fallSpray.value
      if (sources !== swash.creek.cascade.drips.sources ||
          !sources.every(p => p.w > 0 && p.w <= 1 && Math.abs(p.z - centerZ) < 1))
        throw Error('Missing live spray on the waterfall rocks')
      // Free drops can precede the packed curtain. Only sample drawn
      // curtain vertices, never padding or a disconnected splash.
      const { index, drawRange, attributes: { position, path } } = sheet.geometry
      let mid
      for (let j = 0; j < drawRange.count; j += 3) {
        const vertex = index.getX(j), progress = path.getY(vertex)
        if (progress >= 4) knots++
        if (mid === undefined && progress >= .5 && progress <= 1) mid = vertex
      }
      if (mid === undefined) throw Error('Missing airborne parcels')
      positions.push(position.getX(mid))
      const { jetFoam } = water
      if (jetFoam.surface.visible && jetFoam.surface.material.visible) {
        foam += jetFoam.stats.surface
        attached += jetFoam.stats.attached
      }
      if (jetFoam.bubbles.visible && jetFoam.bubbles.material.visible)
        submerged += jetFoam.stats.submerged
      const { mesh } = water.haze
      if (mesh.visible && mesh.material.visible) {
        const { center, state } = mesh.geometry.attributes
        for (let j = 0; j < mesh.geometry.instanceCount; j++)
          if (Math.abs(center.getX(j) - strike) < 1.8 && state.getX(j) > .02) mist = true
      }
      // Other splash sources share the draw buffer. Only count
      // airborne freshwater beads that have risen clear of the pool.
      if (spray.visible && spray.material.visible) {
        const drops = spray.geometry.attributes
        for (let j = 0; j < water.sprayCount; j++)
          if (drops.flight.getW(j) < 0 && drops.position.getY(j) > samples.at(-1) + .12) lifted++
      }
    }
    return { mist, lifted, samples, positions, attached, foam, submerged, knots }
  }, { pose: fallsView, strike: landing, centerZ: brink.z })
  assert(falls.mist && falls.lifted > 8 && falls.samples.every(y => Math.abs(y - brink.y) < .15), JSON.stringify(falls))
  assert(falls.foam > 0 && falls.attached > 0 && falls.submerged > 0 && falls.knots > 0, JSON.stringify(falls))
  assert.equal(new Set(falls.samples).size, 3)
  assert.equal(new Set(falls.positions).size, 3)
  console.log('Moving pool, cascade foam, spray and mist passed', falls.lifted, 'airborne samples',
    falls.attached, 'attached and', falls.submerged, 'submerged foam samples')
  assert.deepEqual(await page.evaluate(() => window.graphics), ['webgpu'])
  assert.deepEqual(errors, [])
  // Freeze the creek and move just in front of the upper left moss lip.
  const shoots = await page.evaluate(async () => {
    const { player, view, renderer } = anua
    await view.moss.ready
    await view.springClusters.pending
    const lens = { x: 14.37, y: 1.87, z: 21.31, yaw: -Math.PI / 2, pitch: 0 }
    view.render(player, 13.2, 12, null, null, lens)
    await renderer.settle()
    if (renderer.info.render.gpuRockDraws !== 1 || !(view.springClusters.stats?.triangles > 0))
      throw Error('Missing indirect main-view rock draw')
    return [view.moss.stems, view.moss.leaves].map(mesh => mesh.visible ? mesh.geometry.instanceCount : 0)
  })
  assert(shoots[0] >= shoots[1] && shoots[1] > 0, JSON.stringify(shoots))
  assert.deepEqual(errors, [])
  console.log('Spring moss stem and leaf batches passed', ...shoots)
  // Use the real throw and both live receivers. Advance the fixed creek
  // clock without forcing a full software draw on every physics tick.
  const diverted = await page.evaluate(async ([x, z, yaw, pitch]) => {
    const { player, view: { water, swash }, renderer } = anua
    const { creek } = swash
    anua.frame(x, z, yaw, pitch, 13.3, 12)
    // Finish the approach draw and its pressure prediction before the
    // synthetic loop. Otherwise a slow setup frame can occupy the only
    // readback slot for the entire throw on a software adapter.
    await renderer.settle()
    const { fluid } = creek.cascade
    await fluid.pending
    player.drop()
    const start = { ...fluid.stats }
    let contacts = 0, clinging = 0, left = 0, right = 0, bubbling = 0
    for (let i = 1; i <= 120; i++) {
      const t = 13.3 + i / 60
      player.move({ forward: 0, side: 0 }, 1 / 60, t)
      creek.advance(t, player)
      // Let the queued result reach the next tick in this synthetic loop.
      // Real frames already yield back to the browser between draws.
      await (fluid.pending ?? new Promise(resolve => setTimeout(resolve, 0)))
      water.jetFoam.step(t, player, true)
      clinging = Math.max(clinging, water.jetFoam.stats.clinging)
      if (i > 90 && player.lodgedStone) {
        const g = water.jetFoam.suds.geometry
        const { parcel, shape } = g.attributes
        for (let j = 0; j < g.instanceCount; j++) {
          const x = parcel.getX(j), z = parcel.getZ(j)
          if (creek.boil(x, z) > .1 && parcel.getW(j) * shape.getW(j) > .005) {
            if (Math.abs(parcel.getY(j) - creek.level(x, z, 0)) > .00001)
              throw Error('A bubble detached from the moving pool')
            bubbling++
            break
          }
        }
      }
      for (const e of creek.cascade.strikes) {
        if (e.i !== creek.cascade.tick) continue
        if (e.obstacle) contacts++
        else if (e.stage === 2 && i > 90 && player.lodgedStone) {
          if (e.z < player.lodgedStone.z - .15) left++
          if (e.z > player.lodgedStone.z + .15) right++
        }
      }
    }
    anua.frame(x, z, yaw, pitch, 15.3, 12)
    await renderer.settle()
    const stone = water.jetFoam.bubbles.parent.getObjectByName('Thrown stone')
    const drawn = !!(player.lodgedStone && stone?.visible && stone.material.visible)
    player.reset()
    const pressure = {}
    for (const key of ['submitted', 'applied', 'errors', 'cpu', 'late'])
      pressure[key] = fluid.stats[key] - start[key]
    return { drawn, contacts, clinging, left, right, bubbling, pressure }
  }, fallsView)
  assert(Object.values(diverted).every(Boolean), JSON.stringify(diverted))
  assert(diverted.bubbling > 20, JSON.stringify(diverted))
  const { submitted, applied, errors: failures } = diverted.pressure
  assert(submitted >= 100 && applied >= 100 && failures === 0, JSON.stringify(diverted.pressure))
  console.log('Rock diverted waterfall', JSON.stringify(diverted))
  assert.deepEqual(errors, [])
  // Throw twice from the same eye position, allowing the rock to tumble
  // on its way into the pool. Exclude airborne water over the cascade.
  const entries = await page.evaluate(async () => {
    const { player, view: { water, swash }, renderer } = anua
    const { mesh } = water.entry
    const spray = water.waterScene.getObjectByName('Water spray')
    const results = []
    for (const start of [16, 18]) {
      const frame = t => anua.frame(9.6, 22, -Math.PI / 2, -.55, t, 12)
      frame(start)
      player.drop()
      const first = player.splashes
      let time = start
      for (let i = 1; i <= 60 && player.pebble; i++) {
        time = start + i / 60
        player.move({ forward: 0, side: 0 }, 1 / 60, time)
      }
      const result = { contacts: player.splashes - first, samples: [] }
      let elapsed = 0
      for (const age of [.062, .147]) {
        while (elapsed < age) {
          const dt = Math.min(1 / 120, age - elapsed)
          elapsed += dt
          player.projectile(dt, time + elapsed)
        }
        frame(time + age)
        await renderer.settle()
        const g = mesh.geometry
        const pos = g.attributes.position
        let top = -1, beads = 0
        for (let i = 0; i < g.drawRange.count; i++) {
          const k = g.index.getX(i)
          top = Math.max(top, pos.getY(k) - swash.level(pos.getX(k), pos.getZ(k), time + age))
        }
        const drop = spray.geometry.attributes
        for (let i = 0; i < water.sprayCount; i++) {
          const x = drop.position.getX(i), z = drop.position.getZ(i)
          if (drop.flight.getW(i) < 0 && Math.hypot(x - 11.2, z - 22.25) < .9 &&
              drop.position.getY(i) > swash.level(x, z, time + age) + .02) beads++
        }
        const rock = water.jetFoam.bubbles.parent.getObjectByName('Thrown stone')
        const submerged = rock.visible && player.sunkStone?.y < swash.level(rock.position.x, rock.position.z, time + age)
        result.samples.push({ drawn: mesh.visible && mesh.material.visible && spray.visible, top, beads, submerged })
      }
      // Follow the same throw past its apex and through re-entry.
      // Keep the water clocks running between the two presentation poses.
      let returning = 0, caps = 0
      for (const age of [.405, .81]) {
        while (elapsed < age) {
          const dt = Math.min(1 / 60, age - elapsed)
          elapsed += dt
          player.projectile(dt, time + elapsed)
          swash.creek.advance(time + elapsed, player)
          water.jetFoam.step(time + elapsed, player, true)
        }
        frame(time + age)
        await renderer.settle()
        if (age === .405) {
          const { position, flight } = spray.geometry.attributes
          for (let j = 0; j < water.sprayCount; j++)
            if (flight.getW(j) < 0 && flight.getY(j) < 0 &&
              Math.hypot(position.getX(j) - 11.2, position.getZ(j) - 22.25) < .9) returning++
          const { instanceCount, attributes: { parcel } } = water.jetFoam.suds.geometry
          for (let j = 0; j < instanceCount; j++)
            if (Math.hypot(parcel.getX(j) - 11.2, parcel.getZ(j) - 22.25) < .9) caps++
        }
      }
      result.returning = returning
      result.caps = caps
      result.settled = !mesh.visible && !mesh.geometry.drawRange.count
      results.push(result)
    }
    return results
  })
  for (const { contacts, samples, returning, caps, settled } of entries) {
    assert.equal(contacts, 1)
    assert(returning > 0 && settled, JSON.stringify(entries))
    assert(samples.every(s => s.drawn && s.submerged && s.top > .015 && s.top < .6 && s.beads > 0), JSON.stringify(entries))
    assert.notEqual(samples[0].top, samples[1].top)
  }
  assert(entries.some(e => e.caps > 0), JSON.stringify(entries))
  assert.notEqual(entries[0].samples[0].top, entries[1].samples[0].top)
  console.log('Moving stone splashes', JSON.stringify(entries))
  assert.deepEqual(errors, [])
  if (process.env.WATER_HISTORY_DATA) {
    const { collectHistory } = await import('./collect-history.mjs')
    await collectHistory(page, process.env.WATER_HISTORY_DATA, true)
    assert.deepEqual(errors, [])
  }
  // Drive the real player, contact rig and creek together. Between WebGPU
  // samples advance the same pose and fixed water ticks as a live walk.
  const ascent = await page.evaluate(async ({ x, z }) => {
    const { player, view, renderer } = anua
    const { creek } = view.swash
    const mode = document.querySelector('#superResolution')
    mode.value = 'balanced'
    mode.dispatchEvent(new Event('change'))
    const profile = document.querySelector('#reconstructionProfile')
    if (!view.reconstruction?.active || profile.disabled || !document.querySelector('#surfaceTracking').checked)
      throw Error('Missing temporal controls')
    if (view.reconstruction.tiled !== (new URLSearchParams(location.search).get('resolveTiles') === '1'))
      throw Error('Unexpected reconstruction shader')
    if (!view.dew.points.material.transparent || !view.water.jetFoam.bubbles.material.transparent ||
      !view.water.drifting.points.material.transparent || !view.water.drifting.leaves.userData.moving)
      throw Error('Missing reactive scene-overlay inputs for the waterfall reconstruction')
    profile.value = 'advanced'
    profile.dispatchEvent(new Event('change'))
    view.reset()
    player.reset()
    player.third = true
    player.heading = -Math.PI / 2
    anua.frame(x, z, player.heading, -.18, 32, 12)
    await renderer.settle()
    const hits = new Set()
    let crest = false, mantle = false, step = false
    for (let i = 1; i <= 330; i++) {
      const t = 32 + i / 30
      player.move({ forward: crest ? -1 : 1, side: 0 }, 1 / 30, t)
      creek.advance(t, player)
      if (player.climb?.kind === 'mantle') mantle = true
      if (player.climb?.kind === 'step') step = true
      for (const e of creek.cascade.strikes) {
        if (e.obstacle?.limb) hits.add(e.obstacle.limb)
      }
      if (i === 60 || i === 61 || i === 105) {
        player.third = i !== 105
        view.render(player, t, 12)
        await renderer.settle()
        if (view.avatar.actor.visible !== player.third || !view.reconstruction.active)
          throw Error('Missing waterfall camera or temporal reconstruction')
      } else view.avatar.update(player, t, player.third)
      if (player.x > 15.66 && !player.climb) crest = true
      if (crest && player.x < x + .4 && !player.support && !player.airborne) break
    }
    return { crest, mantle, step, returned: crest && player.x < x + .4, hits: [...hits] }
  }, pool)
  assert(ascent.crest && ascent.mantle && ascent.step && ascent.returned, JSON.stringify(ascent))
  for (const group of [/^Hand/, /^Foot/, /^(Chest|Hips)/]) assert(ascent.hits.some(h => group.test(h)), JSON.stringify(ascent))
  assert.match(await page.locator('#internal').textContent(), /67%.*Temporal reconstruction/)
  assert.deepEqual(errors, [])
  console.log('Waterfall climb, return and temporal reconstruction passed', ascent.hits.join(' '))
  await checkTerrainShadows(page)
  const headland = await page.evaluate(async ([top, coast, beach]) => {
    const { player, renderer, view } = anua
    view.reset()
    player.reset()
    player.third = false
    anua.frame(...top.slice(0, 4), 2, 12)
    await renderer.settle()
    const summitEye = player.y
    const [x, z, yaw, pitch, time] = coast
    Object.assign(player, { x, z, yaw, heading: yaw, pitch, y: player.surface(x, z, time) + .22 })
    player.move({ forward: 0, side: 0 }, .8, time)
    for (const turn of [0, .54]) {
      player.yaw = yaw + turn
      view.render(player, time + turn, 12)
      await renderer.settle()
      if (renderer.info.render.triangles < 10000) throw Error('Missing cliff scenery')
    }
    const swimming = player.swimming
    const rocks = view.colliders.filter(o => o.shape && o.kind === 'rock' && o.x > 480)
    const topRock = Math.max(...rocks.map(o => o.top))
    const wet = rocks.find(o => o.bottom < 0 && o.top > .05 && view.swash.rocks.at(o.x, o.z))
    if (!wet) throw Error('Missing coastal rock survey')
    player.reset()
    anua.frame(wet.x, wet.z, yaw, -.42, 3, 12)
    await renderer.settle()
    const solid = view.swash.windowActive && view.swash.roaming.rock.length
    anua.frame(...beach.slice(0, 4), 3.15, 12)
    await renderer.settle()
    const sand = view.swash.windowActive && !view.swash.roaming.rock.length && player.y > 1.62
    return { summitEye, swimming, outcrops: rocks.length, topRock, solid, sand }
  }, [trailStart(-1), cliffStart, pocketStart])
  assert(Math.abs(headland.summitEye - summit.y - 1.62) < .001)
  assert(headland.swimming && headland.outcrops > 100 && headland.topRock <= 4.572, JSON.stringify(headland))
  assert(headland.solid > 0 && headland.sand, JSON.stringify(headland))
  assert.deepEqual(errors, [])
  console.log('Summit, low bluffs and pocket beach passed', headland)
  const next = page.locator('#nextView')
  const location = () => page.evaluate(() => {
    const { x, z, yaw, pitch, heading, third } = anua.player
    return [x, z, yaw, pitch, heading, third, anua.t, anua.hour]
  })
  await page.keyboard.press('r')
  await page.keyboard.press('n')
  await page.keyboard.press('v')
  const beforePause = await location()
  assert.deepEqual(beforePause.slice(0, 4), covePose)
  await page.keyboard.press('p')
  assert(await next.isHidden())
  await page.keyboard.press('n')
  await page.waitForFunction(() => anua.audio.context !== 'running')
  await page.keyboard.press('p')
  assert.deepEqual(await location(), beforePause)
  for (const [name, pose] of [
    ['Falls', fallsView], ['Mid-trail', trailStart(437)], ['Summit', trailStart(-1)], ['Cove', covePose],
  ]) {
    assert.equal(await next.getAttribute('aria-label'), 'Next view, ' + name)
    const before = await location()
    if (touch) await next.tap()
    else await next.click()
    assert.deepEqual(await location(), [...pose.slice(0, 4), pose[2], true, ...before.slice(6)])
    assert.equal(await page.locator('#note, #hud button[title]').count(), 0)
    const gap = await page.evaluate(async () => {
      anua.advance(1 / 60)
      await anua.renderer.settle()
      return Math.abs(anua.view.camera.position.y - anua.player.y)
    })
    assert(gap < 2, `Camera lagged at ${name} by ${gap} m`)
  }
  await page.keyboard.press('v')
  await page.keyboard.press('n')
  assert.deepEqual((await location()).slice(0, 6), [...fallsView, fallsView[2], false])
  assert.deepEqual(errors, [])
  console.log('Quick views, pause, perspective and return to the falls passed')
  // Exercise the real Jump control at a reachable palm. Hanging still
  // changes its icon and accessible name, without a banner over the view.
  const treeActions = await page.evaluate(() => {
    const { player, t } = anua
    const jump = document.getElementById('jump')
    const labels = []
    const press = () => {
      jump.click()
      if (document.querySelector('#note, #hint, #hud button[title]')) throw Error('Unexpected helper text')
      labels.push(jump.getAttribute('aria-label'))
    }
    for (const trunk of player.colliders) {
      if (!trunk.stem || trunk.bottom !== undefined) continue
      for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        player.relocate([trunk.x + .5 * Math.sin(yaw), trunk.z + .5 * Math.cos(yaw), yaw, 0])
        if (!player.jump(t) || !player.climb?.stem) continue
        // Reset to the same approach, then use only the live button.
        player.relocate([trunk.x + .5 * Math.sin(yaw), trunk.z + .5 * Math.cos(yaw), yaw, 0])
        press()
        player.move({ forward: 1, side: 0 }, 1.25, t + 1.25)
        press()
        if (!player.climb?.hang) throw Error('Missing hanging grip')
        press()
        return { labels, falling: player.airborne && !player.climb }
      }
    }
    throw Error('No reachable palm found')
  })
  assert.deepEqual(treeActions, { labels: ['Hang', 'Let go', 'Jump'], falling: true })
  assert.deepEqual(errors, [])
  console.log('Palm grab, hang and drop passed without helper banners')
  await checkClouds(page)
  await checkShafts(page)
  await checkFallsMirror(page)
  await checkRain(page)
  assert.deepEqual(errors, [])
  console.log('WebGPU island passed on', await page.evaluate(() => anua.driver))
}
try {
  await verifyIsland()
} finally {
  await browser.close()
}
