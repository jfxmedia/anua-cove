import { launch } from './browser.mjs'
import { writeFile, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
const browser = await launch()
const errors = [],
  observations = { chromium: browser.version() }
const shots = process.env.SCREENSHOTS || 'docs'
await mkdir(shots, { recursive: true })
const mode = process.argv[2] || 'all'
async function open(width, height, touch = false) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch, isMobile: touch })
  page.setDefaultTimeout(210000)
  page.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push(m.text())
      console.error(m.text())
    }
  })
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.stack)
  })
  page.on('response', (r) => {
    if (!r.ok()) errors.push(r.status() + ' ' + r.url())
  })
  await page.goto('http://127.0.0.1:3000/?verify')
  await page.waitForFunction(
    () => {
      window.anua?.stop()
      return document.body.dataset.ready
    },
    null,
    { timeout: 210000 },
  )
  await page.evaluate(() => window.anua.stop())
  await page.waitForTimeout(240)
  return page
}
async function state(page) {
  return page.evaluate(() => {
    const { player: p, view, read, renderer } = window.anua
    const { x, y, z, yaw, pitch, distance, wetSteps, splashes, depth } = p
    return {
      x,
      y,
      z,
      yaw,
      pitch,
      distance,
      wetSteps,
      splashes,
      depth,
      input: read(),
      third: p.third,
      lift: p.lift,
      airborne: p.airborne,
      jumps: p.jumps,
      waterLandings: p.waterLandings,
      dew: { ...view.dew.stats },
      sedges: view.garden.tufts,
      heading: p.heading,
      visible: view.avatar.actor.visible,
      camera: view.camera.position.toArray(),
      distanceToCamera: Math.hypot(
        view.camera.position.x - x,
        view.camera.position.y - y,
        view.camera.position.z - z,
      ),
      movingShadows: view.shadows.passes.moving,
      water: view.water.total,
      draws: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
    }
  })
}
async function desktop() {
  const page = await open(1280, 720)
  const shot = (name) => page.screenshot({ path: shots + '/' + name + '.png', timeout: 210000 })
  const pose = async (...args) => page.evaluate((a) => window.anua.frame(...a), args)
  await page.addStyleTag({ content: '#hud{transition:none}' })
  await shot('trail')
  const before = await state(page)
  console.log('start', before)
  assert(before.third && before.visible && before.distanceToCamera > 2.9)
  await page.keyboard.press('v')
  await page.evaluate(() => anua.advance(1 / 60))
  const first = await state(page)
  assert(!first.visible && !first.third && first.distanceToCamera < 0.001)
  await page.keyboard.press('v')
  await page.evaluate(() => anua.advance(1 / 60))
  const third = await state(page)
  assert(third.visible && third.third && third.distanceToCamera > 2.9)
  observations.switchCamera = { first, third }
  await page.keyboard.down('w')
  await page.evaluate(() => anua.advance(0.55))
  await page.keyboard.up('w')
  await page.mouse.move(450, 450)
  await page.mouse.down()
  await page.mouse.move(535, 480, { steps: 4 })
  await page.mouse.up()
  const moved = await state(page)
  assert(moved.z < before.z - 0.6 && moved.yaw < before.yaw - 0.1 && moved.pitch < before.pitch)
  assert(moved.visible && moved.distanceToCamera > 2.9)
  observations.desktop = { before, moved }
  await page.keyboard.press('f')
  assert(await page.evaluate(() => !!anua.player.pebble))
  await page.keyboard.press('r')
  await page.keyboard.press('h')
  await page.keyboard.down('w')
  await page.evaluate(() => anua.advance(0.45))
  await page.keyboard.press('Space')
  await page.evaluate(() => anua.advance(0.31))
  await page.keyboard.press('Space')
  const above = await state(page)
  assert(above.visible && above.airborne && above.lift > 0.39 && above.jumps === 1)
  await shot('jump')
  await page.keyboard.up('w')
  await page.evaluate(() => anua.advance(0.62))
  const down = await state(page)
  assert(!down.airborne && down.lift === 0)
  observations.desktopJump = { above, down }
  await page.keyboard.press('r')
  observations.route = []
  let last = 0
  for (const [t, name] of [
    [5.75, 'beach'],
    [11.35, 'rock'],
    [15.15, 'reverse'],
    [21.2, null],
    [27.7, null],
    [31.82, 'splash'],
    [37, 'coast'],
  ]) {
    await page.evaluate(([a, b]) => window.anua.route(a, b), [last, t])
    last = t
    const s = await state(page)
    observations.route.push({ second: t, ...s })
    console.log(t, s.x, s.z, s.splashes)
    if (name) await shot(name)
  }
  const end = await state(page)
  assert(end.depth > 0.12 && end.wetSteps > 0 && end.splashes === 1 && end.z < -5.5 && end.yaw > 3)
  await pose(-0.86, 2.6, -0.34, -0.19, 8.4, 10.2)
  await shot('lagoon')
  await pose(-0.5, -4.45, 2.99, 0.009, 10.6, 16.48)
  await shot('afternoon')
  await page.keyboard.press('r')
  await pose(-0.45, 14.1, -0.027, -0.146, 1.3, 7.35)
  await shot('morning')
  await page.keyboard.press('v')
  await pose(0, 12, -0.89, -0.76, 2, 9.7)
  await shot('dew')
  await pose(-0.4, 10, 0.68, -0.63, 4.7, 9.7)
  await shot('leaves')
  await page.keyboard.press('v')
  await pose(0, 4.5, 3.1, -0.07, 7.52, 8.02)
  await shot('forest')
  await page.keyboard.press('h')
  await page.locator('#settings').click()
  await page.locator('#hour').fill('16.5')
  await page.locator('#pin').check()
  assert.equal(await page.locator('#time').textContent(), '16:30')
  await page.evaluate(() => anua.advance(0.05))
  await shot('settings')
  await page.locator('#graphicsTab').click()
  await page.locator('#scale').fill('65')
  assert.equal(await page.locator('#internal').textContent(), 'WebGL 2  ·  832 × 468')
  await page.locator('#scale').fill('100')
  await page.locator('#dismiss').click()
  const overlay = await page.locator('#telemetry').boundingBox()
  assert(overlay && overlay.height < 70)
  observations.performanceOverlay = overlay
  await page.keyboard.press('r')
  await pose(2.15, 4.4, 0, -0.1)
  await page.keyboard.down('w')
  await page.evaluate(() => anua.advance(3))
  await page.keyboard.up('w')
  const collision = await state(page)
  assert(collision.z > 1.49 && collision.z < 2.4)
  observations.collision = collision
  await page.keyboard.press('r')
  await page.keyboard.down('w')
  await page.evaluate(() => anua.advance(9.35))
  await page.keyboard.up('w')
  const wade = await state(page)
  observations.straightWalk = wade
  console.log('W held for 9.35 simulation seconds', wade)
  assert(wade.z < -3 && wade.wetSteps > 1 && wade.depth > 0.12)
  await page.keyboard.press('f')
  await page.evaluate(() => anua.advance(0.85))
  assert.equal((await state(page)).splashes, 1)
  await page.keyboard.press('Space')
  await page.evaluate(() => anua.advance(0.2))
  const airborne = await state(page)
  await page.evaluate(() => anua.advance(0.42))
  const landed = await state(page)
  assert(
    airborne.airborne &&
      airborne.lift > 0.11 &&
      !landed.airborne &&
      landed.waterLandings === 1 &&
      landed.water >= wade.water + 3,
  )
  observations.waterJump = { airborne, landed }
  await page.close()
}
async function mobile() {
  const page = await open(844, 390, true)
  const session = await page.context().newCDPSession(page)
  const touch = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints })
  const a = { x: 76, y: 311, id: 17 },
    b = { x: 620, y: 218, id: 24 }
  const before = await state(page)
  await page.screenshot({ path: shots + '/touch.png' })
  await touch('touchStart', [a])
  await touch('touchStart', [a, b])
  const toward = { ...a, y: 261 },
    pan = { ...b, x: 715, y: 246 }
  await touch('touchMove', [toward, pan])
  await page.evaluate(() => anua.advance(0.51))
  const during = await state(page)
  console.log({ before, during })
  assert(
    during.input.forward > 0.93 &&
      during.yaw < before.yaw - 0.28 &&
      during.pitch < before.pitch &&
      during.z < before.z - 0.44,
  )
  await touch('touchEnd', [pan])
  const held = await state(page)
  assert(held.input.forward > 0.93)
  await touch('touchEnd', [])
  const after = await state(page)
  assert.equal(after.input.forward, 0)
  observations.multiTouch = { before, during, held, after }
  const jumpBox = await page.locator('#jump').boundingBox()
  const hop = { x: jumpBox.x + jumpBox.width / 2, y: jumpBox.y + jumpBox.height / 2, id: 41 }
  await touch('touchStart', [a])
  await touch('touchMove', [toward])
  await touch('touchStart', [toward, b])
  await touch('touchStart', [toward, b, hop])
  await touch('touchMove', [toward, pan, hop])
  await page.evaluate(() => anua.advance(0.28))
  const airborne = await state(page)
  assert(
    airborne.input.forward > 0.93 &&
      airborne.yaw < after.yaw - 0.28 &&
      airborne.airborne &&
      airborne.jumps === 1 &&
      airborne.lift > 0.28 &&
      airborne.z < after.z - 0.17,
  )
  await touch('touchEnd', [])
  await page.evaluate(() => anua.advance(0.64))
  const landed = await state(page)
  assert(landed.lift === 0 && !landed.airborne)
  observations.threeFingerJump = { jumpBox, airborne, landed }
  // Use the actual stick all the way from the trail to the sea. Move back
  // through the settings rather than setting the test camera in the water.
  await page.locator('#clock').tap()
  assert(before.third && before.visible && during.visible)
  await page.locator('#firstPerson').tap()
  assert.equal(await page.locator('#firstPerson').getAttribute('aria-pressed'), 'true')
  await page.evaluate(() => anua.advance(1 / 60))
  const first = await state(page)
  assert(!first.third && !first.visible)
  await page.locator('#thirdPerson').tap()
  assert.equal(await page.locator('#thirdPerson').getAttribute('aria-pressed'), 'true')
  await page.locator('#reset').tap()
  await touch('touchStart', [a])
  await touch('touchMove', [toward])
  await page.evaluate(() => anua.advance(9.35))
  await touch('touchEnd', [])
  const wade = await state(page)
  assert(wade.z < -3 && wade.wetSteps > 1 && wade.depth > 0.12)
  assert(wade.visible && wade.third && wade.distanceToCamera > 2.9)
  observations.touchWalk = wade
  await touch('touchStart', [b])
  await touch('touchMove', [{ ...b, y: 294 }])
  await touch('touchEnd', [])
  await page.locator('#drop').tap()
  assert(await page.evaluate(() => !!anua.player.pebble))
  await page.evaluate(() => anua.advance(0.72))
  const stone = await state(page)
  console.log({ wade, stone })
  assert(stone.splashes === 1 && stone.water > wade.water)
  observations.touchStone = stone
  const button = await page.locator('#drop').boundingBox()
  const dropPoint = { x: button.x + button.width / 2, y: button.y + button.height / 2, id: 33 }
  await touch('touchStart', [a])
  await touch('touchMove', [toward])
  await touch('touchStart', [toward, dropPoint])
  assert(await page.evaluate(() => !!anua.player.pebble))
  await page.evaluate(() => anua.advance(0.72))
  const midStride = await state(page)
  assert(midStride.input.forward > 0.93 && midStride.z < stone.z - 0.4 && midStride.splashes === 2)
  observations.twoFingerStone = midStride
  await touch('touchEnd', [])
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(300)
  await page.evaluate(() => anua.advance(0.05))
  await page.screenshot({ path: shots + '/portrait.png' })
  await page.locator('#clock').tap()
  await page.locator('#graphicsTab').tap()
  await page.locator('#high').tap()
  assert.equal(await page.locator('#high').getAttribute('aria-pressed'), 'true')
  await page.evaluate(() => anua.advance(0.2))
  await page.screenshot({ path: shots + '/mobile-settings.png' })
  await page.close()
}
try {
  if (mode !== 'desktop') await mobile()
  if (mode !== 'mobile') await desktop()
  assert.deepEqual(errors, [])
  await writeFile(shots + '/checks.json', JSON.stringify(observations, null, 2))
  console.log('Checks passed')
} finally {
  await browser.close()
}
