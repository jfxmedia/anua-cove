// Render the production mixer from actual shore, walker and stone events.
// The test advances physics at 20 Hz and suspends rendering after startup.
// Convert each f32 capture with ffmpeg -f f32le -ar 48000 -ac 2 -i walk.f32 walk.mp3
import { launch } from './browser.mjs'
import { build } from 'esbuild'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const root = resolve('dist'),
  out = 'captures/sound'
await mkdir(out, { recursive: true })
const lib = await build({
  stdin: {
    contents: `
    import { runStep } from './src/route.js'
    import { land } from './src/coast.js'
    import { banks, loadBank, soundMixer } from './src/sound-mixer.js'
    import { soundScene } from './src/sound-scene.js'
    window.fields = { runStep, land, banks, loadBank, soundMixer, soundScene }
  `,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
})
const browser = await launch()
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 216 } })
  page.setDefaultTimeout(200000)
  await page.route('**/*', (r) => {
    const url = new URL(r.request().url())
    const f = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname))
    return f.startsWith(root + '/') && url.hostname === '127.0.0.1' ? r.fulfill({ path: f }) : r.abort()
  })
  await page.goto('http://127.0.0.1:3191/?verify&hour=9.7')
  await page.waitForFunction(() => {
    window.anua?.stop()
    return document.body.dataset.ready === 'true'
  })
  await page.addScriptTag({ content: lib.outputFiles[0].text })
  console.log('Chromium', browser.version())
  for (const key of ['walk', 'pool']) {
    const { raw, ...metrics } = await page.evaluate(async (key) => {
      const { player: p, view } = anua,
        sw = view.swash
      const { runStep, land, banks, loadBank, soundMixer, soundScene } = fields
      const pool = key === 'pool'
      const duration = pool ? 12 : 40,
        rate = 48000,
        offset = 1.3
      const ctx = new OfflineAudioContext(2, rate * duration, rate)
      const decoder = new OfflineAudioContext(1, 1, 24000),
        sounds = {}
      for (const key of banks) sounds[key] = await loadBank(decoder, key)
      let now = 0
      const bus = soundMixer(ctx, sounds, () => now)
      const scene = soundScene(view, p, bus, 72111)
      const ticks = [],
        hits = [],
        tickTimes = []
      let peak = 0
      bus.volume(78)
      view.reset()
      p.reset()
      if (pool)
        Object.assign(p, { x: 6.98, z: 15.85, y: land(6.98, 15.85) + 1.62, yaw: 0, pitch: -0.45 })
      p.impact = (x, z, t, amp, b) => {
        view.water.impact(x, z, t, amp, b)
        now = t - offset
        if (b?.kind === 'stone') hits.push(now)
        scene.impact(x, z, t, amp, b)
      }
      p.footfall = (...a) => {
        now = a[4] - offset
        scene.footfall(...a)
      }
      for (let j = 0; j < duration * 20; j++) {
        const t = j / 20,
          ts = t + offset
        if (j) {
          if (pool) {
            if (j === 88) p.drop()
            if (t > 6) p.yaw = Math.PI * Math.min((t - 6) / 2, 1)
            p.move({ forward: t < 2.4 || (t > 8 && t < 10) ? 0.74 : 0, side: 0 }, 0.05, ts)
          } else runStep(p, t - 0.05, t, ts)
        }
        sw.update(ts, 9.7 + t / 900)
        view.water.wavelets.wake.follow(p, ts)
        view.water.wash.step(ts, p, () => {})
        view.camera.position.set(p.x, p.y, p.z)
        now = t
        const scans = scene.stats.scans
        const before = performance.now()
        scene.update(ts, 9.7 + t / 900)
        if (scans !== scene.stats.scans) tickTimes.push(performance.now() - before)
        peak = Math.max(peak, bus.active)
        ticks.push(bus.active)
      }
      bus.volume(0)
      const start = performance.now()
      const audio = await ctx.startRendering()
      const renderMs = performance.now() - start
      const data = new Float32Array(rate * duration * 2)
      for (let ch = 0; ch < 2; ch++) {
        const channel = audio.getChannelData(ch)
        for (let j = 0; j < channel.length; j++) data[j * 2 + ch] = channel[j]
      }
      if (!data.every(Number.isFinite) || !data.some((x) => Math.abs(x) > 0.025)) throw Error('Bad mix')
      const bytes = new Uint8Array(data.buffer)
      let str = ''
      for (let i = 0; i < bytes.length; i += 32768)
        str += String.fromCharCode(...bytes.subarray(i, i + 32768))
      tickTimes.sort((a, b) => a - b)
      return {
        raw: btoa(str),
        hits,
        duration,
        renderMs,
        peakAtSample: peak,
        meanVoices: ticks.reduce((a, b) => a + b) / ticks.length,
        scanMs: tickTimes.reduce((a, b) => a + b) / tickTimes.length,
        p95Ms: tickTimes[Math.floor(tickTimes.length * 0.95)],
        pcmBytes: Object.values(sounds).reduce((s, b) => s + b.length * b.numberOfChannels * 4, 0),
        ...scene.stats,
        ...bus.stats,
        expected: p.wetSteps,
      }
    }, key)
    console.log(key, JSON.stringify(metrics))
    assert.equal(metrics.stones, 1)
    assert.equal(metrics.wet, metrics.expected)
    if (key === 'walk') assert(metrics.slaps && metrics.crests && metrics.steps === 71)
    assert(metrics.peak <= 28)
    await writeFile(out + '/' + key + '.f32', Buffer.from(raw, 'base64'))
    await writeFile(out + '/' + key + '.json', JSON.stringify(metrics, null, 2))
  }
} finally {
  await browser.close()
}
