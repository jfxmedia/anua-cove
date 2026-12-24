// Deterministic closed-loop visual/work comparison of the real WebGPU build.
// This is a software-rendered workload test, NOT a phone FPS benchmark.
// CAPTURE=1 only when a visual review was requested. All output stays private.
import assert from 'node:assert/strict'
import { mkdir, stat, writeFile } from 'node:fs/promises'
import { resolve, extname } from 'node:path'
import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { launchGpu } from './browser.mjs'

const root = resolve(process.env.DIST || 'dist')
const out = resolve(process.argv[2] || 'captures/mobile-loop')
const types = { '.html':'text/html', '.js':'text/javascript', '.json':'application/json', '.css':'text/css', '.ogg':'audio/ogg', '.ktx2':'image/ktx2', '.wasm':'application/wasm', '.webp':'image/webp', '.glb':'model/gltf-binary', '.png':'image/png', '.svg':'image/svg+xml', '.webmanifest':'application/manifest+json', '.txt':'text/plain' }
// Stream from a loopback server instead of transferring each large GLB,
// texture and shader through the Playwright interception protocol.
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1')
    const path = resolve(root, '.' + decodeURIComponent(url.pathname) + (url.pathname.endsWith('/') ? 'index.html' : ''))
    const type = types[extname(path)]
    if (!path.startsWith(root + '/') || !type || !['GET','HEAD'].includes(req.method)) throw Error('not found')
    const info = await stat(path)
    if (!info.isFile()) throw Error('not a file')
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': info.size, 'Cache-Control':'private, no-cache' })
    if (req.method === 'HEAD') res.end()
    else createReadStream(path).on('error', () => res.destroy()).pipe(res)
  } catch { res.writeHead(404).end() }
})
const width = Number(process.env.VIEW_WIDTH || 288)
const height = Number(process.env.VIEW_HEIGHT || 560)
const dpr = Number(process.env.DPR || 1)
const capture = process.env.CAPTURE === '1'
const meshOverlay = process.env.MESH === '1'
const samples = Number(process.env.FRAMES || 3)
assert(Number.isInteger(samples) && samples >= 2 && samples <= 20)
assert(width > 0 && height > 0 && dpr > 0)
// Stable scenes exercise different hot passes. Each first frame is uncounted
// after a camera cut, avoiding cold work in the quiet/moving comparison.
const poses = [
  ['beach', -0.52, 2.38, -0.53, -0.27, 3.2],
  ['shallows', -1.06, -5.03, 0, -0.48, 5],
  ['brush', -0.7, 20.66, 3.04, -0.46, 7],
  ['boulder', 5.82, 1.75, 1.25, -0.23, 9],
  ['lookback', -1.06, -5.6, Math.PI + 0.24, 0.13, 11],
]
const requested = process.env.SCENES?.split(',') || poses.map(p => p[0])
assert(requested.every(n => poses.some(p => p[0] === n)), 'Unknown scene')
const selected = requested.map(n => poses.find(p => p[0] === n))
await mkdir(out, { recursive: true })
await new Promise((ok,fail) => server.on('error',fail).listen(0,'127.0.0.1',ok))
const origin = 'http://127.0.0.1:' + server.address().port

function instrument() {
  window.counts = {}
  const add = (key, n = 1) => { window.counts[key] = (window.counts[key] || 0) + n }
  function measure(cls, method, count) {
    const original = cls.prototype[method]
    cls.prototype[method] = function (...args) {
      count(...args)
      return original.apply(this, args)
    }
  }
  measure(GPUCommandEncoder, 'beginRenderPass', () => add('renderPasses'))
  measure(GPUCommandEncoder, 'beginComputePass', () => add('computePasses'))
  measure(GPUComputePassEncoder, 'dispatchWorkgroups', () => add('dispatches'))
  measure(GPUQueue, 'submit', () => add('submits'))
  measure(GPUDevice, 'createTexture', () => add('texturesAllocated'))
  measure(GPUDevice, 'createBuffer', () => add('buffersAllocated'))
  measure(GPUDevice, 'createRenderPipeline', () => add('pipelinesAllocated'))
  measure(GPUDevice, 'createBindGroup', () => add('bindGroupsAllocated'))
  measure(GPUQueue, 'writeBuffer', (buffer, offset, data, start = 0, size) => {
    const bytes = (size ?? (data.length ?? data.byteLength) - start) * (data.BYTES_PER_ELEMENT || 1)
    add('bufferWrites')
    add(buffer.usage & GPUBufferUsage.VERTEX ? 'vertexBytes' : 'otherBufferBytes', bytes)
  })
  measure(GPUQueue, 'writeTexture', ({ texture }, data, layout, size) => {
    // Actual queue payload for uncompressed fields. Count compressed physical
    // block extents separately; no claim about driver copies or GPU residency.
    const [w, h, n = 1] = Array.isArray(size) ? size : [size.width, size.height ?? 1, size.depthOrArrayLayers ?? 1]
    const f = texture.format
    const block = f.startsWith('bc7') ? 16 : f.startsWith('etc2-rgb8') ? 8 : 0
    const bytes = block ? Math.ceil(w / 4) * Math.ceil(h / 4) * n * block : w * h * n * ({ rgba32float: 16, r8unorm: 1, rg8unorm: 2, rgba16float: 8 }[f] || 4)
    add('textureWrites')
    add('textureBytes', bytes)
  })
  const observer = new MutationObserver(() => {
    if (document.body?.dataset.ready === 'true') { window.anua.stop(); observer.disconnect() }
  })
  observer.observe(document, { subtree: true, attributes: true, attributeFilter: ['data-ready'] })
}

