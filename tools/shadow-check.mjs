// Read the foliage coverage from the real sun draw in an isolated browser.
// Color writes are enabled only here. Gameplay samples depth, with no GPU readback.
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { launch } from './browser.mjs'

const browser = await launch()
const measurements = { browser: browser.version(), profiles: {} }
const errors = []
try {
  for (const quality of ['mobile', 'high']) {
    const page = await browser.newPage({ viewport: { width: 480, height: 270 } })
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    // Isolate foliage by hiding the traveler and keeping the observer fixed.
    await page.goto('http://127.0.0.1:3000/?verify&view=first&quality=' + quality)
    await page.waitForFunction(
      () => {
        window.anua?.stop()
        return document.body.dataset.ready
      },
      null,
      { timeout: 180000 },
    )
    const data = await page.evaluate(() => {
      const { stop, renderer, view, frame, advance, driver, player } = anua
      stop()
      const gl = renderer.getContext()
      const render = renderer.render.bind(renderer)
      let prev,
        foliage = 0,
        size = 0
      const changes = []
      let optical = null
      const copyFog = (target) => {
        const values = new Uint8Array(target.width * target.height * 4)
        gl.readPixels(0, 0, target.width, target.height, gl.RGBA, gl.UNSIGNED_BYTE, values)
        optical = values.filter((v, i) => i % 4 === 3)
      }
      const mean = (samples) => samples.reduce((a, b) => a + b, 0) / (255 * samples.length)
      const diff = (a, b) => a.reduce((sum, x, i) => sum + (x === b[i] ? 0 : 1), 0)
      let inspectFog = false

      renderer.render = (world, camera) => {
        if (!camera.isOrthographicCamera || camera.layers.mask !== 8) {
          render(world, camera)
          if (inspectFog && world.children[0]?.material?.defines?.SUN_TAPS)
            copyFog(renderer.getRenderTarget())
          return
        }
        let count = 0
        world.traverseVisible((o) => {
          if (!o.isMesh || !camera.layers.test(o.layers)) return
          if (!o.material.defines.FOLIAGE) throw new Error('Non-foliage caster in isolated test')
          o.material.colorWrite = true
          count++
        })
        foliage = count
        renderer.state.buffers.color.setMask(true)
        render(world, camera)
        size = renderer.getRenderTarget().width
        const edge = 768
        const image = new Uint8Array(edge * edge * 4)
        gl.readPixels((size - edge) / 2, (size - edge) / 2, edge, edge, gl.RGBA, gl.UNSIGNED_BYTE, image)
        if (gl.getError() !== gl.NO_ERROR) throw Error('Map readback failed')
        if (prev) {
          let diff = 0
          for (let i = 0; i < image.length; i += 4) if (prev[i] !== image[i]) diff++
          changes.push(diff)
        }
        prev = image
      }
      const passes = view.shadows.passes
      const start = { ...passes }
      // Keep the body outside the vegetation field during the wind test.
      frame(-1, -4, 3.12, -0.04, 1.5)
      view.brush.reset()
      // No time change must reproduce the same map, including at subpixel edges.
      frame(player.x, player.z, player.yaw, player.pitch, 1.5)
      for (let i = 0; i < 7; i++) advance(1 / 60)
      const sameSun = { moving: passes.moving - start.moving, fixed: passes.static - start.static }
      const repeat = changes.shift()
      const animated = changes.slice()
      // Frozen wind and a contact over the right-hand verge. The test
      // must change actual shadow pixels when only the springs change.
      const contact = { x: 1.12, z: 8.18, vx: 0.63, vz: 0, landing: 0, lift: 0 }
      const t0 = anua.t
      view.brush.reset()
      for (let i = 0; i <= 15; i++) view.brush.step(contact, t0 - (15 - i) / 60)
      frame(player.x, player.z, player.yaw, player.pitch, t0)
      const contactChanged = changes.at(-1)
      view.brush.reset()
      frame(player.x, player.z, player.yaw, player.pitch, t0)
      const contactRestored = changes.at(-1)
      inspectFog = true
      frame(0, 5, 3.12, -0.05, 2.4, 7.1)
      const morning = optical
      frame(0, 5, 3.12, -0.05, 2.4, 7.1)
      const repeatFog = diff(morning, optical)
      frame(0, 5, 3.12, -0.05, 5.7, 7.1)
      const drift = diff(morning, optical)
      const fixedAfterTimeChange = passes.static - start.static
      frame(0, 5, 3.12, -0.05, 2.4, 13.8)
      const mist = {
        samples: morning.length,
        repeatFog,
        drift,
        morning: mean(morning),
        afternoon: mean(optical),
      }
      renderer.render = render
      return {
        driver,
        size,
        foliage,
        testArea: '768 × 768',
        repeat,
        simulationHz: 60,
        changedPixels: animated,
        sameSun,
        fixedAfterTimeChange,
        contactChanged,
        contactRestored,
        mist,
      }
    })
    console.log(quality, data)
    assert(data.foliage > 0)
    assert.equal(data.repeat, 0)
    assert.equal(data.changedPixels.length, 7)
    assert(data.changedPixels.every((d) => d > 0))
    assert.deepEqual(data.sameSun, { moving: 9, fixed: 0 })
    assert.equal(data.fixedAfterTimeChange, 1)
    assert(data.contactChanged > 0 && data.contactRestored === data.contactChanged)
    assert(
      data.mist.drift > 0 && data.mist.repeatFog === 0 && data.mist.morning > data.mist.afternoon * 1.7,
    )
    measurements.profiles[quality] = data
    await page.close()
  }
  assert.deepEqual(errors, [])
  await writeFile('docs/shadows.json', JSON.stringify(measurements, null, 2))
} finally {
  await browser.close()
}
