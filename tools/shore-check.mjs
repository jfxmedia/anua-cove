import { launch } from './browser.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const dir = process.env.SHOTS || 'docs/swim/shore'
await mkdir(dir, { recursive: true })
const frames = {
  incoming: [-8.28, -0.27, 0.19, -0.449, 16.4, 9.2],
  surge: [-8.28, -0.27, 0.19, -0.449, 18.57, 9.2],
  runoff: [-8.28, -0.27, 0.19, -0.449, 19.97, 9.2],
  rock: [-4.85, -5.4, 2.55, -0.48, 19.55, 9.8],
  sand: [-2.65, 2.27, -0.46, -0.7, 21.2, 9.5],
  pools: [-2.65, 2.27, -0.46, -0.7, 25.92, 9.5],
  shallow: [-1.96, 0.39, -0.2, -0.38, 3.21, 8],
  sparkles: [-2.18, -6.2, -0.98, -0.21, 10.2, 7.5],
}
const browser = await launch()
const errors = [],
  records = {}
try {
  const page = await browser.newPage({ viewport: { width: 848, height: 462 } })
  page.setDefaultTimeout(200000)
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.message.slice(0, 500))
  })
  page.on('console', (m) => {
    if (m.type() === 'error' || /INVALID_OPERATION/.test(m.text())) {
      errors.push(m.text())
      console.log(m.text().slice(-1250))
    }
  })
  await page.goto('http://127.0.0.1:3000/?start=set&verify&view=first&hour=9.2')
  await page.waitForFunction(() => {
    window.anua?.stop()
    return (
      document.body.dataset.ready || document.getElementById('state').textContent.includes('Could not')
    )
  })
  assert(!errors.length)
  await page.evaluate(() => {
    document.getElementById('hud').hidden = true
  })
  for (const [id, pose] of Object.entries(frames)) {
    if (process.env.ONLY && !process.env.ONLY.split(',').includes(id)) continue
    records[id] = await page.evaluate(([x, z, yaw, pitch, t, h]) => {
      const { player, view, renderer } = anua
      view.reset()
      player.reset()
      Object.assign(player, { third: false, x, z, heading: yaw })
      const s = view.swash
      for (let j = 0; j < t - 1.64; j += 0.1) {
        s.pool.advance(j)
        s.sand.advance(j)
      }
      for (let j = 24; j > 0; j--) {
        s.update(t - j / 15, h)
        view.water.step(t - j / 15, player)
      }
      anua.frame(x, z, yaw, pitch, t, h)
      player.move({ forward: 0, side: 0 }, 0.01, t)
      const delta = Math.hypot(player.x - x, player.z - z)
      return {
        t,
        delta,
        waterContacts: view.water.wash.contacts,
        gl: renderer.getContext().getError(),
        level: s.level(-9.0625, -3.4375, t),
        pool: s.sand.model.depth[s.sand.index(-1.69, 0.69)],
      }
    }, pose)
    console.log(id, records[id])
    assert.equal(records[id].gl, 0)
    await page.screenshot({ path: dir + '/' + id + '.png' })
  }
  assert.deepEqual(errors, [])
  await writeFile(dir + '/report.json', JSON.stringify({ frames, records, errors }, null, 2))
} finally {
  await browser.close()
}
