// Capture matching offline cameras, counting GPU work independently of frame time.
import { launch } from './browser.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const archive = resolve(process.env.ARCHIVE || 'dist')
const out = resolve(process.argv[2] || 'captures/island')
await mkdir(out, { recursive: true })
const views = {
  strand: [-5.1, 1.51, -2.97, 0.36],
  crown: [-5.65, 8.08, 0.32, 0.89],
  parlor: [0.06, 58.8, -1.74, -0.28],
  strandPalm: [0.34, 60.99, -0.39, 0.56],
  arum: [0.04, 17.67, 1.63, -0.42],
  cards: [-1.27, 15.93, -2.84, 0.25],
  sedge: [-0.24, 16.23, -2.03, -1.13],
  broad: [-0.51, 32.4, -0.97, 0.52],
  flower: [-0.86, 22.8, 2.29, 0.23],
  dawn: [-0.34, 18.15, 3.07, 0.19, 6.7],
  dusk: [-0.34, 18.15, 3.07, 0.19, 17.7],
  moon: [-0.34, 18.15, 3.07, 0.19, 23.8],
  fern: [0.38, 28.13, -1.97, -0.13],
  air: [-1.69, 20.65, 1.56, 0.81],
  tank: [0.79, 20.02, -2.12, 0.21],
  garden: [-0.51, 19.56, -2.03, 0.03],
  bank: [-1.07, 15.04, 1.11, 0.57],
  bulb: [0.63, 27.92, -2.07, 0.55],
  litter: [-0.75, 21.43, 2.56, -0.98],
  cove: [-5.1, 1.51, 0.245, -0.43],
  path: [-0.45, 19.35, -0.027, -0.146],
  into: [-0.45, 19.35, Math.PI, -0.11],
  mat: [-0.59, 23.13, 1.78, 0.043],
  arch: [-0.34, 18.15, 3.07, 0.19],
  climber: [-0.51, 30.4, 1.02, 0.19],
  lianas: [-0.58, 30.53, -2.99, 0.32],
  grove: [-2.6, 42.97, -1.12, 0.08],
  bend: [-1.18, 27, -2, 0.08],
  ridge: [0.52, 32.83, -2.78, -0.1],
  clearing: [-3, 44, 2.39, -0.04],
  lee: [0.35, 55.28, Math.PI, -0.15],
  return: [0.35, 61, 0, -0.08],
  east: [38, 29, -1.55, -0.16],
  west: [-37, 26, 1.55, -0.16],
  dive: [0, 81, 0, -0.15],
  walk: [-0.59, 21.46, Math.PI, -0.14],
  overhead: [0, 20, 0, -Math.PI / 2],
}
const browser = await launch()
try {
  const page = await browser.newPage({
    viewport: { width: +(process.env.W || 640), height: +(process.env.H || 384) },
  })
  const errors = []
  page.setDefaultTimeout(240000)
  page.on('pageerror', (e) => {
    console.error(e)
    errors.push(e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') {
      console.error(m.text().slice(-800))
      errors.push(m.text().slice(-200))
    }
  })
  await page.route('**/*', (route) => {
    const path = new URL(route.request().url()).pathname
    const file = resolve(archive, '.' + (path === '/' ? '/index.html' : path))
    return file.startsWith(archive + '/') ? route.fulfill({ path: file }) : route.abort()
  })
  await page.goto('http://127.0.0.1:3191/?verify')
  await page.waitForFunction(() => {
    window.anua?.stop()
    return (
      document.body.dataset.ready === 'true' ||
      document.querySelector('#state')?.textContent.includes('failed')
    )
  })
  const report = await page.evaluate(() => {
    document.querySelector('#hud').hidden = true
    return {
      driver: anua.driver,
      width: innerWidth,
      height: innerHeight,
      colliders: anua.view.colliders.length,
      hinges: anua.view.brush.hinges?.length,
      frames: [],
    }
  })
  console.log(report)
  for (const name of (process.env.VIEWS || Object.keys(views).join(',')).split(',')) {
    const frame = await page.evaluate(
      ({ name, pose }) => {
        const { view, renderer, player } = anua
        view.reset()
        player.reset()
        player.third = name === 'into' || name === 'walk'
        player.heading = pose[2]
        player.diving = player.swimming = name === 'dive'
        player.swimBlend = name === 'dive' ? 1 : 0
        if (name === 'walk') {
          // Advance the real walker and pose in small steps between GPU
          // snapshots. Exercise both full and partial rotation uploads.
          anua.frame(...pose, 0, 9.7)
          for (let i = 1; i <= 22; i++) {
            const t = i / 30
            player.move({ forward: 1, side: 0 }, 1 / 30, t)
            if (i === 17 || i === 22) view.render(player, t, 9.7, null)
            else {
              view.avatar.update(player, t, true)
              view.brush.step(view.avatar.body, t)
            }
          }
        } else if (name === 'overhead') {
          Object.assign(player, { x: pose[0], z: pose[1], y: 90, yaw: pose[2], pitch: pose[3] })
          view.render(player, 1.375, 9.7, null)
        } else anua.frame(...pose.slice(0, 4), 1.375, pose[4] ?? 9.7)
        const gl = renderer.getContext()
        return {
          name,
          draws: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
          active: view.brush.active?.size,
          error: gl.getError(),
        }
      },
      { name, pose: views[name] },
    )
    await page.screenshot({ path: out + '/' + name + '.png' })
    report.frames.push(frame)
    console.log(frame)
    await writeFile(out + '/views.json', JSON.stringify({ ...report, errors }, null, 2))
    if (name === 'walk') assert(frame.active > 0, 'expected a brush with the verge')
    assert.equal(frame.error, 0)
    assert.deepEqual(errors, [])
  }
} finally {
  await browser.close()
}
