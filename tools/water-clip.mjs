// Record the local WebGPU game at fixed simulation times. Slow GPU frames
// take longer to capture but never change playback speed or skip a crest.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { compareClips } from './compare-clips.mjs'
import { launchGpu } from './browser.mjs'

const beach = [-3.53, 0.48, -0.52, -1.27, -0.27]
const shots = new Map([
  // [x, eye elevation, z, yaw, pitch], first simulation step, first frame, duration
  ['strike', [[-9.28, 1.72, -0.85, -0.18, -0.53], 16.05, 16.92, 2.5]],
  ['shelf', [[11.58, 1.91, -0.52, -0.14, -0.61], 16.4, 18.12, 2]],
  // Follow one stone through run-up, reversal and the following wave.
  ['peel', [[-4.54, 0.69, -0.575, -0.65, -0.96], 1.3, 3.17, 7]],
  ['pebble', [[-4.655, 0.955, -0.425, -0.65, -0.96], 1.3, 3.17, 3]],
  ['runoff', [[-11.83, 1.78633, -1.56, -1.093, -0.745], 16.05, 18.85, 2.5]],
  ['shore', [beach, 1.3, 2.05, 3]],
  ['backwash', [beach, 1.3, 3.55, 3]],
  ['pools', [[11.58, 1.91, -0.52, 0.16, -0.82], 16.4, 18.65, 2.5]],
  ['swash', [[-2.48, 1.8, 0.74, -0.58, -0.68], 1.3, 5.1, 3]],
  ['stream', [[8.24, 1.58, 4.41, 1.57, -1.015], 0, 0.9, 2.5]],
])
const names = process.argv.slice(2)
if (!names.length) names.push('shore')
if (!names.every((name) => shots.has(name)) || new Set(names).size !== names.length) {
  throw Error('Choose distinct shots from ' + [...shots.keys()].join(', '))
}
const pi = process.env.CLIP_PI === '1'
const fps = !pi ? 24 : ['strike', 'shelf'].includes(names[0]) ? 16 : 8
const limit = Number(process.env.CLIP_FRAMES ?? Number.MAX_SAFE_INTEGER)
assert(Number.isSafeInteger(limit) && limit > 0, 'CLIP_FRAMES must be a positive integer')
const viewport = !pi ? { width: 768, height: 432 }
  : ['peel', 'strike', 'shelf'].includes(names[0]) ? { width: 576, height: 324 } : { width: 384, height: 216 }
