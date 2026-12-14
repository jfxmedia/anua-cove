// Run against the local static build. Use ARCHIVE=/path/to/saved/dist to
// compare the same frames against the previous renderer, without a new host.
import { launch } from './browser.mjs'
import { atmosphere } from '../src/atmosphere.js'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import sharp from 'sharp'

const out = process.argv[2] || 'docs/bioluminescence'
const beach = [-5.1, 1.51, -0.06, -0.33]
const rock = [-4.39, 1.55, 0.42, -0.51]
const face = [-2.67, -1.89, -0.73, -0.51]
const splash = [-2.8, -7, -0.06, -0.95]
const fresh = [5.08, 15.91, -0.54, -0.94]
const scenes = {
  start: [beach, 1.375, 21],
  surge: [rock, 19.3, 21],
  spill: [face, 17.96, 22.5],
  crest: [beach, 18.11, 21],
  lull: [beach, 13.9, 21],
  calm: [splash, 14.1, 22],
  strike: [splash, 14.1, 22, [-2.76, -7.68, 1.23, 0.076]],
  tail: [splash, 14.1, 22, [-2.76, -7.68, 1.23, 0.48]],
  faded: [splash, 14.1, 22, [-2.76, -7.68, 1.23, 1.36]],
  spring: [fresh, 14.1, 22, [6.2, 14.36, 1.23, 0.076]],
  mouth: [[4.86, 1.82, -0.53, -0.46], 18.41, 0],
  day: [beach, 18.11, 12],
  nightEnd: [beach, 18.11, 5.22],
  sunset: [beach, 18.11, 18],
  dive: [[-2.27, -25.9, -2.8, 0.2], 18.11, 22.5],
  wake: [splash, 14.1, 22, undefined, true],
}
const lighting = atmosphere(null)
const browser = await launch()
try {
  const report = { version: browser.version(), errors: [], frames: {} }
  await mkdir(out, { recursive: true })
  const page = await browser.newPage({
    viewport: { width: +(process.env.W || 780), height: +(process.env.H || 360) },
    deviceScaleFactor: 1,
    hasTouch: true,
    isMobile: true,
  })
  page.setDefaultTimeout(180000)
  page.on('pageerror', (e) => report.errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('INVALID_OPERATION')) {
      report.errors.push(m.text())
      console.error(m.text().slice(-460))
    }
  })
  if (process.env.ARCHIVE) {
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
  report.renderer = await page.evaluate(() => {
    document.getElementById('hud').hidden = true
    const gl = anua.renderer.getContext()
    return { name: anua.driver, width: gl.drawingBufferWidth, height: gl.drawingBufferHeight }
  })
  for (const key of (process.env.VIEWS || Object.keys(scenes).join(',')).split(',')) {
    lighting.clock(scenes[key][2])
    const frame = await page.evaluate(
      ({ scene: [pose, t, h, impact, wake], visible }) => {
        const { view, renderer, player } = anua
        const swash = view.swash,
          water = view.water
        const params = water.waterScene.children.find((o) => o.renderOrder === 1).material.uniforms
        player.reset()
        view.reset()
        // Pre-roll the shallow water to let the incident wave reach the inlet.
        Object.assign(player, { x: pose[0], z: pose[1] })
        if (params.plankton) params.plankton.value = visible
        const startTime = t - (impact ? impact[3] : 0)
        for (let i = 44; i > 0; i--) {
          const tick = startTime - i / 15
          swash.update(tick, h)
          if (i <= 6) water.step(tick, player)
        }
        if (impact) {
          const [x, z, power, age] = impact
          // Start from the same calm state and integrate every returning
          // drop at its own landing time, including the wavelet substeps.
          const start = t - age
          swash.update(start - 0.05, h)
          water.step(start - 0.05, player)
          water.impact(x, z, start, power)
          for (let i = 0; i / 30 < age - 1e-6; i++) {
            const tick = start + i / 30
            swash.update(tick, h)
            water.step(tick, player)
          }
        }
        if (wake)
          for (let i = 0; i < 7; i++) player.wake.push([-2.72, -7.51 - 0.23 * i, t - 0.16 * i, 0.83])
        anua.frame(...pose, t, h)
        return {
          pose,
          t,
          h,
          impact,
          wake,
          visibility: params.plankton?.value,
          draws: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
          error: renderer.getContext().getError(),
        }
      },
      { scene: scenes[key], visible: lighting.u.plankton.value },
    )
    const buf = await page.screenshot({ path: out + '/' + key + '.png' })
    const pixels = await sharp(buf).removeAlpha().raw().toBuffer()
    let cyan = 0,
      hot = 0
    for (let i = 0; i < pixels.length; i += 3) {
      const r = pixels[i],
        g = pixels[i + 1],
        b = pixels[i + 2]
      if (b - r > 75 && g - r > 42 && b > 105) {
        cyan++
        if (g > 161 && b > 194) hot++
      }
    }
    report.frames[key] = { ...frame, cyan, hot }
    console.log(key, frame.visibility, { cyan, hot, draws: frame.draws })
    await writeFile(out + '/frames.json', JSON.stringify(report, null, 2))
    assert.equal(frame.error, 0)
    assert.deepEqual(report.errors, [])
    if (!process.env.ARCHIVE) {
      if (['day', 'sunset'].includes(key)) assert.equal(frame.visibility, 0)
      if (['calm', 'spring'].includes(key)) assert.equal(cyan, 0)
      if (['crest', 'strike', 'start', 'wake'].includes(key)) assert(cyan > 40)
    }
  }
} finally {
  await browser.close()
}
