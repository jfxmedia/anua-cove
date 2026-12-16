// Isolate the shipping WebGL solver without loading the scene. Test readback
// happens only here. The production loop has no fences or blocking copies.
import { build } from 'esbuild'
import assert from 'node:assert/strict'
import { launch } from './browser.mjs'

const bundle = await build({
  stdin: {
    contents: `
    import * as T from 'three'
    import { waveletField } from './src/wavelets.js'
    import { StoneProfile, ContactHistory } from './src/rock-contact.js'
    Object.assign(window,{T,waveletField,StoneProfile,ContactHistory})`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  logLevel: 'error',
})
const browser = await launch()
try {
  const page = await browser.newPage()
  const errors = []
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(-600))
  })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const measurements = await page.evaluate(() => {
    const { T, StoneProfile, ContactHistory, waveletField } = window
    const renderer = new T.WebGLRenderer()
    const rocks = new StoneProfile(24),
      contact = new ContactHistory(512, 384)
    const currentMap = new T.DataArrayTexture(new Uint8Array(512 * 384 * 4).fill(128), 512, 384, 1)
    currentMap.needsUpdate = true
    const f = waveletField(
      renderer,
      { rocks, contact, currentMap },
      {
        wavelets: { value: null },
        rippleOrigin: { value: new T.Vector2() },
        wakeRegion: { value: new T.Vector4() },
      },
    )
    const { n, ppm } = f.wake
    const p = { x: 0, z: 14, lift: 0, depth: 0.47, strideMetres: 0 }
    const pixels = new Uint8Array(n * n * 4)
    function read() {
      renderer.readRenderTargetPixels(f.state, f.state.width - n, 0, n, n, pixels)
      return Float32Array.from({ length: n * n }, (_, i) =>
        pixels[4 * i] ? (pixels[4 * i] * 256 + pixels[4 * i + 1] - 32768) / 320 : 0,
      )
    }
    function energy(map, lo = -4, hi = 4) {
      let e = 0
      for (let i = 0; i < map.length; i++) {
        const x = ((i % n) + 0.5) / ppm - 4
        if (x >= lo && x < hi) e += map[i] ** 2
      }
      return e / (ppm * ppm)
    }
    function run(barrier, source = true) {
      rocks.bytes.fill(0)
      if (barrier === 'rock' || barrier === 'submerged') {
        for (let j = 0; j < rocks.h; j++)
          for (let i = rocks.w / 2; i < rocks.w / 2 + 6; i++) {
            const a = 2 * (j * rocks.w + i)
            rocks.bytes[a] = 24
            rocks.bytes[a + 1] = barrier === 'rock' ? 198 : 88
          }
      }
      for (let i = 0; i < contact.signal.length; i += 4) {
        const x = (i / 4) % 512
        contact.signal[i + 2] = barrier === 'bank' && x >= 256 && x < 260 ? 244 : 26
      }
      contact.forcing.needsUpdate = rocks.texture.needsUpdate = true
      f.reset()
      f.advance(0, p)
      read()
      if (source) f.disturb(-0.55, 14, 0.95)
      const before = performance.now()
      for (let i = 1; i <= 9; i++) f.advance(i / 10, p)
      const map = read()
      const ms = (performance.now() - before) / 54
      return { map, ms }
    }
    const still = run('', false)
    // Sample both wake tiles after a pocket surfaces in otherwise still
    // water. Aeration must be visible without exciting a pressure wave.
    f.wake.aerate(0, 14, 0.9, 1, 1, 0)
    f.advance(1, p)
    const airEnergy = energy(read())
    renderer.readRenderTargetPixels(f.state, f.state.width - n, n, n, n, pixels)
    let peakAir = 0
    for (let i = 2; i < pixels.length; i += 4) peakAir = Math.max(peakAir, pixels[i])
    const open = run(''),
      solid = run('rock'),
      bank = run('bank'),
      under = run('submerged')
    const reflected = solid.map.map((v, i) => v - open.map[i])
    for (let i = 10; i <= 35; i++) f.advance(i / 10, p)
    const late = read()
    // A steady current normal to the exposed wall. Probe the actual
    // shore field in millimetres, independently of the moving wake tile.
    const row = new Uint8Array(24 * 4)
    function current(x, z) {
      const map = currentMap.image.data
      for (let i = 0; i < map.length; i += 4) {
        map[i] = 128 + 80 * x
        map[i + 1] = 128 + 80 * z
      }
      currentMap.needsUpdate = true
    }
    function pressure(x, z) {
      current(x, z)
      f.reset()
      f.advance(0, p)
      const profile = []
      for (const tick of [2, 12, 22, 32]) {
        f.advance(tick / 60, p)
        profile.push(section())
      }
      const [front, near, far, lee] = profile.at(-1)
      return { initial: profile[0][0], front, near, far, lee }
    }
    function section() {
      renderer.readRenderTargetPixels(f.state, 16 * rocks.ppm - 12, 7 * rocks.ppm, 24, 1, row)
      const mm = (i) => (256 * row[4 * i] + row[4 * i + 1] - 32768) / 320
      return [mm(11), mm(9), mm(4), mm(18)]
    }
    const submerged = pressure(1, 0)
    current(0, 0)
    run('rock', false)
    const parallel = pressure(0, 1)
    const slow = pressure(0.45, 0)
    const fast = pressure(1, 0)
    current(0, 0)
    for (let i = 42; i <= 92; i += 10) f.advance(i / 60, p)
    const released = section()[0]
    const reverse = pressure(-1, 0)
    const g = renderer.getContext()
    const result = {
      still: energy(still.map),
      airEnergy,
      peakAir,
      openFar: energy(open.map, 0.32),
      rockFar: energy(solid.map, 0.32),
      bankFar: energy(bank.map, 0.45),
      underFar: energy(under.map, 0.32),
      reflectedNear: energy(reflected, -2, -0.16),
      openEnergy: energy(open.map),
      lateEnergy: energy(late),
      head: { submerged, parallel, slow, fast, reverse, released },
      idleStepMs: still.ms,
      activeStepMs: open.ms,
      error: g.getError(),
    }
    f.dispose()
    renderer.dispose()
    return result
  })
  console.log(JSON.stringify(measurements))
  assert.deepEqual(errors, [])
  const m = measurements
  assert.equal(m.error, 0)
  assert.equal(m.still, 0)
  assert(m.peakAir > 0)
  assert.equal(m.airEnergy, 0)
  assert(m.openFar > 0.001 && m.underFar > 0.001)
  assert.equal(m.rockFar, 0)
  assert.equal(m.bankFar, 0)
  assert(m.reflectedNear > 0)
  assert(m.lateEnergy < m.openEnergy * 0.2)
  const { submerged, parallel, fast, slow, reverse, released } = m.head
  assert.equal(submerged.front, 0)
  assert.equal(parallel.front, 0)
  assert(fast.initial > 0 && fast.initial < fast.front)
  assert(fast.front > fast.near && fast.near > fast.far && fast.far > 0)
  assert(slow.front > 0 && 3 * slow.front < fast.front && fast.front < 48)
  assert.equal(fast.lee, 0)
  assert.equal(reverse.front, 0)
  assert(Math.abs(reverse.lee - fast.front) < 1)
  assert(Math.abs(released) < 0.25 * fast.front)
} finally {
  await browser.close()
}
