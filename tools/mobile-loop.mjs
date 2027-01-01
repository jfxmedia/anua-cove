// Deterministic closed-loop visual/work comparison of the real WebGPU build.
// This is a software-rendered workload test, NOT a phone FPS benchmark.
// CAPTURE=1 only when a visual review was requested. All output stays private.
import assert from 'node:assert/strict'
import { mkdir, stat, writeFile } from 'node:fs/promises'
import { resolve, extname } from 'node:path'
import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { launchGpu } from './browser.mjs'
import { recordSea, seaPair } from './sea-replay.mjs'
import { createHash, randomUUID } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { waterStops, stops } from '../src/island-test.js'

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
const reference = process.env.SEA_REFERENCE
const rockOrder = process.env.ROCK_ORDER === '1'
const deltas = new URL(import.meta.url).searchParams.has('rock-delta')
export const comparison = []
const capture = process.env.CAPTURE === '1'
const parity = process.env.FRAME_PARITY === '1'
assert(!parity || (!capture && !reference), 'Use a separate run for pixel checks')
const msaa = Number(process.env.MSAA || 4)
const spatial = process.env.UPSCALE === 'spatial'
const seaProfile = process.env.SEA_PROFILE || null
assert(seaProfile === null || ['full','foam-tail','foam-caps','bed-light','gradient','single-film','full-film-mask','single-film-mask'].includes(seaProfile))
assert([1,4].includes(msaa))
const feature = process.env.ISLAND_FEATURE || null
const mirrorTrial = process.env.MIRROR_POLICY_TRIAL || null
assert([null,'archive','candidate'].includes(mirrorTrial))
const on = process.env.FEATURE_ON === '1'
assert(feature === null || ['terrainBlocks','inletForecast','motionInputs'].includes(feature), 'Unrecognized runtime feature')
assert(!on || feature, 'Feature without selector')
if (feature === 'motionInputs') assert.equal(msaa, 1, 'Both motion-input profiles require single sample')
const meshOverlay = process.env.MESH === '1'
const particleSim = process.env.PARTICLE_SIM !== '0'
const scale = Number(process.env.SCALE || 100)
const effects = process.env.EFFECTS || 'balanced'
const reflections = process.env.REFLECTIONS || 'adaptive'
assert([100,90,85,80,75,67,50].includes(scale), 'Use a supported fixed scale')
assert(['full','balanced','economy'].includes(effects), 'Use a fixed effects tier')
assert(['standard','adaptive'].includes(reflections), 'Use a fixed reflection policy')
const samples = Number(process.env.FRAMES || 3)
assert(Number.isInteger(samples) && samples >= 2 && samples <= 20)
assert(width > 0 && height > 0 && dpr > 0)
// Stable scenes exercise different hot passes. Each first frame is uncounted
// after a camera cut, avoiding cold work in the quiet/moving comparison.
const legacyPoses = [
  ['cove', -5.83, 2.27, -0.888, -0.292, 2.22],
  ['beach', -0.52, 2.38, -0.53, -0.27, 3.2],
  ['shallows', -1.06, -5.03, 0, -0.48, 5],
  ['brush', -0.7, 20.66, 3.04, -0.46, 7],
  ['boulder', 5.82, 1.75, 1.25, -0.23, 9],
  ['lookback', -1.06, -5.6, Math.PI + 0.24, 0.13, 11],
]
// Coordinates come from the game's real island benchmark. These are fixed
// render samples, not a replay of every physics input in an eight-second walk.
const islandPoses = ['Foam lip','Clear shallows','Rock runoff','East pools','Jungle sprint','Summit','Dive','Cove first'].map((name,i) => {
  const pose = [...waterStops, ...stops].find(([n]) => n === name)[1]
  return [name.toLowerCase().replaceAll(' ', '-'), ...pose.slice(0,4), 2.22 + i]
})
const poses = process.env.ISLAND_GATES === '1' ? islandPoses : legacyPoses
const requested = process.env.SCENES?.split(',') || poses.map(p => p[0])
assert(requested.every(n => poses.some(p => p[0] === n)), 'Unknown scene')
assert(new Set(requested).size === requested.length, 'Duplicate scene')
assert([feature,seaProfile,mirrorTrial,reference].filter(Boolean).length<=1, 'One diagnostic at a time')
const selected = requested.map(n => poses.find(p => p[0] === n))
await mkdir(out, { recursive: true })
await new Promise((ok,fail) => server.on('error',fail).listen(0,'127.0.0.1',ok))
const origin = 'http://127.0.0.1:' + server.address().port