let browser
try { browser = await launchGpu() } catch (error) { server.close(); throw error }
const results = [], errors = [], requests = new Set()
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: dpr, isMobile: true, hasTouch: true })
  page.setDefaultTimeout(240000)
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)) })
  await page.addInitScript(instrument)
  await page.route('**/*', async r => {
    const url = new URL(r.request().url())
    const path = resolve(root, '.' + url.pathname + (url.pathname.endsWith('/') ? 'index.html' : ''))
    if (url.origin !== origin || !path.startsWith(root + '/') || url.pathname.startsWith('/api/')) {
      errors.push('Unexpected request ' + url.pathname)
      return r.abort()
    }
    requests.add(path)
    await r.continue()
  })
  const started = performance.now()
  await page.goto(origin + '/gpu/?verify&stats=0&hour=12')
  await page.waitForFunction(() => document.body.dataset.ready === 'true')
  const startupMs = performance.now() - started
  assert.deepEqual(errors, [])
  await page.addStyleTag({ content: '#hud{display:none!important}' })
  // Pin visual debug layers to the same settings in both builds.
  await page.evaluate(mesh => {
    for (const [id, on] of Object.entries({ waterSurface:true, waterMesh:mesh, waterParticles:false, waterParticleEffects:true })) {
      const input = document.getElementById(id)
      if (input.checked !== on) input.click()
    }
  }, meshOverlay)
  const config = await page.evaluate(() => ({
    driver: anua.driver, browser: navigator.userAgent, touch: document.body.classList.contains('touch'),
    renderer: anua.renderer.isAnuaGPU, reflections: document.querySelector('#reflections').value,
    effects: document.querySelector('#effectScale').value,
    output: [anua.renderer.domElement.width, anua.renderer.domElement.height], samples: anua.view.samples,
    layers: Object.fromEntries(['waterSurface','waterMesh','waterParticles','waterParticleEffects'].map(id=>[id,document.getElementById(id).checked])),
    initial: { ...counts }, timingAvailable: !!(window.auditTimer = anua.renderer.timing()),
  }))
  assert(config.touch && config.renderer && config.effects === 'balanced' && config.reflections === 'adaptive')
  assert.deepEqual(config.layers, { waterSurface:true, waterMesh:meshOverlay, waterParticles:false, waterParticleEffects:true })
  config.startupMs = startupMs
  config.startupFiles = requests.size
  config.fileBytes = (await Promise.all([...requests].map(p => stat(p)))).reduce((sum, s) => sum + s.size, 0)
  config.scenes = requested
  config.framesPerScene = samples
  config.dpr = dpr
  console.log('configuration', JSON.stringify(config))
  let frameIndex = 0
  for (const [name, x, z, yaw, pitch, t] of selected) {
    for (let frame = 0; frame < samples; frame++) {
      const work = await page.evaluate(async ({ x, z, yaw, pitch, t, frameIndex }) => {
        await anua.renderer.settle()
        window.counts = {}
        const { view, renderer } = anua, original = view.render, workload = []
        const start = performance.now()
        view.render = (p, s, h, pebble) => original(p, s, h, pebble, {
          tickStart: start, workload, elapsed: frameIndex * 0.5 + 0.5, gpu: window.auditTimer, island: true,
        })
        try { anua.frame(x, z, yaw, pitch, t, 12) } finally { view.render = original }
        const submittedMs = performance.now() - start
        await renderer.settle()
        const completedMs = performance.now() - start
        const row = workload[0]
        // Mapping is asynchronous. Do not imply a timestamp when unsupported.
        if (row.gpu) for (let j = 0; j < 100 && row.gpu.exposure === undefined; j++) await new Promise(r => setTimeout(r, 10))
        return { ...row, submittedMs, completedMs, leaves: view.brush.active.size, ...counts }
      }, { x: x - Math.sin(yaw) * frame * 0.035, z: z - Math.cos(yaw) * frame * 0.035, yaw: yaw + frame * 0.008, pitch, t: t + 0.04 * frame, frameIndex: frameIndex++ })
      assert.deepEqual(errors, [])
      assert(work.draws > 0 && work.triangles > 0 && work.renderPasses > 0)
      results.push({ name, frame, ...work })
      if (capture && frame > 0) await page.screenshot({ path: resolve(out, `${name}-${frame}.png`) })
      console.log(name, frame, 'draws', work.draws, 'triangles', work.triangles, 'render passes', work.renderPasses, 'submit ms', work.submittedMs.toFixed(2), 'software completion ms', work.completedMs.toFixed(2))
    }
  }
  await page.evaluate(() => window.auditTimer?.dispose())
  await writeFile(resolve(out, 'work.json'), JSON.stringify({ config, results }, null, 2))
} finally {
  await browser.close()
  await new Promise(ok => server.close(ok))
}
