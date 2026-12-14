// Deterministic frame-stepped capture. Only the scene clock is stepped.
// It does not measure throughput or change water, exposure or postprocessing.
import { launch } from './browser.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
const browser = await launch()
const dir = process.env.FRAMES || 'captures/wavelets'
const fps = 20
const frames = 64
const url = 'http://127.0.0.1:3000/?quality=high&view=first&start=rocks&hour=8.2&verify'
await mkdir(dir, { recursive: true })
try {
  const page = await browser.newPage({ viewport: { width: 864, height: 486 } })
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
  await page.evaluate(() => {
    document.body.classList.add('clean')
    document.getElementById('hud').hidden = true
    const { view, player } = anua
    view.reset()
    for (let k = 35; k > 0; k--) {
      const t = 8.44 - k * 0.05
      view.swash.update(t, 8.2)
      view.water.step(t, player)
    }
    anua.frame(5.85, -7.84, -2.33, -0.5, 8.44, 8.2)
  })
  const log = []
  for (let i = 0; i < frames; i++) {
    if (i === 37) await page.keyboard.press('f')
    const r = await page.evaluate(
      (dt) => {
        if (dt) anua.advance(dt)
        const { view, renderer, player, t } = anua
        return {
          t,
          gl: renderer.getContext().getError(),
          spray: view.water.wash.total,
          crests: view.water.wash.lipTotal,
          ...view.water.wavelets.stats,
          splashes: player.splashes,
          x: player.x,
          z: player.z,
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
  await mkdir('docs/wavelets', { recursive: true })
  await writeFile('docs/wavelets/film.json', JSON.stringify({ fps, frames, url, log }, null, 2) + '\n')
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
      process.env.FILM || dir + '/wavelets.mp4',
    ],
    { stdio: 'inherit' },
  )
  assert.equal(encode.status, 0)
  console.log('Captured', log.at(-1))
} finally {
  await browser.close()
}
