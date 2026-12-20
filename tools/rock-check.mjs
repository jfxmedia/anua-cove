// Each image pair uses the same time, player, previous impacts and shore flow.
// Only one input to shading changes. The final pair has the six accumulated
// wetness layers cleared while keeping the existing immediate wet edge.
import { launch } from './browser.mjs'
import { writeFile, mkdir } from 'node:fs/promises'
import sharp from 'sharp'
import assert from 'node:assert/strict'
const errors = []
const base = process.env.COVE_URL || 'http://127.0.0.1:3000/'
const mobile = process.argv.includes('--mobile')
const quality = mobile ? 'mobile' : 'high'
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy
const browser = await launch(
  base.startsWith('https:') && proxy ? ['--proxy-server=' + new URL(proxy).origin] : [],
)
const dir = 'docs/wavelets/' + quality
await mkdir(dir, { recursive: true })
const url = base + '?quality=' + quality + '&view=first&start=rocks&hour=8.2'
try {
  const page = await browser.newPage({
    viewport: mobile ? { width: 760, height: 396 } : { width: 1008, height: 567 },
    hasTouch: mobile,
    isMobile: mobile,
  })
  page.setDefaultTimeout(210000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('INVALID_')) errors.push(m.text().slice(0, 340))
  })
  page.on('response', (r) => {
    if (!r.ok()) errors.push(r.url() + ' ' + r.status())
  })
  await page.goto(url + '&verify')
  await page.waitForFunction(() => {
    window.anua?.stop()
    return document.body.dataset.ready
  })
  const result = await page.evaluate(() => {
    const { renderer, view, player } = anua
    document.body.classList.add('clean')
    document.getElementById('hud').hidden = true
    return {
      location: [player.x, player.z, player.third],
      gi: view.indirect.mode,
      driver: anua.driver,
      resolution: [renderer.domElement.width, renderer.domElement.height],
      settings: anua.graphics,
      ...view.water.wavelets.stats,
    }
  })
  console.log('Cold start', result)
  assert.deepEqual(result.location, [5.85, -7.84, false])
  assert.equal(result.gi, 'off')
  assert(result.steps > 80 && result.settings.wavelets === 2)
  const grab = (name) => page.screenshot({ path: dir + '/' + name + '.png' })
  const diff = async (a, b) => {
    const pixels = async (file) =>
      sharp(dir + '/' + file + '.png')
        .removeAlpha()
        .raw()
        .toBuffer()
    const p = await pixels(a),
      q = await pixels(b)
    let altered = 0,
      abs = 0,
      max = 0
    for (let i = 0; i < p.length; i += 3) {
      let delta = 0
      for (let c = i; c < i + 3; c++) delta += Math.abs(p[c] - q[c])
      delta /= 3
      if (delta > 5) altered++
      max = Math.max(delta, max)
      abs += delta
    }
    return {
      pixels: p.length / 3,
      changedByMoreThanFive: altered,
      meanAbsoluteDifference: (abs * 3) / p.length,
      largestMeanDifference: max,
    }
  }
  const poses = [
    ['rocks', 5.85, -7.84, -2.33, -0.5, 8.44, 8.2],
    ['wash', -4.85, -5.4, 2.55, -0.48, 10.91, 9.8],
  ]
  const report = { url, initial: result, frames: [], errors }
  for (const [name, ...pose] of poses) {
    const state = await page.evaluate(([x, z, yaw, pitch, t, h]) => {
      const { view, player, renderer } = anua
      const { water, swash: s } = view
      view.reset()
      view.graphics(anua.graphics)
      player.reset()
      Object.assign(player, { x, z, third: false })
      // Let the porous face see several earlier wave cycles. Evolve the
      // impacts and local height field at 20 and 60 Hz for the last 1.75 s.
      for (let k = 80; k > 0; k--) s.update(t - 1.75 - 0.08 * k, h)
      for (let k = 35; k > 0; k--) {
        const time = t - 0.05 * k
        s.update(time, h)
        water.step(time, player)
      }
      anua.frame(...[x, z, yaw, pitch, t, h])
      const w = water.wavelets,
        target = w.resolved,
        { width, height } = target
      const pixels = new Uint8Array(width * height * 4),
        st = new Uint8Array(pixels.length)
      renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels)
      renderer.readRenderTargetPixels(w.state, 0, 0, width, height, st)
      let count = 0,
        peak = 0,
        solid = 0,
        rms = 0,
        wet = 0,
        film = 0
      for (let i = 0; i < width * height; i++) {
        const a = (((i % width) + 0.5) * 32) / width - 16,
          b = ((Math.floor(i / width) + 0.5) * 14) / height - 11
        if (Math.abs(a - x) > 3.5 || Math.abs(b - z) > 4) continue
        if (st[4 * i] === 0) {
          if (st[4 * i + 2]) solid++
          continue
        }
        const mm = (pixels[4 * i + 2] - 128) / 1.77
        peak = Math.max(peak, Math.abs(mm))
        rms += mm * mm
        count++
      }
      const wetSize = s.contact.w * s.contact.h
      for (let i = 0; i < wetSize; i++) {
        const a = (((i % s.contact.w) + 0.5) * 48) / s.contact.w - 24,
          b = ((Math.floor(i / s.contact.w) + 0.5) * 18) / s.contact.h - 12
        if (Math.abs(a - x) > 3.5 || Math.abs(b - z) > 4) continue
        const k = 2 * (2 * wetSize + i)
        if (s.contact.dose[k] > 0.25) wet++
        if (s.contact.dose[k + 1] > 0.25) film++
      }
      return {
        grid: [width, height],
        peakMm: peak,
        rmsMm: Math.sqrt(rms / count),
        solid,
        count,
        wet,
        film,
        waterContacts: water.wash.contacts,
        ...w.stats,
        gl: renderer.getContext().getError(),
      }
    }, pose)
    console.log(name, state)
    assert(state.peakMm > 5 && state.rmsMm > 0.4 && state.solid > 0 && state.waterContacts > 0 && state.wet > 0)
    assert.equal(state.gl, 0)
    await grab(name)
    const other = name === 'rocks' ? 'without-wavelets' : 'without-history'
    await page.evaluate(
      ([name, ...pose]) => {
        const { view } = anua
        if (name === 'rocks') view.graphics({ ...anua.graphics, wavelets: 0 })
        else {
          const c = view.swash.contact
          c.bytes.fill(0)
          c.wet.needsUpdate = true
        }
        anua.frame(...pose)
      },
      [name, ...pose],
    )
    await grab(other)
    const difference = await diff(name, other)
    console.log(other, difference)
    assert(difference.changedByMoreThanFive > 300)
    report.frames.push({ name, pose, ...state, other, difference })
  }
  assert.deepEqual(errors, [])
  await writeFile(dir + '/results.json', JSON.stringify(report, null, 2) + '\n')
} finally {
  await browser.close()
}
