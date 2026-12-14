// Regenerate the four matched High comparisons from the local test server.
import { launch } from './browser.mjs'
import { mkdir } from 'node:fs/promises'
const folder = process.argv[2] || 'docs/contact'
await mkdir(folder, { recursive: true })
const poses = [
  ['roots', false, -0.53, 12.48, -0.92, -0.7, 3.42, 9.25],
  ['stone', false, -0.41, 0.94, -1.59, -0.44, 3.74, 9.7],
  ['tide', true, -0.81, 1.65, -0.54, -0.38, 6.3, 14.25],
  ['dawn', false, -0.4, 9.25, -1.22, 0.07, 1.45, 7.1],
]
const width = 880,
  quality = 'high'
const browser = await launch()
try {
  const page = await browser.newPage({ viewport: { width, height: Math.round(width * 0.5625) } })
  page.setDefaultTimeout(180000)
  const errors = []
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('INVALID_')) {
      errors.push(m.text())
      console.log('ERROR', m.text().slice(0, 1800))
    }
  })
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.log('Page error', e.message)
  })
  await page.goto('http://127.0.0.1:3000/?verify&quality=' + quality + '&lighting=advanced&gi=base')
  await page.waitForFunction(() => {
    window.anua?.stop()
    return document.body.dataset.ready
  })
  await page.evaluate(() => document.body.classList.add('clean'))
  console.log(
    'ready',
    await page.evaluate(() => [anua.view.lighting.mode, anua.renderer.getContext().getError()]),
  )
  for (const [name, third, ...v] of poses) {
    for (const mode of ['standard', 'advanced', 'ao']) {
      const gl = await page.evaluate(
        ({ mode, third, v }) => {
          document.body.classList.add('clean')
          anua.view.reset()
          anua.player.reset()
          anua.player.third = third
          anua.view.lighting.choose(mode)
          anua.frame(...v)
          return anua.renderer.getContext().getError()
        },
        { mode, third, v },
      )
      if (gl || errors.length) throw Error('WebGL error ' + gl)
      await page.screenshot({ path: folder + '/' + name + '-' + mode + '.png' })
      console.log(name, mode, Date.now())
    }
  }
} finally {
  await browser.close()
}
