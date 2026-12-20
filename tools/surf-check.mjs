import sharp from 'sharp'
import { launch } from './browser.mjs'
import { writeFile, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
const mode = process.argv[2] || 'mobile',
  high = mode === 'high'
const path = process.env.SCREENSHOTS || 'docs/surf/' + mode
await mkdir(path, { recursive: true })
const browser = await launch()
const errors = [],
  requests = [],
  data = { mode, browser: browser.version(), errors, frames: [] }
try {
  const page = await browser.newPage({
    viewport: high ? { width: 960, height: 540 } : { width: 740, height: 390 },
    isMobile: !high,
    hasTouch: !high,
  })
  page.setDefaultTimeout(180000)
  page.on('console', (m) => {
    if (m.type() === 'error' || /INVALID_|Framebuffer is incomplete/.test(m.text())) {
      const e = m.text().slice(0, 1400)
      if (errors.length < 3) console.log(e)
      errors.push(e)
    }
  })
  page.on('pageerror', (e) => {
    console.log(e.message)
    errors.push(e.message)
  })
  page.on('request', (r) => requests.push(new URL(r.url()).pathname))
  const shot = (name) => page.screenshot({ path: path + '/' + name + '.png' })
  await page.goto('http://127.0.0.1:3000/?verify&quality=' + mode)
  await page.waitForFunction(() => {
    window.anua?.stop()
    return document.body.dataset.ready || /Could not/.test(document.getElementById('state').textContent)
  })
  data.start = await page.evaluate(() => {
    const { view, renderer } = anua,
      gl = renderer.getContext()
    return {
      gi: view.indirect.mode,
      lighting: view.lighting.mode,
      graphics: anua.graphics,
      localGI: view.ground.updates,
      passes: view.caustics.passes,
      driver: anua.driver,
      internal: [gl.drawingBufferWidth, gl.drawingBufferHeight],
      error: gl.getError(),
    }
  })
  console.log(data.start)
  assert.equal(data.start.gi, 'off')
  assert.equal(data.start.localGI, 0)
  assert.equal(data.start.error, 0)
  assert(!requests.some((x) => x.includes('/assets/gi-')))
  assert.equal(errors.length, 0)
  await shot('trail')
  await page.locator('#settings').click()
  await page.locator('#graphicsTab').click()
  await shot('graphics')
  await page.locator('#waterTab').click()
  await shot('water-settings')
  await page.locator('#dismiss').click()
  await page.evaluate(() => {
    document.body.classList.add('clean')
    document.getElementById('hud').hidden = true
  })
  const poses = [
    ['surf', -1.4, -0.69, -0.38, -0.39, 8.42, 9.7],
    ['break', 0.05, -3.36, -2.32, -0.41, 6.1, 9.7],
    ['sun', -2.3, -6, -0.25, -1.02, 5.54, 9.1],
    ['no-rays', -2.3, -6, -0.25, -1.02, 5.54, 9.1],
    ['wade', -2.3, -6, -0.25, -1.02, 5.89, 9.1],
    ['shore', -0.81, 1.65, -0.54, -0.38, 6.3, 14.25, true],
    ['pool', -2.3, -6, 0, -0.75, 9.78, 10.75],
    ['clear', -2.3, -6, 0, -0.75, 9.78, 10.75],
    ['retreat', 0.05, -3.36, -2.32, -0.41, 7.82, 9.7],
    ['shallows', -1.45, -0.42, 0.04, -0.41, 8.76, 10.8],
  ]
  for (const [name, x, z, yaw, pitch, t, hour, third = false] of poses) {
    const r = await page.evaluate(
      ({ name, x, z, yaw, pitch, t, hour, third }) => {
        const { view, player, renderer } = anua
        view.reset()
        player.reset()
        Object.assign(player, { x, z, third })
        document
          .getElementById(
            name === 'no-rays' ? 'rays0' : anua.graphics.reflections === 2 ? 'rays2' : 'rays1',
          )
          .click()
        const { water, swash } = view
        const mist = water.waterScene.children.find((o) => o.material?.uniforms?.seaMist)
        mist.material.uniforms.seaMist.value = name !== 'clear'
        for (let i = 25; i > 0; i--) {
          const timing = t - i / 25
          swash.update(timing, hour)
          // Only energetic entries atomize. Replay the last centimetres of
          // the same stone in both shots, using the actual local depth.
          if (i === 2 && (name === 'pool' || name === 'clear')) {
            const y = swash.level(x, z - 1.1, timing) + 0.02
            player.pebble = { x, y, z: z - 1.1, vx: 0, vy: -6, vz: -2.5 }
            player.projectile(0.01, timing)
          }
          water.step(timing, player)
        }
        anua.frame(x, z, yaw, pitch, t, hour)
        const gl = renderer.getContext()
        const info = {
          name,
          t,
          hour,
          passes: view.caustics.passes,
          waterContacts: water.wash.contacts,
          stones: player.splashes,
          mist: water.haze.total,
          clouds: water.haze.count,
          glError: gl.getError(),
        }
        if (name === 'sun' || name === 'wade') {
          const target = view.caustics.target,
            w = target.width,
            h = target.height
          const b = new Uint8Array(w * h)
          renderer.readRenderTargetPixels(target, 0, 0, w, h, b)
          const signal = []
          let bright = 0
          for (let y = 0; y < h; y += 2)
            for (let x = 0; x < w; x += 2) {
              const X = ((x + 0.5) * 32) / w - 16,
                Z = ((y + 0.5) * 16) / h - 13
              if (X > -0.3 || X < -4.3 || Z < -9 || Z > -5.5) continue
              const light = (b[x + w * y] * 6) / 255
              if (light > 1.45) bright++
              signal.push(light)
            }
          info.signal = {
            w,
            h,
            bright,
            samples: signal.length,
            mean: signal.reduce((a, b) => a + b, 0) / signal.length,
            movement:
              name === 'wade'
                ? signal.reduce((s, b, i) => s + Math.abs(b - window.sun[i]), 0) / signal.length
                : 0,
          }
          window.sun = signal
          info.glError = gl.getError()
        }
        return info
      },
      { name, x, z, yaw, pitch, t, hour, third },
    )
    console.log(r)
    data.frames.push(r)
    await shot(name)
    assert.equal(r.glError, 0)
    if (errors.length) throw Error(errors[0])
  }
  const frame = (name) => data.frames.find((f) => f.name === name)
  assert.equal(frame('sun').passes, frame('no-rays').passes)
  assert(frame('sun').signal.bright > 0 && frame('wade').signal.movement > 0.03)
  for (const f of data.frames) {
    assert.equal(f.stones, Number(f.name === 'pool' || f.name === 'clear'))
    assert.equal(f.mist, Number(f.name === 'pool'))
    assert.equal(f.clouds, f.mist)
  }
  assert(data.frames.some((f) => f.waterContacts > 0 && !f.stones))
  async function compare(a, b) {
    const rgb = await Promise.all(
      [a, b].map((f) =>
        sharp(path + '/' + f + '.png')
          .removeAlpha()
          .raw()
          .toBuffer(),
      ),
    )
    let sum = 0,
      changed = 0
    for (let i = 0; i < rgb[0].length; i += 3) {
      let max = 0
      for (let k = 0; k < 3; k++) {
        const v = Math.abs(rgb[0][i + k] - rgb[1][i + k])
        max = Math.max(max, v)
        sum += v
      }
      if (max >= 8) changed++
    }
    return { pixels: rgb[0].length / 3, changedAtLeast8: changed, meanAbs: sum / rgb[0].length }
  }
  data.sunlight = await compare('sun', 'no-rays')
  assert(data.sunlight.changedAtLeast8 > 10)
  data.mist = await compare('pool', 'clear')
  assert(data.mist.changedAtLeast8 > 0)
  console.log(data.sunlight, data.mist)
  await writeFile(path + '/checks.json', JSON.stringify(data, null, 2) + '\n')
} finally {
  await browser.close()
}