const origin = 'http://127.0.0.1:' + Number(process.env.PORT || 3000)
const route = '/?verify&start=rollers&stats=0'
const hour = 12
const encoders = execFileSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' })
assert.match(encoders, /\blibx264\b/, 'Install FFmpeg with libx264 for local clips')
const output = process.env.ANUA_OUTPUT || 'captures'
await mkdir(output, { recursive: true })
const dir = await mkdtemp(join(output, 'water-'))
console.log(dir)
const browser = await launchGpu()
try {
  const page = await browser.newPage({ viewport, hasTouch: true, isMobile: true })
  page.setDefaultTimeout(pi ? 540000 : 300000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 300))
  })
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    return url.origin === origin && !url.pathname.startsWith('/api/') ? route.continue() : route.abort()
  })
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      if (!document.body?.dataset.ready) return
      observer.disconnect()
      window.anua.stop()
    })
    observer.observe(document, { attributes: true, subtree: true, attributeFilter: ['data-ready'] })
  })
  const launched = performance.now()
  await page.goto(origin + route)
  await page.waitForFunction(() => document.body.dataset.ready || document.querySelector('#state a'))
  assert.deepEqual(errors, [])
  assert.equal(await page.getAttribute('body', 'data-ready'), 'true', 'The game could not start')
  await page.keyboard.press('m')
  // Verification ignores saved settings. Set layers explicitly through
  // the same inputs as a player and record the effective state.
  const layers = {
    waterSurface: true,
    waterMesh: false,
    waterParticles: false,
    waterParticleEffects: true,
  }
  const settings = await page.evaluate((wanted) => {
    for (const [id, checked] of Object.entries(wanted)) {
      const input = document.getElementById(id)
      if (input.checked !== checked) input.click()
    }
    const layers = Object.fromEntries(
      Object.keys(wanted).map((id) => [id, document.getElementById(id).checked]),
    )
    const ids = [
      'version',
      'resolution',
      'renderScale',
      'effectScale',
      'reflections',
      'driver',
      'textureLimits',
    ]
    const info = Object.fromEntries(
      ids.map((id) => {
        const el = document.getElementById(id)
        return [id, el.value || el.textContent]
      }),
    )
    return { ...info, layers, effects: anua.view.effects }
  }, layers)
  assert.deepEqual(settings.layers, layers)
  if (pi) assert.match(settings.driver, /swiftshader/i)
  console.log(browser.version(), 'Time to settings (ms)', Math.round(performance.now() - launched))
  assert.match(settings.resolution, /WebGPU/)
  console.log(settings)
  await page.keyboard.press('Escape')
  for (const name of names) {
    const [pose, warm, start, seconds] = shots.get(name)
    // Run the overlapping shots with the same water history, including
    // the switch from 30 Hz warm-up to the capture frame rate.
    const lead = name === 'backwash' ? shots.get('shore')[2] : start
    // Piggyback single context frames on one expensive software startup.
    const context = name !== names[0] && process.env.CLIP_CONTEXT === '1'
    const frames = context ? 1 : Math.min(seconds * fps, limit)
    const path = dir + '/' + name
    await mkdir(path)
    await page.keyboard.press('r')
    // Fill the transported foam and wet sand history before the first visible frame.
    await page.evaluate(
      ({ pose, warm, lead, start, fps, hour }) => {
        const { player, view } = anua
        const [x, y, z, yaw, pitch] = pose
        Object.assign(player, { x, y, z, yaw, pitch, heading: yaw, third: false })
        function step(t) {
          view.swash.update(t, hour, player)
          view.water.step(t, player)
        }
        for (let j = 0; warm + j / 30 < lead - 1e-6; j++) step(warm + j / 30)
        for (let j = 0; lead + j / fps < start - 1e-6; j++) step(lead + j / fps)
      },
      { pose, warm, lead, start, fps, hour },
    )
    for (let i = 0; i < frames; i++) {
      const png = await page.evaluate(
        async ({ time, hour }) => {
          const { player, view, renderer } = anua
          view.render(player, time, hour, null)
          const source = renderer.domElement
          const copy = document.createElement('canvas')
          copy.width = source.width
          copy.height = source.height
          copy.getContext('2d').drawImage(source, 0, 0)
          await renderer.settle()
          return copy.toDataURL().split(',')[1]
        },
        { time: start + i / fps, hour },
      )
      assert.deepEqual(errors, [])
      await writeFile(path + '/' + String(i).padStart(4, '0') + '.png', Buffer.from(png, 'base64'))
      if (i % (fps / 2) === 0) console.log(name, i, '/', frames)
    }
    const metadata = { settings, route, pose, hour, warm, lead, start, duration: frames / fps, fps, viewport }
    await writeFile(path + '.json', JSON.stringify(metadata, null, 2))
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-framerate',
      String(fps),
      '-i',
      path + '/%04d.png',
      '-an',
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      '14',
      '-pix_fmt',
      'yuv420p',
      '-vf',
      'scale=out_color_matrix=bt709',
      '-colorspace',
      'bt709',
      '-color_primaries',
      'bt709',
      '-color_trc',
      'bt709',
      '-movflags',
      '+faststart',
      path + '.mp4',
    ])
    console.log(path + '.mp4')
    if (name === names[0] && process.env.CLIP_BEFORE) {
      const file = join(dir, 'comparison.mp4')
      await compareClips(process.env.CLIP_BEFORE, path + '.json', file)
      console.log(file)
    }
  }
} finally {
  await browser.close()
}
