// Run after npm run build. The test reads GPU state only in this offline
// browser. No game data is written outside the chosen capture directory.
import { launch } from './browser.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import sharp from 'sharp'

const root = resolve(process.env.ARCHIVE || 'dist')
const out = process.argv[2] || 'captures/wake'
const width = +(process.env.W || 800),
  height = +(process.env.H || 480)
const browser = await launch()
const report = { width, height, renderer: '', errors: [], frames: [] }
try {
  await mkdir(out, { recursive: true })
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: !!process.env.TOUCH })
  page.setDefaultTimeout(180000)
  page.on('pageerror', (e) => report.errors.push(e.message.slice(-700)))
  page.on('console', (m) => {
    if (m.type() === 'error' || /INVALID_|feedback loop/.test(m.text())) {
      report.errors.push(m.text().slice(-720))
      console.error(report.errors.at(-1))
    }
  })
  await page.route('**/*', (r) => {
    const path = new URL(r.request().url()).pathname
    const f = resolve(root, '.' + (path === '/' ? '/index.html' : path))
    return f.startsWith(root + '/') ? r.fulfill({ path: f }) : r.abort()
  })
  await page.goto('http://127.0.0.1:3191/?verify&hour=9.7' + (process.env.BASELINE ? '&stats' : ''))
  await page.waitForFunction(
    () =>
      document.body.dataset.ready === 'true' &&
      /fps/.test(document.getElementById('numbers').textContent),
  )
  report.renderer = await page.evaluate(() => {
    anua.stop()
    return anua.driver
  })
  console.log(report.renderer)
  report.hud = await page.evaluate(() => {
    const ui = document.getElementById('telemetry'),
      bar = document.querySelector('header')
    return [ui.innerText, getComputedStyle(ui).color, bar.contains(ui), ui.hidden]
  })
  console.log(report.hud)
  await page.screenshot({ path: out + '/hud.png' })
  if (!process.env.BASELINE) {
    assert.equal(report.hud[1], 'rgb(255, 255, 255)')
    assert.equal(report.hud[2], true)
    assert.equal(report.hud[3], false)
    await page.keyboard.press('p')
    assert.equal(await page.locator('#telemetry').isVisible(), false)
    await page.keyboard.press('p')
    assert.equal(await page.locator('#telemetry').isVisible(), true)
    if (process.env.TOUCH) {
      const session = await page.context().newCDPSession(page)
      const touch = (type, touchPoints) =>
        session.send('Input.dispatchTouchEvent', { type, touchPoints })
      const stick = await page.locator('#joystick').boundingBox()
      const a = { id: 2, x: stick.x + stick.width / 2, y: stick.y + stick.height / 2 }
      const b = { id: 4, x: width * 0.65, y: height * 0.52 }
      const prior = await page.evaluate(() => [anua.player.yaw, anua.player.z])
      await touch('touchStart', [a])
      await touch('touchStart', [a, b])
      await touch('touchMove', [
        { ...a, y: a.y - 52 },
        { ...b, x: b.x + 73 },
      ])
      report.touch = await page.evaluate(() => {
        const p = anua.player,
          input = anua.read()
        p.move(input, 0.25, anua.t + 0.25)
        return { forward: input.forward, yaw: p.yaw, z: p.z }
      })
      await touch('touchEnd', [])
      assert(
        report.touch.forward > 0.9 &&
          report.touch.yaw < prior[0] - 0.15 &&
          report.touch.z < prior[1] - 0.1,
      )
      assert.equal(await page.evaluate(() => anua.read().forward), 0)
      console.log('simultaneous move and look', report.touch)
    }
  }
  for (const key of (process.env.VIEWS || 'cenote,ocean,entry,jet,return').split(',')) {
    const { pixels, ...row } = await page.evaluate((key) => {
      const { view, renderer, player: p } = anua
      const g = renderer.getContext(),
        water = view.water,
        solver = water.wavelets
      const dt = 1 / 60,
        hour = 9.72
      let t = 4.2
      const stone = ['entry', 'jet', 'return'].includes(key)
      const ocean = key === 'ocean'
      if (key !== 'jet' && key !== 'return') {
        view.reset()
        p.reset()
        p.third = !stone
        anua.frame(ocean ? -3.7 : 6.94, ocean ? -2.1 : 15.45, 0, stone ? -0.51 : -0.72, t, hour)
        if (stone) p.drop()
      }
      const start = performance.now()
      if (key === 'jet' || key === 'return') t = window.wakeTestTime
      const count = key === 'jet' ? 9 : key === 'return' ? 24 : stone ? 65 : 70
      let hit = -1
      for (let i = 0; i < count; i++) {
        t += dt
        p.move({ forward: stone ? 0 : 1, side: 0, fast: !stone }, dt, t)
        if (i % 3 === 2) view.swash.update(t, hour)
        water.step(t, p)
        if (stone && key === 'entry' && p.splashes) {
          if (hit === -1) hit = i
          if (i - hit >= 6) break
        }
      }
      window.wakeTestTime = t
      if (!stone) p.yaw = 1.08
      view.render(p, t, hour, p.pebble)
      const pix = new Uint8Array(g.drawingBufferWidth * g.drawingBufferHeight * 4)
      g.readPixels(0, 0, g.drawingBufferWidth, g.drawingBufferHeight, g.RGBA, g.UNSIGNED_BYTE, pix)
      const elapsed = performance.now() - start
      let data = ''
      for (let i = 0; i < pix.length; i += 32768)
        data += String.fromCharCode(...pix.subarray(i, i + 32768))
      let metrics = {}
      if (solver.wake) {
        const { n, ppm, x, z } = solver.wake,
          tile = new Uint8Array(n * n * 8)
        // The moving wake occupies the rightmost tile, independent of the island survey width.
        renderer.readRenderTargetPixels(solver.resolved, solver.resolved.width - n, 0, n, 2 * n, tile)
        let behind = 0,
          ahead = 0,
          peak = 0,
          air = 0,
          speed = 0,
          spin = 0,
          field = 0
        const layer = n * n * 4
        for (let j = 1; j < n - 1; j++)
          for (let i = 1; i < n - 1; i++) {
            const q = 4 * (j * n + i),
              r = q + layer
            const mm = Math.abs(tile[q + 2] - 128) / 1.77
            peak = Math.max(peak, mm)
            field += (mm * mm) / (ppm * ppm)
            const v = Math.hypot(tile[r] - 128, tile[r + 1] - 128) / 94
            speed = Math.max(speed, v)
            const gas = tile[r + 2] / 255 / (ppm * ppm)
            air += gas
            spin += Math.abs(tile[r + 5] - tile[r - 3] - tile[r + 4 * n] + tile[r - 4 * n]) / (188 * ppm)
            const dz = (z + j + 0.5) / ppm - p.z
            if (dz > 0.38) behind += gas
            if (dz < -0.38) ahead += gas
          }
        metrics = { peak, field, speed, spin, air, behind, ahead, cellX: x, cellZ: z }
      }
      return {
        key,
        t,
        x: p.x,
        z: p.z,
        depth: p.depth,
        wet: p.wetSteps,
        stones: p.splashes,
        sheet: water.entry?.mesh.visible,
        elapsed,
        ...metrics,
        draws: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        gl: g.getError(),
        pixels: btoa(data),
      }
    }, key)
    console.log(JSON.stringify(row))
    report.frames.push(row)
    await sharp(Buffer.from(pixels, 'base64'), { raw: { width, height, channels: 4 } })
      .flip()
      .png()
      .toFile(out + '/' + key + '.png')
  }
  await writeFile(out + '/report.json', JSON.stringify(report, null, 2) + '\n')
  assert.deepEqual(report.errors, [])
  for (const r of report.frames) {
    assert.equal(r.gl, 0)
    if (process.env.BASELINE) continue
    if (r.key === 'cenote' || r.key === 'ocean') {
      assert(r.wet > 0 && r.field > 0 && r.speed > 0.01 && r.spin > 0)
      assert(r.behind > r.ahead)
    } else {
      assert.equal(r.stones, 1)
      assert.equal(r.sheet, r.key !== 'return')
      assert(r.field > 0)
      assert(r.air > 0)
    }
  }
} finally {
  await browser.close()
}
