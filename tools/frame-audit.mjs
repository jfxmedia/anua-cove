// Reproducible work and image comparison. No software FPS extrapolation.
import assert from 'node:assert/strict'
import { mkdir, stat, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { launch } from './browser.mjs'

const motion = process.env.MOTION === '1'
const wide = process.env.WIDE === '1'
const full = process.env.FULL === '1'
const root = resolve(process.env.DIST || 'dist')
const out = resolve(process.argv[2] || 'captures/frame-audit')
const origin = 'http://127.0.0.1:38856'
const browser = await launch([
  '--enable-unsafe-webgpu',
  '--use-angle=swiftshader',
  '--enable-features=Vulkan',
  '--use-vulkan=swiftshader',
])
// Count submitted bytes at the API boundary, not driver copies or DRAM traffic.
function instrument() {
  window.counts = {}
  function measure(cls, method, count) {
    const original = cls.prototype[method]
    cls.prototype[method] = function (...args) {
      count(...args)
      return original.apply(this, args)
    }
  }
  function add(key, n) {
    counts[key] = (counts[key] || 0) + n
  }
  if (window.GPUQueue) {
    measure(GPUComputePassEncoder, 'dispatchWorkgroups', () => add('dispatches', 1))
    measure(GPUQueue, 'writeBuffer', (buffer, offset, data, start = 0, size) => {
      const bytes = (size ?? (data.length ?? data.byteLength) - start) * (data.BYTES_PER_ELEMENT || 1)
      add('writes', 1)
      add(buffer.usage & GPUBufferUsage.VERTEX ? 'vertex' : 'otherBuffers', bytes)
      if (buffer.label === 'Instance masks') add('maskBytes', bytes)
      if (buffer.label === 'Static instances') add('instanceSourceBytes', bytes)
      // v0.053 used unlabeled storage buffers for the same three-word spans.
      const legacySpans =
        !buffer.label &&
        buffer.usage === (GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST) &&
        data instanceof Uint32Array &&
        size % 3 === 0
      if (buffer.label === 'Tile spans' || legacySpans) {
        add('spanBytes', bytes)
        // Each descriptor contains a source, destination and index count.
        for (let i = start + 2; i < start + size; i += 3) add('packedIndices', data[i])
      }
    })
    measure(GPUQueue, 'writeTexture', ({ texture }, data, layout, size) => {
      const [w, h, n = 1] = size
      add('texture', w * h * n * ({ rgba32float: 16, r8unorm: 1, rg8unorm: 2 }[texture.format] || 4))
      if (texture.format === 'rgba32float' && texture.width === 256) add('rotations', w * h * n * 16)
    })
    measure(GPUQueue, 'submit', () => add('submits', 1))
  }
  measure(WebGL2RenderingContext, 'bufferSubData', (target, offset, data, start = 0, count) => {
    if (target === 34962) add('vertex', (count || data.length - start) * data.BYTES_PER_ELEMENT)
  })
  measure(
    WebGL2RenderingContext,
    'texSubImage3D',
    (target, level, x, y, z, w, h, n, format, type, data) => {
      if (ArrayBuffer.isView(data)) add('arrayTextures', data.byteLength)
    },
  )
  new MutationObserver(() => {
    if (document.body?.dataset.ready) window.anua.stop()
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-ready'] })
}
async function run(route) {
  const dir = resolve(out, route)
  await mkdir(dir, { recursive: true })
  const page = await browser.newPage({
    viewport: wide ? { width: 560, height: 315 } : { width: 288, height: 432 },
    isMobile: true,
    hasTouch: true,
  })
  page.setDefaultTimeout(240000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 180))
  })
  await page.addInitScript(instrument)
  const requests = new Set()
  await page.route('**/*', (r) => {
    const url = new URL(r.request().url())
    const path = resolve(root, '.' + url.pathname + (url.pathname.endsWith('/') ? 'index.html' : ''))
    if (url.origin !== origin || !path.startsWith(root + '/') || url.pathname.startsWith('/api/'))
      return r.abort()
    requests.add(path)
    return r.fulfill({ path })
  })
  await page.goto(origin + '/' + route + '/?verify&hour=9.7')
  await page.waitForFunction(() => document.body.dataset.ready || document.querySelector('#state a'))
  assert.deepEqual(errors, [])
  await page.addStyleTag({ content: '#hud{display:none!important}' })
  if (full) {
    await page.evaluate(() => {
      const select = document.querySelector('#effectScale')
      select.value = 'full'
      select.dispatchEvent(new Event('change'))
    })
  }
  const results = []
  const config = await page.evaluate(() => ({
    api: document.querySelector('#resolution').textContent,
    driver: anua.driver,
    touch: document.body.classList.contains('touch'),
    reflections: document.querySelector('#reflections')?.value,
    effects: document.querySelector('#effectScale')?.value,
    initial: counts,
  }))
  config.startupFiles = requests.size
  const sizes = await Promise.all([...requests].map((path) => stat(path)))
  config.fileBytes = sizes.reduce((sum, s) => sum + s.size, 0)
  console.log(route, config)
  assert(config.touch)
  if (full) assert.equal(config.effects, 'full')
  if (config.reflections) assert.equal(config.reflections, 'adaptive')
  assert.match(config.api, route === 'gpu' ? /WebGPU/ : /WebGL 2/)
  // Motion samples start after a cut. Move 7 cm over the next 40 ms or
  // pan rapidly to check that history is rejected when it would be stale.
  const poses = motion
    ? [
        ['brush', -0.7, 20.66, 3.04, -0.46, 2],
        ['boulder', 5.82, 1.75, 1.25, -0.23, 4],
        ['back', -1.06, -5.6, Math.PI + 0.24, 0.13, 6],
        ['turn', -1.06, -5.6, Math.PI + 0.24, 0.13, 8],
      ]
    : [
        ['trail', -0.45, 19.35, -0.027, -0.146, 2],
        ['beach', -0.52, 2.38, -0.53, -0.27, 3.2],
        ['boulder', 5.82, 1.75, 1.25, -0.23, 4],
        ['shallows', -1.06, -5.03, 0, -0.48, 5],
        ['back', -1.06, -5.6, Math.PI + 0.24, 0.13, 6],
      ]
  for (const [name, x, z, yaw, pitch, t] of poses) {
    for (let frame = 0; frame < 3; frame++) {
      const movement = motion ? frame : 0
      const stats = await page.evaluate(
        async ({ frame, x, z, yaw, pitch, t }) => {
          window.counts = {}
          const { view, player, renderer } = anua
          const original = view.render,
            workload = []
          view.render = (p, s, h, pebble) =>
            original(p, s, h, pebble, { tickStart: performance.now(), workload })
          try {
            anua.frame(x, z, yaw, pitch, t + 0.04 * frame, 9.7)
          } finally {
            view.render = original
          }
          if (renderer.isAnuaGPU) await renderer.settle()
          else assertGL(renderer.getContext())
          function assertGL(gl) {
            if (gl.getError() !== 0) throw Error('WebGL error')
          }
          const { draws, triangles, mirror, shoreUpdated } = workload[0]
          return { draws, triangles, mirror, shoreUpdated, leaves: view.brush.active.size, ...counts }
        },
        {
          frame,
          z: z - Math.cos(yaw) * movement * 0.07,
          yaw: yaw + movement * (name === 'turn' ? 0.155 : 0.016),
          pitch,
          t,
          x: x - Math.sin(yaw) * movement * 0.07,
        },
      )
      assert.deepEqual(errors, [])
      if (frame > 0) {
        if (name === 'brush') {
          assert(stats.leaves > 0 && stats.rotations > 0)
          if (config.reflections) assert(stats.rotations < 1024 * 1024)
        }
        assert.equal(stats.shoreUpdated, frame === 2)
        assert.equal(stats.mirror, !config.reflections || frame === 1 || name === 'turn')
      }
      results.push({ name, frame, ...stats })
      if (frame > 0) await page.screenshot({ path: resolve(dir, name + frame + '.png') })
      console.log(
        route,
        name,
        frame,
        stats.triangles,
        stats.mirror,
        stats.vertex,
        stats.texture || stats.arrayTextures,
      )
    }
  }
  await writeFile(resolve(dir, 'work.json'), JSON.stringify({ config, results }, null, 2))
  await page.close()
}
try {
  for (const route of motion ? ['gpu'] : ['water', 'gpu']) await run(route)
} finally {
  await browser.close()
}
