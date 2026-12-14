import { launch } from './browser.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const dir = process.env.SHOTS || 'docs/spring'
const base = process.env.COVE_URL || 'http://127.0.0.1:3000/'
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy
const browser = await launch(
  base.startsWith('https:') && proxy ? ['--proxy-server=' + new URL(proxy).origin] : [],
)
const errors = []
const views = {
  cenote: [5.08, 15.91, -0.54, -0.44, 11.9],
  creek: [7.77, 10.4, 0.39, -0.42, 12.1],
  outlet: [4.86, 1.82, -0.53, -0.46, 17.25],
  meet: [4.86, 1.82, -0.53, -0.46, 20.9],
  back: [4.86, 1.82, -0.53, -0.46, 22.2],
  bank: [8.42, 10.5, 2.69, -0.28, 22.3],
  palm: [9.76, 12.61, 2.1, -0.28, 22.4],
  beach: [-4, 4.35, -2.09, -0.17, 22.5],
  turn: [4.89, 6.24, -1.9, -0.34, 22.6],
  sea: [7.51, -2.15, 2.91, -0.14, 22.75],
  trail: [-0.45, 19.35, -0.027, -0.146, 22.95],
}
const list = process.env.VIEWS ? process.env.VIEWS.split(',') : Object.keys(views)
const report = { base, chromium: browser.version(), errors, frames: [] }
try {
  await mkdir(dir, { recursive: true })
  const page = await browser.newPage({
    viewport: { width: +(process.env.W || 840), height: +(process.env.H || 498) },
    deviceScaleFactor: +(process.env.DPR || 1),
    isMobile: true,
    hasTouch: true,
  })
  page.setDefaultTimeout(220000)
  const error = (m) => {
    console.log(m.slice(-820))
    errors.push(m)
  }
  page.on('pageerror', (e) => error(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') error(m.text())
  })
  page.on('requestfailed', (r) => error(r.url() + ' ' + r.failure()?.errorText))
  assert.equal((await page.context().cookies()).length, 0)
  const url = base + '?verify&start=' + (process.env.START || 'cenote')
  const response = await page.goto(url)
  assert.equal(response.status(), 200)
  assert.equal(page.url(), url)
  await page.waitForFunction(() => {
    window.anua?.stop()
    return document.body.dataset.ready === 'true'
  })
  report.start = await page.evaluate(() => {
    const { player: p, renderer, view: v } = anua,
      g = renderer.getContext()
    return {
      driver: anua.driver,
      pos: [p.x, p.z, p.yaw, p.pitch],
      third: p.third,
      gl: g.getError(),
      buffer: [g.drawingBufferWidth, g.drawingBufferHeight],
      spring: v.swash.spring?.model.n,
    }
  })
  console.log('start', report.start)
  assert.deepEqual(errors, [])
  assert.equal(report.start.third, false)
  if (views[process.env.START]) assert.deepEqual(report.start.pos, views[process.env.START].slice(0, 4))
  assert.equal(report.start.gl, 0)
  if (process.env.LAUNCH) await page.screenshot({ path: dir + '/start.png' })
  if (process.env.TOUCH) {
    const session = await page.context().newCDPSession(page)
    const touch = (type, ...touchPoints) =>
      session.send('Input.dispatchTouchEvent', { type, touchPoints })
    const rect = await page.locator('#joystick').boundingBox()
    const a = {
      x: Math.round(rect.x + rect.width * 0.5),
      y: Math.round(rect.y + rect.height * 0.5),
      id: 1,
    }
    const b = { x: 589, y: 183, id: 2 },
      move = { ...a, y: a.y - 54 },
      look = { ...b, x: b.x + 94, y: b.y + 34 }
    await touch('touchStart', a)
    await touch('touchStart', a, b)
    await touch('touchMove', move, look)
    const result = await page.evaluate(() => {
      const p = anua.player
      const t0 = performance.now()
      anua.advance(0.51)
      return {
        forward: anua.read().forward,
        x: p.x,
        z: p.z,
        yaw: p.yaw,
        pitch: p.pitch,
        gl: anua.renderer.getContext().getError(),
        submitMs: performance.now() - t0,
      }
    })
    await touch('touchEnd')
    result.released = await page.evaluate(() => anua.read().forward === 0)
    console.log('Touch', result)
    const [, z, yaw, pitch] = report.start.pos
    assert(
      result.released &&
        result.gl === 0 &&
        result.forward > 0.9 &&
        result.z < z - 0.4 &&
        result.yaw < yaw - 0.24 &&
        result.pitch < pitch,
    )
    report.touch = result
  }
  await page.evaluate(() => {
    document.getElementById('hud').hidden = true
  })
  for (const name of list) {
    const v = views[name],
      frame = await page.evaluate(([x, z, yaw, pitch, t]) => {
        const { player: p, renderer, view: world } = anua,
          s = world.swash
        let clock = anua.t
        if (t < clock - 0.00001) {
          world.reset()
          clock = t - 2
        }
        while (clock < t - 0.031) {
          clock += 1 / 30
          s.update(clock)
          world.water.step(clock, p)
        }
        // Each fixed camera begins at rest, even after a joystick test.
        p.vx = p.vz = 0
        anua.frame(x, z, yaw, pitch, t, 9.7)
        p.move({ forward: 0, side: 0 }, 0.01, t)
        const a = s.spring
        return {
          t,
          x,
          z,
          gl: renderer.getContext().getError(),
          depth: p.depth,
          shift: Math.hypot(p.x - x, p.z - z),
          discharge: a.sample(a.model.v, 6.2, 0.1),
          fresh: a.sample(a.model.c, 6.3, -1.1),
        }
      }, v)
    report.frames.push({ name, ...frame })
    console.log(name, frame)
    assert.equal(frame.gl, 0)
    assert(frame.shift < 0.01)
    await page.screenshot({ path: dir + '/' + name + '.png' })
    assert.deepEqual(errors, [])
  }
  if (process.env.MEASURE) {
    report.timing = await page.evaluate(async () => {
      const g = anua.renderer.getContext()
      const pixel = new Uint8Array(4)
      const times = []
      const sync = () => g.readPixels(3, 3, 1, 1, g.RGBA, g.UNSIGNED_BYTE, pixel)
      for (let i = 0; i < 4; i++) {
        await new Promise(requestAnimationFrame)
        const before = performance.now()
        anua.advance(1 / 30)
        sync()
        const elapsed = performance.now() - before
        if (i) times.push(elapsed)
      }
      const mean = times.reduce((a, b) => a + b, 0) / times.length
      return { times, mean, equivalentFps: 1000 / mean, gl: g.getError() }
    })
    assert.equal(report.timing.gl, 0)
    console.log(report.timing)
  }
  await writeFile(dir + '/views.json', JSON.stringify(report, null, 2))
} finally {
  await browser.close()
}
