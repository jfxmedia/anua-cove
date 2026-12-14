// Reproduce the low western slab from the sand, across the swell and backwash.
import { launch } from './browser.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const dir = process.env.SHOTS || 'docs/runoff/after'
const base = process.env.COVE_URL || 'http://127.0.0.1:3000/'
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy
const browser = await launch(
  base.startsWith('https') && proxy ? ['--proxy-server=' + new URL(proxy).origin] : [],
)
const errors = [],
  report = { base, errors, frames: [] }
const times = (process.env.TIMES || '16.4,18.65,19.85,20.22,20.65,21.4,24.2').split(',').map(Number)
const view = [-11.83, -1.56, -1.093, -0.745]
try {
  await mkdir(dir, { recursive: true })
  const page = await browser.newPage({
    viewport: { width: 394, height: 713 },
    deviceScaleFactor: +(process.env.DPR || 1.5),
    isMobile: true,
    hasTouch: true,
  })
  page.setDefaultTimeout(200000)
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.message.slice(-600))
  })
  page.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push(m.text())
      console.log(m.text().slice(-1200))
    }
  })
  page.on('requestfailed', (r) => errors.push(r.failure()?.errorText))
  assert.equal((await page.context().cookies()).length, 0)
  const url = base + '?start=runoff&verify'
  const response = await page.goto(url)
  assert.equal(response.status(), 200)
  assert.equal(page.url(), url)
  await page.waitForFunction(() => {
    window.anua?.stop()
    return !!document.body.dataset.ready
  })
  report.launch = await page.evaluate(() => {
    const { player: p, renderer, view } = anua
    const gl = renderer.getContext()
    return {
      pose: [p.x, p.z, p.yaw, p.pitch],
      third: p.third,
      gl: gl.getError(),
      renderer: gl.getParameter(gl.VERSION),
      ledges: view.water.wash.ledges.length,
      width: gl.drawingBufferWidth,
      height: gl.drawingBufferHeight,
    }
  })
  assert.deepEqual(report.launch.pose, view)
  assert.equal(report.launch.third, false)
  assert.equal(report.launch.gl, 0)
  assert(report.launch.ledges > 0)
  console.log(report.launch)
  if (process.env.SHOW_START) await page.screenshot({ path: dir + '/launch.png' })
  await page.evaluate(([x, z, yaw, pitch]) => {
    const { player: p, view: v } = anua
    document.getElementById('hud').hidden = true
    v.reset()
    p.reset()
    Object.assign(p, { third: false, x, z, yaw, heading: yaw, pitch })
    for (let i = 0; i < 125; i++) {
      v.swash.pool.advance(i / 10)
      v.swash.sand.advance(i / 10)
    }
    window.simTick = 375
  }, view)
  for (const t of times) {
    const frame = await page.evaluate(
      ({ t, view: pose }) => {
        const { player: p, view: v, renderer } = anua
        const [x, z, yaw, pitch] = pose
        const s = v.swash
        while (window.simTick / 30 < t - 0.001) {
          const now = window.simTick++ / 30
          s.update(now, 9.7)
          v.water.step(now, p)
        }
        anua.frame(x, z, yaw, pitch, t, 9.7)
        p.move({ side: 0, forward: 0 }, 0.01, t)
        const g = renderer.getContext()
        return {
          t,
          width: g.drawingBufferWidth,
          height: g.drawingBufferHeight,
          delta: Math.hypot(x - p.x, z - p.z),
          level: s.level(-9.35, -2.65, t),
          gl: g.getError(),
          drips: v.water.wash.drips,
        }
      },
      { t, view },
    )
    console.log(frame)
    report.frames.push(frame)
    assert.equal(frame.gl, 0)
    assert(frame.delta < 0.01)
    await page.screenshot({ path: dir + '/' + t + '.png' })
  }
  await writeFile(dir + '/report.json', JSON.stringify(report, null, 2))
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