// Offline only. Copy the *same* canvas texture immediately after its last
// draw, before yielding to presentation. Never store images, padded rows,
// or timings from this instrumented pass in a performance report.
function frameDigestProbe(deltas) {
  const configure = GPUCanvasContext.prototype.configure
  GPUCanvasContext.prototype.configure = function (config) {
    const { device, format } = config
    const usage = (config.usage ?? GPUTextureUsage.RENDER_ATTACHMENT) | GPUTextureUsage.COPY_SRC
    configure.call(this, { ...config, usage })
    window.frameDigest = async () => {
      if (!['bgra8unorm','rgba8unorm'].includes(format)) throw Error('Expected a four-byte display format')
      const texture = this.getCurrentTexture()
      const { width, height } = texture
      const pitch = Math.ceil(width * 4 / 256) * 256
      const read = device.createBuffer({ size: pitch * height, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })
      try {
        const encoder = device.createCommandEncoder()
        encoder.copyTextureToBuffer({ texture }, { buffer: read, bytesPerRow: pitch }, [width, height])
        device.queue.submit([encoder.finish()])
        await read.mapAsync(GPUMapMode.READ)
        const padded = new Uint8Array(read.getMappedRange())
        const pixels = new Uint8Array(width * height * 4)
        for (let y = 0; y < height; y++)
          pixels.set(padded.subarray(y * pitch, y * pitch + width * 4), y * width * 4)
        if (deltas) window.deltaPixels = pixels
        const words = new Uint32Array(pixels.buffer)
        if (words.every(v => v === words[0])) throw Error('Uniform or unrendered frame')
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', pixels))
        return { width, height, format, hash: Array.from(digest, v => v.toString(16).padStart(2,'0')).join('') }
      } finally { read.destroy() }
    }
  }
}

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
  if (GPUDevice.prototype.createRenderPipelineAsync)
    measure(GPUDevice, 'createRenderPipelineAsync', () => add('pipelinesAllocated'))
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
    const edge = f.startsWith('astc-8x8') ? 8 : 4
    const block = f.startsWith('bc7') || f.startsWith('astc-4x4') || edge === 8 ? 16 : f.startsWith('etc2-rgb8') ? 8 : 0
    const bytes = block ? Math.ceil(w / edge) * Math.ceil(h / edge) * n * block : w * h * n * ({ rgba32float: 16, r8unorm: 1, rg8unorm: 2, rgba16float: 8 }[f] || 4)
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
  // Software adapters can warm shaders/assets at smaller dimensions before
  // measuring the exact target size. The resize happens before any compared
  // image and preserves the same pose/solver.
  const warmViewport = width * height * dpr * dpr > 600000 ? { width:288,height:432 } : {width,height}
  const page = await browser.newPage({ viewport: warmViewport, deviceScaleFactor: dpr, isMobile: true, hasTouch: true })
  page.setDefaultTimeout(process.env.CLIP_PI === '1' ? 540000 : 240000)
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)) })
  await page.addInitScript(instrument)
  if (parity) await page.addInitScript(frameDigestProbe, deltas)
  if (reference) await page.addInitScript(recordSea)
  await page.route('**/*', async r => {
    const url = new URL(r.request().url())
    if (url.protocol === 'blob:' && url.origin === origin) return r.continue()
    const path = resolve(root, '.' + url.pathname + (url.pathname.endsWith('/') ? 'index.html' : ''))
    if (url.origin !== origin || !path.startsWith(root + '/') || url.pathname.startsWith('/api/')) {
      errors.push('Unexpected request ' + url.pathname)
      return r.abort()
    }
    requests.add(path)
    await r.continue()
  })
  const started = performance.now()
  await page.goto(origin + '/gpu/?verify&stats=0&hour=12' + (msaa===1?'&msaa=1':'') + (spatial?'&upscale=spatial':'') + (seaProfile?'&seaProfile='+seaProfile:'') + (on?'&'+feature+'=1':'') + (rockOrder?'&rockIndexOrder=1':''))
  await page.waitForFunction(() => document.body.dataset.ready === 'true')
  const startupMs = performance.now() - started
  assert.deepEqual(errors, [])
  await page.addStyleTag({ content: '#hud{display:none!important}' })
  // Pin visual debug layers to the same settings in both builds.
  await page.evaluate(({ mesh, particleSim, scale, effects, reflections }) => {
    for (const [id, value] of Object.entries({ renderScale:String(scale), effectScale:effects, reflections })) {
      const input = document.getElementById(id)
      if (input.value !== value) {
        input.value = value
        input.dispatchEvent(new Event('change'))
      }
    }
    for (const [id, on] of Object.entries({ waterSurface:true, waterMesh:mesh, waterParticles:false, waterParticleEffects:particleSim })) {
      const input = document.getElementById(id)
      if (input.checked !== on) input.click()
    }
  }, { mesh:meshOverlay, particleSim, scale, effects, reflections })
  if (warmViewport.width !== width || warmViewport.height !== height) await page.setViewportSize({width,height})
  // Resize events arrive asynchronously on mobile emulation. Await the
  // actual drawing buffer rather than recording stale warmup dimensions.
  await page.waitForFunction(({width,height}) => {
    const canvas = anua.renderer.domElement, dpr = devicePixelRatio
    const limit = anua.renderer.capabilities.maxTextureSize
    const fit = Math.min(1,limit/(width*dpr),limit/(height*dpr))
    return canvas.width === Math.max(2, Math.round(width*dpr*fit)) &&
      canvas.height === Math.max(2, Math.round(height*dpr*fit))
  }, {width,height})
  const config = await page.evaluate(() => ({
    driver: anua.driver, devicePath: {
      sea: anua.renderer.capabilities.separateSea ? 'separate' : 'array',
      textures: anua.renderer.capabilities.enabledTextures, samplers: anua.renderer.capabilities.enabledSamplers,
      solver: anua.view.swash.kernel ? 'wasm' : 'js', gi: anua.view.indirect.mode === 'on',
      third: !!anua.player.third,
    }, browser: navigator.userAgent, touch: document.body.classList.contains('touch'),
    renderer: anua.renderer.isAnuaGPU, reflections: document.querySelector('#reflections').value,
    effects: document.querySelector('#effectScale').value,
    scale: Number(document.querySelector('#renderScale').value),
    internal: document.querySelector('#internal').textContent,
    effectTargets: anua.view.effects,
    output: [anua.renderer.domElement.width, anua.renderer.domElement.height], samples: anua.view.samples, spatial: anua.view.spatialUpscale, seaProfile: anua.view.seaProfile ?? null,
    layers: Object.fromEntries(['waterSurface','waterMesh','waterParticles','waterParticleEffects'].map(id=>[id,document.getElementById(id).checked])),
    initial: { ...counts }, timingAvailable: !!(window.auditTimer = anua.renderer.timing()),
  }))
  assert(config.touch && config.renderer && config.effects === effects && config.reflections === reflections && config.scale === scale)
  assert.deepEqual(config.layers, { waterSurface:true, waterMesh:meshOverlay, waterParticles:false, waterParticleEffects:particleSim })
  // Stable fingerprint of this route's compiled entry and complete shader
  // catalog (including diagnostics not loaded by the default path).
  const entry = resolve(root, 'gpu')
  const hash = createHash('sha256')
  for (const name of (await readdir(entry)).filter(n => /\.(html|js|json)$/.test(n)).sort())
    hash.update(name).update('\0').update(await readFile(resolve(entry, name)))
  config.entryHash = hash.digest('hex')
  config.protocol = 'fixed-water-island/1'
  config.source = 'software-webgpu-workload'
  config.runId = randomUUID()
  config.startTime = performance.timeOrigin
  if (mirrorTrial) {
    const readback = await page.evaluate(()=>({mobile:anua.view.phoneEffects, policy:anua.view.mirrorCasterPolicy ?? null}))
    assert(readback.mobile === true && config.effects === 'balanced' && config.reflections === 'adaptive', 'Mirror policy needs handheld Balanced/Adaptive')
    config.mirrorPolicy = readback.policy
    assert.equal(config.mirrorPolicy,mirrorTrial==='candidate'?'shadow-swept-v1':null, 'Expected archived v0.198 (unreported) versus active shadow-swept-v1 policy')
  }
  config.feature = feature
  config.featureEnabled = on
  config.startupMs = startupMs
  config.warmViewport = warmViewport
  assert.equal(config.samples || 1, msaa, 'Requested render sample count not active')
  assert.equal(!!config.spatial, spatial, 'Requested spatial reconstruction mode not active')
  assert.equal(config.seaProfile, seaProfile, 'Requested sea diagnostic not active')
  config.diagnosticFiles = [...requests].filter(p => /island-diag-.*\.json$/.test(p)).length
  assert.equal(config.diagnosticFiles, seaProfile && seaProfile !== 'full' ? 1 : 0)
  config.startupFiles = requests.size
  config.fileBytes = (await Promise.all([...requests].map(p => stat(p)))).reduce((sum, s) => sum + s.size, 0)
  config.scenes = requested
  config.framesPerScene = samples
  config.dpr = dpr
  if (reference) {
    const pair = await seaPair(resolve(reference), root, config.devicePath.sea === 'separate')
    config.protocol = 'frozen-sea/1'
    config.shaders = pair.shaders
    // The caustics projector resizes on the first render after warm-up.
    // Report the active targets with each frozen draw, never a stale size.
    delete config.effectTargets
    await page.evaluate(pair => window.setupSeaReplay(pair), pair)
  }
  console.log('configuration', JSON.stringify(config))
  let frameIndex = 0, rockIndexDraws = 0
  for (const [name, x, z, yaw, pitch, t] of selected) {
    for (let frame = 0; frame < samples; frame++) {
      const input = { x: x - Math.sin(yaw) * frame * (name==='cove'?0:0.035), z: z - Math.cos(yaw) * frame * (name==='cove'?0:0.035), yaw: yaw + frame * (name==='cove'?0:0.008), pitch, t: t + 0.04 * frame, hour: 12, frameIndex: frameIndex++ }
      const work = await page.evaluate(async ({ x, z, yaw, pitch, t, hour, frameIndex }) => {
        await anua.renderer.settle()
        window.counts = {}
        const { view, renderer } = anua, original = view.render, workload = []
        const start = performance.now()
        view.render = (p, s, h, pebble) => original(p, s, h, pebble, {
          tickStart: start, workload, elapsed: frameIndex * 0.5 + 0.5, gpu: window.auditTimer, island: true,
        })
        try { anua.frame(x, z, yaw, pitch, t, hour) } finally { view.render = original }
        const submittedMs = performance.now() - start
        const proof = window.frameDigest?.()
        await renderer.settle()
        const completedMs = performance.now() - start
        const row = workload[0]
        row.rockIndexDraws = renderer.info.render.rockIndexDraws ?? 0
        if (proof) return { output:[renderer.domElement.width,renderer.domElement.height],
          internal:document.querySelector('#internal').textContent, digest:await proof, rockIndexDraws:row.rockIndexDraws,
          draws:row.draws, triangles:row.triangles, passWork:row.passWork, renderPasses:counts.renderPasses }
        // Mapping is asynchronous. Do not imply a timestamp when unsupported.
        if (row.gpu) for (let j = 0; j < 100 && row.gpu.exposure === undefined; j++) await new Promise(r => setTimeout(r, 10))
        return { ...row, submittedMs, completedMs, output:[renderer.domElement.width,renderer.domElement.height], internal:document.querySelector('#internal').textContent, effectTargets:view.effects, leaves: view.brush.active.size, ...counts }
      }, input)
      assert.deepEqual(errors, [])
      assert.deepEqual(work.output, config.output)
      assert.equal(work.internal, config.internal)
      assert(work.draws > 0 && work.triangles > 0 && work.renderPasses > 0)
      rockIndexDraws += work.rockIndexDraws
      if (!rockOrder) assert.equal(work.rockIndexDraws, 0, 'Unexpected alternate rock draws')
      if (parity) {
        assert.deepEqual([work.digest.width,work.digest.height], config.output)
        if (deltas) {
          const { width, height, format } = work.digest
          assert(width * height * 4 * samples * selected.length <= 224 * 1024 ** 2, 'Reduce scenes or frames for in-memory comparison')
          const pixels = Buffer.from(await page.evaluate(() => window.deltaPixels.toBase64()), 'base64')
          assert.equal(createHash('sha256').update(pixels).digest('hex'), work.digest.hash)
          const { entryHash, devicePath, driver, samples:msaa, layers, spatial, browser } = config
          comparison.push({ key:{ name, frame, input, width, height, format, entryHash, devicePath, driver,
            msaa, layers, spatial, browser, scale, effects, reflections, internal:work.internal,
            draws:work.draws, triangles:work.triangles }, pixels })
        }
        results.push({ name, frame, input, ...work })
        console.log('Frame proof', name, frame, work.digest.hash, work.triangles)
        continue
      }
      // Read after the measured queue settles so diagnostics don't become
      // part of the workload being tested. Never assume the query was honored.
      let effective
      if (feature || seaProfile === 'single-film') {
        effective = await page.evaluate(({ feature, singleFilm }) => {
          const view = anua.view
          if (singleFilm) {
            let active = false
            view.water.waterScene.traverse(n => { if (n.material?.defines?.SEA_PROFILE_SINGLE_FILM === 1) active = true })
            return {active:active && view.seaProfile === 'single-film' && view.phoneEffects === true}
          }
          if (feature === 'terrainBlocks') return {active:view.terrainBlocks === true}
          if (feature === 'motionInputs') return {
            active:!!view.motion?.fieldView, temporal:!!view.temporal,
          }
          const stats = view.swash.inletForecast?.stats
          return {active:!!stats, ...(stats && {poolHits:stats.poolHits,sandHits:stats.sandHits,misses:stats.misses,replies:stats.replies,circuitOpen:stats.circuitOpen})}
        },{feature,singleFilm:seaProfile==='single-film'})
        assert.equal(effective.active, seaProfile === 'single-film' || on, 'Candidate path inactive or unexpectedly enabled: '+(feature ?? seaProfile))
        if (feature === 'motionInputs') assert.equal(effective.temporal, false, 'Motion input diagnostic is not temporal reconstruction')
      }
      if (reference && frame > 0) {
        const sea = await page.evaluate(() => window.replaySea())
        assert.deepEqual(errors, [])
        console.log('Frozen sea', name, frame, JSON.stringify(sea))
        results.push({ name, frame, input, effectTargets: work.effectTargets, sea })
      }
      if (!reference) results.push({ name, frame, input, ...work, ...(effective && {effective}) })
      if (capture && frame > 0) await page.screenshot({ path: resolve(out, `${name}-${frame}.png`) })
      console.log(name, frame, 'draws', work.draws, 'triangles', work.triangles, 'render passes', work.renderPasses, 'submit ms', work.submittedMs.toFixed(2), 'software completion ms', work.completedMs.toFixed(2))
    }
  }
  await page.evaluate(() => window.auditTimer?.dispose())
  if (rockOrder) assert(rockIndexDraws > 0, 'Rock index trial inactive; check build and scenes')
  config.rockIndexDraws = rockIndexDraws
  console.log('Alternate rock draws:', rockIndexDraws)
  config.endTime = Date.now()
  // Frozen replays deliberately add GPU work between frames. Keep them
  // out of the complete-frame comparator and device workload gates.
  if (parity) {
    config.protocol = 'frame-parity/1'
    delete config.startupMs
    assert(new Set(results.map(r => r.digest.hash)).size > 1, 'Every frame is identical')
  }
  await writeFile(resolve(out, parity ? 'parity.json' : reference ? 'sea.json' : 'work.json'), JSON.stringify({ config, results }, null, 2))
  if (parity && process.env.PARITY_BASE) {
    const prior = JSON.parse(await readFile(resolve(process.env.PARITY_BASE, 'parity.json'), 'utf8'))
    for (const key of ['protocol','driver','devicePath','output','scale','samples','effects','reflections','layers','scenes','framesPerScene'])
      assert.deepEqual(config[key], prior.config[key], 'Different ' + key)
    assert.equal(results.length, prior.results.length)
    let before = 0, after = 0
    for (const [i, row] of results.entries()) {
      const old = prior.results[i]
      assert.deepEqual(row.input, old.input)
      assert.deepEqual(row.digest, old.digest, 'Display changed at ' + row.name + ' ' + row.frame)
      before += old.triangles
      after += row.triangles
    }
    console.log('FRAME_PARITY_PASS', results.length, 'matched frames. Total submitted triangles:', before, 'to', after)
  }
  if (reference) assert(results.every(r => !r.sea.changed), 'Sea composite changed')
} finally {
  await browser.close()
  await new Promise(ok => server.close(ok))
}
