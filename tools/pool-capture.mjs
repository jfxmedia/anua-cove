// Deterministic frame-stepped capture. Only the scene clock is stepped.
// It does not measure throughput or change water, exposure or postprocessing.
import { launch } from './browser.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
const browser = await launch()
const rollers = process.argv.includes('--rollers')
const site = rollers ? 'rollers' : 'pool'
const dir = process.env.FRAMES || 'captures/' + site
const fps = 15
const frames = rollers ? 135 : 78
const url = 'http://127.0.0.1:3000/?quality=mobile&view=first&start=' + site + '&hour=9.5&verify'
await mkdir(dir, { recursive: true })
try {
  const page = await browser.newPage({ viewport: { width: 704, height: 396 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('INVALID_')) errors.push(m.text().slice(0, 300))
  })
  page.setDefaultTimeout(180000)
  await page.goto(url)
  await page.waitForFunction(() => {
    window.anua?.stop()
    return document.body.dataset.ready
  })
  await page.evaluate(
    (warmup) => {
      document.body.classList.add('clean')
      document.getElementById('hud').hidden = true
      const { view, player } = anua
      view.reset()
      for (let k = 0; k < warmup; k++) {
        view.swash.update(k / 15, 9.5)
        view.water.step(k / 15, player)
      }
      anua.frame(player.x, player.z, player.yaw, player.pitch, warmup / 15, 9.5)
    },
    rollers ? 9 : 21,
  )
  const log = []
  for (let i = 0; i < frames; i++) {
    const r = await page.evaluate(
      (dt) => {
        if (dt) anua.advance(dt)
        const { view, renderer, t } = anua
        const pool = view.swash.pool,
          i = pool.index(-7.66, -2.29)
        return {
          t,
          gl: renderer.getContext().getError(),
          spray: view.water.wash.total,
          surface: [-5, -3, -1, 0].map((z) => view.swash.level(-2, z, t)),
          crests: view.water.wash.lipTotal,
          depth: pool.model.depth[pool.index(-7.94, -1.24)],
          inletDepth: pool.model.depth[i],
          inletVelocity: pool.model.v[i],
          patches: pool.trails.live.length,
          steps: pool.stats.steps,
          skipped: pool.stats.skipped,
        }
      },
      i ? 1 / fps : 0,
    )
    await page.screenshot({ path: dir + '/' + String(i).padStart(3, '0') + '.png' })
    log.push(r)
    if (i % 10 === 0) console.log(i, JSON.stringify(r))
    assert.deepEqual(errors, [])
    assert.equal(r.gl, 0)
  }
  assert(log.at(-1).crests > 0 && log.at(-1).spray > 0)
  if (!rollers)
    assert(log.some((r) => r.inletVelocity > 0.4) && log.some((r) => r.inletVelocity < -0.22))
  assert(log.every((r) => !r.skipped))
  await mkdir('docs/' + site, { recursive: true })
  await writeFile(
    'docs/' + site + '/film.json',
    JSON.stringify({ fps, frames, url, log }, null, 2) + '\n',
  )
  const encode = spawnSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-framerate',
      String(fps),
      '-i',
      dir + '/%03d.png',
      '-frames:v',
      String(frames),
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '15',
      '-movflags',
      '+faststart',
      process.env.FILM || dir + '/' + site + '.mp4',
    ],
    { stdio: 'inherit' },
  )
  assert.equal(encode.status, 0)
  console.log('Captured', log.at(-1))
} finally {
  await browser.close()
}
