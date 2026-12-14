import { launch } from './browser.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const dir = process.argv[2] || 'docs/performance/current'
const runs = +(process.env.RUNS || 1)
const views = {
  afterglow: [-2.27, -6.1, 0.66, 0.095, 18.04],
  seaward: [-0.8, 1.09, 0.05, 0.1, 18.5],
  tide: [4.86, 1.82, -0.53, -0.46, 0],
  submerged: [-2.27, -25.9, -2.8, 0.2, 22.5],
  jungle: [-0.45, 19.35, 3.12, 0.03, 23.8],
  ebb: [-1.4, 2.85, 0.12, -0.2, 5.8],
  duskSun: [-6, -8, 1.32, 0.13, 17.2],
  sun: [-2.27, -6.1, 1.16, 0.045, 17.6],
  dusk: [-2.27, -6.1, 1.16, 0.045, 18.12],
  blue: [-2.27, -6.1, 1.16, 0.045, 18.38],
  stars: [-2.27, -6.1, -0.59, 0.46, 20.5],
  night: [-5.1, 1.51, -0.06, -0.33, 0],
  grove: [-0.45, 14, -0.07, -0.1, 23.8],
  dawn: [1.2, -3.5, -1.08, 0.13, 6.25],
  level: [5.08, 15.91, -0.54, -0.44, 16.8],
  dive: [-2.27, -25.9, -2.8, 0.2, 11.9],
  person: [-0.45, 18.6, 2.5, -0.09, 8.1, true],
  forest: [-1.4, 2.85, -3.02, 0.025],
  sea: [-1.4, 2.85, 0.12, -0.2],
  trail: [-0.45, 19.35, 3.12, 0.03],
  outlet: [4.86, 1.82, -0.53, -0.46],
}
const browser = await launch()
try {
  const log = { version: browser.version(), errors: [], samples: [] }
  await mkdir(dir, { recursive: true })
  const page = await browser.newPage({
    viewport: { width: +(process.env.W || 640), height: +(process.env.H || 360) },
    deviceScaleFactor: 1,
  })
  page.setDefaultTimeout(180000)
  page.on('pageerror', (e) => {
    log.errors.push(e.message)
    console.log(e.message.slice(-600))
  })
  page.on('console', (e) => {
    if (e.type() === 'error') {
      log.errors.push(e.text())
      console.log(e.text().slice(-500))
    }
  })
  if (process.env.ARCHIVE) {
    // A saved, unmodified dist tree can be tested without a second server.
    const { resolve } = await import('node:path')
    const root = resolve(process.env.ARCHIVE)
    await page.route('http://127.0.0.1:**/*', (route) => {
      const { pathname } = new URL(route.request().url())
      const file = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname))
      return file.startsWith(root + '/') ? route.fulfill({ path: file }) : route.abort()
    })
  }
  await page.goto('http://127.0.0.1:' + (process.env.PORT || 3191) + '/?verify')
  await page.waitForFunction(() => {
    window.anua?.stop()
    return document.body.dataset.ready === 'true'
  })
  log.gl = await page.evaluate(() => {
    document.getElementById('hud').hidden = true
    const { renderer: r, driver } = anua,
      g = r.getContext()
    return [driver, g.drawingBufferWidth, g.drawingBufferHeight, !!anua.view.swash.kernel]
  })
  console.log(log.gl)
  for (let run = 0; run < runs; run++)
    for (const name of (process.env.VIEWS || 'forest,sea,trail,outlet').split(',')) {
      const timed = await page.evaluate(
        ({ v, run, separate, adapt }) => {
          const { renderer: r } = anua,
            g = r.getContext()
          const pixel = new Uint8Array(4)
          function sync() {
            const prev = g.getParameter(g.READ_FRAMEBUFFER_BINDING)
            if (prev) g.bindFramebuffer(g.READ_FRAMEBUFFER, null)
            g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, pixel)
            if (prev) g.bindFramebuffer(g.READ_FRAMEBUFFER, prev)
          }
          const render = r.render,
            draw = r.renderBufferDirect
          let stage
          const stages = []
          r.render = function (s, c) {
            const rt = r.getRenderTarget()
            const pass =
              c.layers.mask === 8
                ? 'wind'
                : c.layers.mask === 2
                  ? 'fixed'
                  : c.layers.mask === 4
                    ? 'mirror'
                    : c === anua.view.camera
                      ? s === anua.view.water.waterScene
                        ? 'sea'
                        : 'land'
                      : rt
                        ? rt.width + 'x' + rt.height
                        : 'tonemap'
            stage = { pass, tri: 0, draws: 0, stats: {} }
            const begin = performance.now()
            render.call(this, s, c)
            if (separate) sync()
            stage.ms = +(performance.now() - begin).toFixed(1)
            stages.push(stage)
          }
          r.renderBufferDirect = function (c, s, b, m, obj, part) {
            const tri = r.info.render.triangles
            draw.call(this, c, s, b, m, obj, part)
            const n = r.info.render.triangles - tri
            const key = obj.name || m.name || '-'
            stage.stats[key] = (stage.stats[key] || 0) + n
            stage.tri += n
            stage.draws++
          }
          sync()
          if (adapt) anua.view.reset()
          const before = performance.now()
          anua.player.third = !!v[5]
          anua.frame(...v.slice(0, 4), 1.375 + run / 30, v[4] ?? 9.7)
          sync()
          const ms = performance.now() - before
          r.render = render
          r.renderBufferDirect = draw
          return {
            ms,
            stages,
            tri: r.info.render.triangles,
            calls: r.info.render.calls,
            error: g.getError(),
          }
        },
        { v: views[name], run, adapt: !!process.env.ADAPT, separate: run === 0 && !process.env.TOTAL },
      )
      console.log(
        run,
        name,
        Math.round(timed.ms),
        timed.tri,
        timed.calls,
        timed.stages
          .filter((s) => s.ms > 60)
          .map((s) => s.pass + ' ' + s.ms)
          .join(' / '),
      )
      log.samples.push({ name, run, ...timed })
      await writeFile(dir + '/frames.json', JSON.stringify(log, null, 2))
      assert.equal(timed.error, 0)
      assert.deepEqual(log.errors, [])
      if (run === 0) await page.screenshot({ path: dir + '/' + name + '.png' })
    }
} finally {
  await browser.close()
}
