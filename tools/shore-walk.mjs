// An offline smoke test. Advance the real walker in substeps between
// rendered frames, so software rasterization does not set simulation time.
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { launch } from './browser.mjs'
const root = resolve('dist')
const out = resolve(process.argv[2] || 'captures/shore-walk')
await mkdir(out, { recursive: true })
const browser = await launch()
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 384 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message.slice(-320)))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(-320))
  })
  page.setDefaultTimeout(240000)
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    const path = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname))
    return url.hostname === '127.0.0.1' && path.startsWith(root + '/')
      ? route.fulfill({ path })
      : route.abort()
  })
  await page.goto('http://127.0.0.1:3398/?verify&hour=9.7')
  await page.waitForFunction(() => {
    window.anua?.stop()
    return document.body.dataset.ready === 'true'
  })
  const report = await page.evaluate(() => {
    const { renderer, player: p, driver, view } = anua
    document.body.classList.add('clean')
    const gl = renderer.getContext()
    view.reset()
    p.reset()
    Object.assign(p, {
      x: 0,
      z: 62.6,
      y: 1.88,
      yaw: Math.PI,
      heading: Math.PI,
      pitch: -0.42,
      third: true,
    })
    return { driver, width: gl.drawingBufferWidth, height: gl.drawingBufferHeight, frames: [] }
  })
  let from = 0
  for (const to of [1, 27, 45, 51, 78, 127, 216]) {
    const frame = await page.evaluate(
      ({ from, to }) => {
        const { renderer, player: p, view: v } = anua
        const s = v.swash
        const dt = 1 / 30
        for (let i = from + 1; i <= to; i++) {
          const t = 18 + i * dt
          if (i === 31) p.drop()
          p.move({ forward: 1, side: 0, fast: true }, dt, t)
          if (i === to) v.render(p, t, 9.7, p.pebble)
          else s.update(t, 9.7, p)
        }
        const gl = renderer.getContext()
        const { stats, wake } = v.water.wavelets
        return {
          step: to,
          z: p.z,
          depth: p.depth,
          wetSteps: p.wetSteps,
          splashes: p.splashes,
          swimming: p.swimming,
          wake: wake.active,
          wakeZ: wake.z / wake.ppm,
          impacts: stats.impacts,
          cells: s.sectors.count,
          pools: s.sectors.cove,
          gl: gl.getError(),
        }
      },
      { from, to },
    )
    report.frames.push(frame)
    console.log(frame)
    await page.screenshot({ path: resolve(out, 'lee-' + to + '.png') })
    from = to
  }
  const last = report.frames.at(-1)
  await writeFile(resolve(out, 'walk.json'), JSON.stringify(report, null, 2))
  assert.deepEqual(errors, [])
  assert.ok(report.frames.every((f) => f.gl === 0 && !f.pools))
  assert.ok(report.frames.some((f) => f.wake && f.impacts > 0 && f.wetSteps > 0))
  assert.equal(last.splashes, 1)
  assert.ok(last.swimming && last.wake && last.z > last.wakeZ && last.z < last.wakeZ + 8)
} finally {
  await browser.close()
}
