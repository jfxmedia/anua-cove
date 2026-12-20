// Validate actual browser shading on the same patch of ground, with and
// without the impressions. Render identical times to separate changes
// in the surface from drift, moving shadows and exposure adaptation.
import { launch } from './browser.mjs'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
const directory = process.env.SCREENSHOTS || 'docs'
await mkdir(directory, { recursive: true })
const browser = await launch()
const errors = [],
  checks = { browser: browser.version(), profiles: {} }
try {
  for (const quality of process.argv.length > 2 ? process.argv.slice(2) : ['high', 'mobile']) {
    const size = quality === 'high' ? [1100, 660] : [640, 360]
    const page = await browser.newPage({
      viewport: { width: size[0], height: size[1] },
      hasTouch: quality === 'mobile',
    })
    page.setDefaultTimeout(150000)
    page.on('console', (m) => {
      if (m.type() === 'error') {
        console.error(m.text())
        errors.push(m.text())
      }
    })
    page.on('pageerror', (e) => {
      console.error(e.message)
      errors.push(e.message)
    })
    const save = async (name) =>
      page.screenshot({
        path: directory + '/' + name + (quality === 'mobile' ? '-mobile' : '') + '.png',
      })
    await page.goto('http://127.0.0.1:3000/?verify&quality=' + quality + '&view=first')
    await page.waitForFunction(() => document.body.dataset.ready)
    await page.evaluate(() => {
      anua.stop()
      document.body.classList.add('clean')
      anua.view.reset()
      anua.player.reset()
      anua.frame(-1.04, -1.5, Math.PI, -0.94, 1.3, 9.6)
    })
    const data = await page.evaluate(() => {
      const { player: p, view, renderer, driver } = anua
      const gl = renderer.getContext()
      const d = {
        driver,
        sites: view.water.wash.sites.length,
        units: gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS),
        width: gl.drawingBufferWidth,
        height: gl.drawingBufferHeight,
      }
      const { swash, memory } = view
      const input = { side: 0, forward: 1, fast: false }
      let time = 1.3
      for (let i = 0; i < 184; i++) {
        time += 1 / 60
        p.move(input, 1 / 60, time)
        swash.update(time, 9.6)
        memory.step(p, time, 9.6)
      }
      d.walk = {
        z: p.z,
        metres: p.distance,
        wetSteps: p.wetSteps,
        steps: p.step,
        tracks: memory.prints.map((m) => [m.x, m.z, m.side, m.shape, m.water]),
        washed: memory.eroded,
      }
      p.third = false
      const pose = [p.x, p.z, -0.02, -0.8, time, 9.6]
      const capture = () => {
        anua.frame(...pose)
        const pixels = new Uint8Array(4 * d.width * d.height)
        gl.readPixels(0, 0, d.width, d.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
        return pixels
      }
      const diff = (a, b) => {
        let total = 0,
          bright = 0,
          dark = 0,
          max = 0
        for (let i = 0; i < a.length; i += 4) {
          const k =
            (b[i] - a[i]) * 0.2126 + (b[i + 1] - a[i + 1]) * 0.7152 + (b[i + 2] - a[i + 2]) * 0.0722
          if (k > 4) bright++
          if (k < -4) dark++
          max = Math.max(max, Math.abs(k))
          if (Math.abs(k) > 4) total++
        }
        return { total, dark, bright, max }
      }
      const saved = memory.prints
      memory.prints = []
      memory.dirty = true
      capture()
      const baseline = capture()
      d.repeat = diff(baseline, capture())
      memory.prints = saved
      memory.dirty = true
      d.footprints = diff(baseline, capture())
      d.glError = gl.getError()
      d.waterContacts = view.water.wash.contacts
      d.samplerMax = Math.max(
        ...renderer.info.programs.map((info) => {
          let n = 0
          for (let i = 0; i < gl.getProgramParameter(info.program, gl.ACTIVE_UNIFORMS); i++) {
            const u = gl.getActiveUniform(info.program, i)
            if (u.type === gl.SAMPLER_2D || u.type === gl.SAMPLER_2D_SHADOW) n += u.size
          }
          return n
        }),
      )
      return d
    })
    checks.profiles[quality] = data
    console.log(quality, JSON.stringify(data))
    await save('tracks')
    assert(data.walk.wetSteps > 0 && data.walk.tracks.length >= 3)
    assert(data.walk.tracks.some((m) => m[4] > 0.2))
    assert(
      data.footprints.total > size[0] * size[1] * 0.0005 && data.footprints.dark > data.repeat.total,
    )
    assert.equal(data.glError, 0)
    if (quality === 'high') {
      await page.evaluate(() => {
        const p = anua.player
        p.third = true
        anua.frame(p.x, p.z, Math.PI, -0.47, 4.5, 9.6)
      })
      await save('leaving-water')
      await page.evaluate(() => {
        anua.view.reset()
        anua.player.reset()
        anua.player.third = false
        for (let j = 0; j <= 50; j++) anua.view.swash.update(j / 10, 9.3)
        anua.frame(0.05, -2.73, -2.25, -0.66, 5.0, 9.3)
      })
      await save('runup')
      await page.evaluate(() => {
        for (let j = 51; j <= 65; j++) anua.view.swash.update(j / 10, 9.3)
        anua.frame(0.05, -2.73, -2.25, -0.66, 6.5, 9.3)
      })
      await save('drawdown')
      await page.evaluate(() => anua.frame(-0.86, 2.67, 0.13, -0.59, 7.3, 14.75))
      await save('ripple')
      await page.evaluate(() => anua.frame(-0.06, 11.8, -0.89, -0.81, 7.7, 8.8))
      await save('rainforest')
    }
    await page.close()
  }
  assert.deepEqual(errors, [])
  await writeFile(directory + '/moisture.json', JSON.stringify(checks, null, 2) + '\n')
} finally {
  await browser.close()
}
