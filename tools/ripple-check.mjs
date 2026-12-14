// Controlled basin in a private browser tab. Read back actual GPU heights
// on each side of a wall. The game never reads these textures back at runtime.
import { launch } from './browser.mjs'
import { writeFile, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
const browser = await launch()
try {
  const page = await browser.newPage({ viewport: { width: 520, height: 310 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('INVALID_')) errors.push(m.text().slice(0, 400))
  })
  const preset = process.argv.includes('--high') ? 'high' : 'mobile'
  await page.goto('http://127.0.0.1:3000/?verify&quality=' + preset)
  await page.waitForFunction(
    () => {
      window.anua?.stop()
      return document.body.dataset.ready
    },
    null,
    { timeout: 180000 },
  )
  const result = await page.evaluate(() => {
    const { renderer, view } = anua
    const { swash: s, water: w } = view,
      f = w.wavelets
    const { w: width, h: height, ppm, bytes } = s.rocks
    const d = s.contact.signal
    for (let i = 0; i < d.length; i += 4) d.set([128, 0, 28, 128], i)
    s.contact.forcing.needsUpdate = true
    function run(wall, sources, end = 1.2) {
      bytes.fill(0)
      if (wall)
        for (let i = 0; i < width * height; i++) {
          const x = ((i % width) + 0.5) / ppm - 16
          if (x >= 0 && x < 0.25) {
            bytes[2 * i] = 40
            bytes[2 * i + 1] = wall === 'solid' ? 196 : 110
          }
        }
      s.rocks.texture.needsUpdate = true
      f.reset()
      f.advance(0)
      for (const x of sources) f.disturb(x, -3, 0.62)
      for (let k = 1; k <= Math.round(end * 10); k++) f.advance(k * 0.1)
      const b = new Uint8Array(width * height * 4)
      renderer.readRenderTargetPixels(f.state, 0, 0, width, height, b)
      return Float64Array.from({ length: width * height }, (_, i) =>
        b[4 * i] ? (b[4 * i] * 256 + b[4 * i + 1] - 32768) / 320 : 0,
      )
    }
    // Squared height integrated over the specified strip in mm² m².
    function integral(map, low = -16, high = 16) {
      let e = 0
      for (let i = 0; i < map.length; i++) {
        const x = ((i % width) + 0.5) / ppm - 16
        if (x >= low && x < high) e += map[i] * map[i]
      }
      return e / (ppm * ppm)
    }
    const open = run(null, [-0.52]),
      solid = run('solid', [-0.52]),
      under = run('under', [-0.52])
    const reflected = solid.map((h, i) => h - open[i])
    const right = run(null, [0.52]),
      both = run(null, [-0.52, 0.52])
    const error = both.map((h, i) => h - open[i] - right[i])
    let cancel = 0,
      reinforce = 0
    for (let i = 0; i < both.length; i++) {
      if (Math.min(Math.abs(open[i]), Math.abs(right[i])) < 0.065) continue
      if (Math.abs(both[i]) > 1.15 * Math.max(Math.abs(open[i]), Math.abs(right[i]))) reinforce++
      if (Math.abs(both[i]) < 0.8 * Math.max(Math.abs(open[i]), Math.abs(right[i]))) cancel++
    }
    const decay = run(null, [-0.52], 3.6)
    return {
      width,
      height,
      openFar: integral(open, 0.3),
      solidFar: integral(solid, 0.3),
      submergedFar: integral(under, 0.3),
      reflectedNear: integral(reflected, -3, -0.18),
      reinforce,
      cancel,
      superpositionRelativeRms: Math.sqrt(integral(error) / integral(both)),
      openSquaredHeight: integral(open),
      lateSquaredHeight: integral(decay),
      glError: renderer.getContext().getError(),
    }
  })
  console.log(preset, result)
  assert.deepEqual(errors, [])
  assert(result.openFar > 0.001 && result.solidFar === 0)
  assert(result.reflectedNear > 0.001)
  assert.equal(result.openFar, result.submergedFar)
  assert(result.reinforce > 6 && result.cancel > 6)
  assert(result.superpositionRelativeRms < 0.15)
  assert(result.lateSquaredHeight < result.openSquaredHeight * 0.5)
  assert.equal(result.glError, 0)
  await mkdir('docs/wavelets', { recursive: true })
  await writeFile('docs/wavelets/basin-' + preset + '.json', JSON.stringify(result, null, 2) + '\n')
} finally {
  await browser.close()
}
