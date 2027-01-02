// Exercise the real HUD, input and quick-resolution code in a mobile
// browser without allocating an island renderer or collecting screenshots.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { launch } from './browser.mjs'

const root = resolve('.')
const init = `
import { bindAction, controls } from './src/input.js'
import { gamePoint } from './src/display.js'
import { quickGI, quickResolution } from './src/mobile-quick.js'
const $ = id => document.getElementById(id)
const player = { yaw: 0, pitch: 0 }
const calls = { jump: 0, drop: 0, view: 0, next: 0 }
let active = true, flight = null
const display = {
  mobile: matchMedia('(pointer: coarse)').matches,
  get width() { return document.body.classList.contains('turned') ? innerHeight : innerWidth },
  get height() { return document.body.classList.contains('turned') ? innerWidth : innerHeight },
  point(x, y) { return gamePoint(x, y, document.body.classList.contains('turned'), innerWidth) },
}
const input = controls($('scene'), player, {
  active: () => active,
  flight: () => flight,
  magnification: () => 1,
  jump: () => calls.jump++,
  nextView: () => calls.next++,
  toggleGI: () => gi.toggle(),
  pause: () => { input.clear(); flight = {} },
  escape: () => {},
}, display)
for (const [id, name] of [['jump', 'jump'], ['drop', 'drop'], ['quickView', 'view'], ['nextView', 'next']])
  bindAction($(id), () => calls[name]++)
const light = {
  mode: 'off',
  async prepareBounce() { this.available = true },
  toggle() { this.mode = this.mode === 'on' ? 'off' : 'on' },
}
const bulbs = [$('gi'), $('quickGI')]
const gi = quickGI(bulbs, { indirect: light, resetHistory() {} }, () => !active)
for (const button of bulbs) bindAction(button, gi.toggle)
const menu = $('superResolution')
menu.value = 'native'
const quick = quickResolution($('quickResolution'), menu, localStorage,
  (_value, mode) => { menu.value = mode }, false)
bindAction($('quickResolution'), quick.toggle)
menu.onchange = quick.sync
$('loading').hidden = true
document.body.classList.toggle('touch', display.mobile)
window.check = { player, calls, input, display, setFlight(value) { input.clear(); flight = value },
  setActive(value) { active = value; input.clear() } }
`
const html = (await readFile('index.html', 'utf8')).replace(
  '<script type="module" src="./src/main.js"></script>',
  // Standalone input imports the terrain survey, which uses Three's trail spline.
  '<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js"}}</script>' +
    '<script type="module">' + init + '</script>',
)
const browser = await launch(['--disable-gpu'])
const errors = []
async function pageFor(touch) {
  const page = await browser.newPage({ viewport: { width: 320, height: 480 }, isMobile: touch, hasTouch: touch })
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/*', async route => {
    const { origin, pathname } = new URL(route.request().url())
    if (origin !== 'http://127.0.0.1:45901') return route.abort()
    if (pathname === '/') return route.fulfill({ body: html, contentType: 'text/html' })
    const path = resolve(root, '.' + pathname)
    if (path.startsWith(root + '/') && /\.(js|css)$/.test(pathname)) return route.fulfill({ path })
    return route.fulfill({ status: 204 })
  })
  await page.goto('http://127.0.0.1:45901/')
  await page.waitForFunction(() => !!window.check)
  return page
}

try {
  const page = await pageFor(true)
  const ids = ['drop', 'jump', 'run', 'quickView', 'quickResolution', 'nextView', 'quickGI', 'freeLook']
  const clamped = await page.evaluate(() => getComputedStyle(document.querySelector('#drop'), '::before').inset)
  assert.equal(clamped, '2.4px')
  for (const [width, height] of [[320, 480], [390, 844], [844, 390], [480, 320], [460, 250], [460, 200], [240, 400]]) {
    await page.setViewportSize({ width, height })
    const boxes = await Promise.all(ids.map(id => page.locator('#' + id).boundingBox()))
    const gear = await page.locator('#gear').boundingBox()
    const stick = await page.locator('#joystick').boundingBox()
    for (const box of boxes) {
      assert(box.width >= 44 && box.height >= 44, JSON.stringify(box))
      assert(box.x >= 0 && box.y >= 0 && box.x + box.width <= width + .01 && box.y + box.height <= height + .01)
      assert(box.y >= gear.y + gear.height, JSON.stringify({width, height, box, gear}))
      const overlaps = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x &&
        a.y < b.y + b.height && a.y + a.height > b.y
      assert(!overlaps(box, stick))
      assert(!boxes.some(other => box !== other && overlaps(box, other)))
    }
    const [drop, jump, run, view, upscale, next, gi, look] = boxes
    assert.equal(look.x, run.x)
    assert.equal(run.y - look.y - look.height, 8)
    assert(jump.x + jump.width <= run.x)
    assert.equal(jump.y, run.y)
    if (width > 265) {
      assert(drop.x + drop.width <= jump.x)
      assert.equal(drop.y, jump.y)
    } else assert(drop.y + drop.height <= jump.y)
    assert(view.y + view.height <= run.y)
    if (height > 310) {
      assert.equal(view.x, upscale.x)
      assert(view.y + view.height <= upscale.y)
      assert(upscale.y + upscale.height <= next.y)
      if (gi.x === next.x) assert(next.y + next.height <= gi.y)
      else assert(gi.x + gi.width <= next.x)
    } else {
      assert(view.x + view.width <= upscale.x)
      assert(upscale.x + upscale.width <= next.x)
      assert(next.x + next.width <= gi.x)
    }
    assert(gi.y + gi.height <= run.y)
    assert(next.y + next.height <= run.y)
    assert(upscale.y + upscale.height <= run.y)
  }
  // Simulate unusually generous display cutout insets using the exact
  // layout variables that the application derives from CSS safe areas.
  await page.setViewportSize({ width: 320, height: 480 })
  await page.evaluate(() => {
    for (const [name, value] of [['--x', '34px'], ['--y', '30px'], ['--b', '28px']])
      document.body.style.setProperty(name, value)
  })
  const safeDrop = await page.locator('#drop').boundingBox()
  const safeStick = await page.locator('#joystick').boundingBox()
  const safeGear = await page.locator('#gear').boundingBox()
  const safeView = await page.locator('#quickView').boundingBox()
  assert(safeDrop.x >= safeStick.x + safeStick.width)
  assert(safeView.y >= safeGear.y + safeGear.height)
  await page.setViewportSize({ width: 640, height: 320 })
  const safeGI = await page.locator('#quickGI').boundingBox()
  const safeRun = await page.locator('#run').boundingBox()
  assert(safeGI.y + safeGI.height <= safeRun.y)
  assert(safeGI.x + safeGI.width <= safeRun.x)
  const safeLook = await page.locator('#freeLook').boundingBox()
  assert.equal(safeLook.x, safeRun.x)
  assert(safeLook.y + safeLook.height < safeRun.y)
  await page.evaluate(() => {
    for (const name of ['--x', '--y', '--b']) document.body.style.removeProperty(name)
  })

  // The CSS-rotated fallback uses the same logical layout and touch mapping.
  await page.setViewportSize({ width: 320, height: 480 })
  await page.evaluate(() => document.body.classList.add('turned'))
  const rotated = await Promise.all(ids.map(id => page.locator('#' + id).boundingBox()))
  assert.equal(rotated[0].x, rotated[1].x)
  assert.equal(rotated[1].x, rotated[2].x)
  assert(rotated[0].y < rotated[1].y && rotated[1].y < rotated[2].y)
  assert(rotated[4].x < rotated[3].x)
  assert.equal(rotated[3].y, rotated[4].y)
  await page.evaluate(() => document.body.classList.remove('turned'))

  const session = await page.context().newCDPSession(page)
  const send = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints })
  async function point(id, touchId) {
    const b = await page.locator('#' + id).boundingBox()
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, id: touchId }
  }
  const read = () => page.evaluate(() => check.input.read(0.016))
  const neutral = { side: 0, forward: 0, fast: false }, fast = { side: 0, forward: 1, fast: true }
  const runner = await point('run', 1)
  const pad = await point('joystick', 2)
  const moved = { ...pad, x: pad.x + 26, y: pad.y - 26 }
  // A speed toggle by itself cannot issue movement, and looking alone
  // never turns that selection into an automatic forward command.
  await page.tap('#run')
  assert.equal(await page.getAttribute('#run', 'aria-pressed'), 'true')
  assert.deepEqual(await read(), neutral)
  await send('touchStart', [{ x: 180, y: 100, id: 5 }])
  await send('touchMove', [{ x: 115, y: 100, id: 5 }])
  await page.waitForFunction(() => check.player.yaw > 0.3)
  await send('touchEnd', [])
  assert.deepEqual(await read(), neutral)
  assert.equal(await page.getAttribute('#run', 'aria-pressed'), 'true')
  await page.tap('#run')
  assert.equal(await page.getAttribute('#run', 'aria-pressed'), 'false')
  await send('touchStart', [pad])
  await send('touchMove', [moved])
  assert((await read()).side > 0.5 && (await read()).forward > 0.5 && !(await read()).fast)
  // Toggle Run while the left movement thumb remains held.
  await send('touchStart', [moved, runner])
  assert((await read()).side > 0.5 && (await read()).fast)
  await send('touchEnd', [])
  assert.deepEqual(await read(), neutral)
  assert.equal(await page.getAttribute('#run', 'aria-pressed'), 'true')
  // Re-engage the stick in lateral and reverse directions, then center it
  // without lifting. The selected speed never rewrites a direction.
  await send('touchStart', [pad])
  await send('touchMove', [{ ...pad, x: pad.x + 52 }])
  await page.waitForFunction(() => check.input.read().side > 0.95)
  assert.deepEqual(await read(), { side: 1, forward: 0, fast: true })
  await send('touchMove', [{ ...pad, y: pad.y + 52 }])
  await page.waitForFunction(() => check.input.read().forward < -0.95)
  assert.deepEqual(await read(), { side: 0, forward: -1, fast: true })
  await send('touchMove', [pad])
  await page.waitForFunction(() => !check.input.read().fast)
  assert.deepEqual(await read(), neutral)
  assert.equal(await page.getAttribute('#run', 'aria-pressed'), 'true')
  await send('touchEnd', [])
  // Keep a real touch on the canvas while the running speed stays latched.
  await send('touchStart', [pad])
  await send('touchMove', [moved])
  const look = { x: 180, y: 100, id: 3 }
  const yaw = await page.evaluate(() => check.player.yaw)
  await send('touchStart', [moved, look])
  await send('touchMove', [moved, { ...look, x: 115 }])
  await page.waitForFunction(yaw => check.player.yaw > yaw + 0.3, yaw, { timeout: 2000 })
  assert((await read()).side > 0.5 && (await read()).fast)
  // Releasing both fingers stops translation but keeps the selection.
  await send('touchEnd', [])
  assert.deepEqual(await read(), neutral)
  assert.equal(await page.getAttribute('#run', 'aria-pressed'), 'true')
  await page.tap('#run')
  assert.deepEqual(await read(), neutral)
  await send('touchStart', [runner])
  await send('touchCancel', [])
  assert.deepEqual(await read(), neutral)
  for (const id of ['jump', 'drop', 'quickView', 'nextView']) await page.tap('#' + id)
  assert.deepEqual(await page.evaluate(() => check.calls), { jump: 1, drop: 1, view: 1, next: 1 })

  await page.tap('#run')
  await page.evaluate(() => { check.player.swimming = true; check.input.syncRunMode() })
  assert.deepEqual(await read(), neutral)
  assert.equal(await page.getAttribute('#run', 'aria-label'), 'Fast swim')
  await page.tap('#run')
  assert.equal(await page.getAttribute('#run', 'aria-pressed'), 'true')
  assert.deepEqual(await read(), neutral)
  await send('touchStart', [pad])
  await send('touchMove', [{ ...pad, y: pad.y - 52 }])
  await page.waitForFunction(() => check.input.read().forward > 0.95)
  assert.deepEqual(await read(), fast)
  await send('touchEnd', [])
  assert.deepEqual(await read(), neutral)
  await page.evaluate(() => { check.player.climb = {}; check.input.syncRunMode() })
  assert(await page.locator('#run').isDisabled())
  assert.deepEqual(await read(), neutral)
  await page.evaluate(() => { check.player.climb = null; check.player.swimming = false; check.input.syncRunMode() })
  await page.tap('#run')
  await page.evaluate(() => check.setFlight({}))
  assert.deepEqual(await read(), neutral)
  await page.evaluate(() => check.setFlight(null))
  await page.tap('#run')
  await page.evaluate(() => check.setActive(false))
  assert.deepEqual(await read(), neutral)
  await page.evaluate(() => check.setActive(true))
  await page.tap('#run')
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  assert.deepEqual(await read(), neutral)

  await page.tap('#quickResolution')
  assert.equal(await page.inputValue('#superResolution'), 'automatic')
  assert.equal(await page.getAttribute('#quickResolution', 'aria-pressed'), 'true')
  await page.evaluate(() => {
    const menu = document.getElementById('superResolution')
    menu.value = 'quality'
    menu.dispatchEvent(new Event('change'))
  })
  await page.tap('#quickResolution')
  assert.equal(await page.inputValue('#superResolution'), 'native')
  await page.reload()
  await page.waitForFunction(() => !!window.check)
  await page.tap('#quickResolution')
  assert.equal(await page.inputValue('#superResolution'), 'quality')
  assert.equal(await page.getAttribute('#quickResolution', 'aria-pressed'), 'true')
  await page.tap('#quickGI')
  for (const id of ['gi', 'quickGI']) assert.equal(await page.getAttribute('#' + id, 'aria-pressed'), 'true')
  await page.keyboard.press('g')
  for (const id of ['gi', 'quickGI']) assert.equal(await page.getAttribute('#' + id, 'aria-pressed'), 'false')
  await page.close()

  const desktop = await pageFor(false)
  assert(await desktop.locator('#quickActions').isHidden())
  assert(await desktop.locator('#quickView').isHidden())
  assert(await desktop.locator('#quickGI').isVisible())
  assert(await desktop.locator('#freeLook').isVisible())
  await desktop.click('#nextView')
  await desktop.keyboard.press('n')
  await desktop.keyboard.press('Control+n')
  assert.equal(await desktop.evaluate(() => check.calls.next), 2)
  await desktop.keyboard.down('w')
  await desktop.keyboard.down('Shift')
  assert.deepEqual(await desktop.evaluate(() => check.input.read()), fast)
  await desktop.keyboard.up('Shift')
  assert.deepEqual(await desktop.evaluate(() => check.input.read()), { ...fast, fast: false })
  await desktop.keyboard.up('w')
  assert.deepEqual(await desktop.evaluate(() => check.input.read()), neutral)
  await desktop.close()
  assert.deepEqual(errors, [])
  console.log('Mobile touch layout, run speed without auto-movement, two-thumb steering, context changes, resolution and desktop hold passed')
} finally {
  await browser.close()
}
