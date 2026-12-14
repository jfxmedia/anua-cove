import { launch } from './browser.mjs'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
const directory = process.env.SCREENSHOTS || 'captures'
await mkdir(directory, { recursive: true })
const browser = await launch()
try {
  const page = await browser.newPage({
    viewport: { width: +process.env.W || 900, height: +process.env.H || 506 },
  })
  page.on('console', (m) => {
    if (!m.text().includes('ReadPixels')) console.log(m.type(), m.text().slice(0, 4000))
  })
  page.on('pageerror', (e) => console.log(e.stack))
  await page.goto('http://127.0.0.1:5173/?verify&' + (process.env.QUERY || ''))
  await page.waitForFunction(() => window.anua, null, { timeout: 60000 })
  if (process.env.ZOOM)
    await page.evaluate((zoom) => {
      const camera = anua.view.camera
      camera.zoom = zoom
      camera.updateProjectionMatrix()
      document.body.classList.add('clean')
    }, Number(process.env.ZOOM))
  const poses = JSON.parse(
    process.env.POSES || '[[0,14,0,-0.16],[0,6,-0.1,-0.18],[0,-3,-2.83,-0.14],[-0.85,-0.85,-1.77,-0.3]]',
  )
  for (const [i, pose] of poses.entries()) {
    await page.evaluate((args) => window.anua.frame(...args), pose)
    await page.screenshot({ path: join(directory, (process.env.NAME || 'p') + i + '.png') })
    console.log('saved', i)
  }
} finally {
  await browser.close()
}
