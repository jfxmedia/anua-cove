// Exercise the actual build, with localhost requests fulfilled from a dist directory.
// WebGL hooks and blocking pixel reads are confined to this offline test.
import { launch } from './browser.mjs'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
const root = resolve(process.env.ARCHIVE || 'dist')
const dir = process.argv[2] || 'captures/turn'
const browser = await launch()
try {
  await mkdir(dir, { recursive: true })
  const desktop = { width: +(process.env.W || 360), height: +(process.env.H || 204) }
  const touch = !!process.env.TOUCH
  const page = await browser.newPage({
    viewport: desktop,
    isMobile: touch,
    hasTouch: touch,
    deviceScaleFactor: 1,
  })
  page.setDefaultTimeout(200000)
  const errors = [],
    requests = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.message.slice(-350))
  })
  page.on('console', (m) => {
    if (m.type() === 'error' || /INVALID_|feedback loop/i.test(m.text())) {
      errors.push(m.text().slice(-500))
      console.log(errors.at(-1))
    }
  })
  await page.route('**/*', (route) => {
    const { pathname } = new URL(route.request().url())
    const path = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname))
    requests.push(pathname)
    return path.startsWith(root + '/') ? route.fulfill({ path }) : route.abort()
  })
  await page.addInitScript(() => {
    // Freeze only the island's solar clock. The frame timers stay live.
    Date.now = () => 1737000000000
    const proto = WebGL2RenderingContext.prototype
    const seen = new WeakSet(),
      shaderName = new WeakMap(),
      attached = new WeakMap()
    let current = null,
      stats
    window.glCapture = () => {
      const last = stats
      stats = {
        links: 0,
        firstDraws: [],
        textures: 0,
        images: [],
        mipmaps: 0,
        buffers: 0,
        bufferBytes: 0,
        vaos: 0,
      }
      return last
    }
    glCapture()
    for (const key of [
      'linkProgram',
      'attachShader',
      'shaderSource',
      'useProgram',
      'texStorage2D',
      'texStorage3D',
      'texImage2D',
      'texSubImage2D',
      'generateMipmap',
      'bufferData',
      'createVertexArray',
      'drawArrays',
      'drawElements',
      'drawArraysInstanced',
      'drawElementsInstanced',
    ]) {
      const orig = proto[key]
      proto[key] = function (...a) {
        if (key === 'shaderSource')
          shaderName.set(
            a[0],
            a[1].match(/#define SHADER_NAME ([^\n]*)/)?.[1] ||
              (a[1].includes('vec2 local;') ? 'impressions' : a[1].slice(-85)),
          )
        if (key === 'attachShader') attached.set(a[0], shaderName.get(a[1]))
        if (key === 'linkProgram') stats.links++
        if (key === 'useProgram') current = a[0]
        if (key.startsWith('draw') && current && !seen.has(current)) {
          seen.add(current)
          stats.firstDraws.push(attached.get(current))
        }
        if (key.startsWith('texStorage')) stats.textures++
        if (key === 'texImage2D' || key === 'texSubImage2D') {
          const src = a.at(-1)?.currentSrc
          if (src) stats.images.push(src.split('/').at(-1))
        }
        if (key === 'generateMipmap') stats.mipmaps++
        if (key === 'bufferData') {
          stats.buffers++
          stats.bufferBytes += a[1].byteLength ?? a[1]
        }
        if (key === 'createVertexArray') stats.vaos++
        return orig.apply(this, a)
      }
    }
  })
  const start = Date.now()
  await page.goto('http://127.0.0.1:3191/?verify&hour=9.7')
  await page.waitForFunction(() => {
    window.anua?.stop()
    return (
      document.body.dataset.ready === 'true' ||
      document.getElementById('state')?.textContent.includes('Could not start')
    )
  })
  assert.deepEqual(errors, [])
  const report = await page.evaluate(() => {
    const g = anua.renderer.getContext()
    document.getElementById('hud').hidden = true
    window.readPixel = () => {
      const w = g.drawingBufferWidth,
        h = g.drawingBufferHeight
      const bytes = new Uint8Array(w * h * 4)
      g.readPixels(0, 0, w, h, g.RGBA, g.UNSIGNED_BYTE, bytes)
      let str = ''
      for (let i = 0; i < bytes.length; i += 32768)
        str += String.fromCharCode(...bytes.subarray(i, i + 32768))
      return btoa(str)
    }
    readPixel()
    return {
      driver: anua.driver,
      width: g.drawingBufferWidth,
      height: g.drawingBufferHeight,
      parallel: !!g.getExtension('KHR_parallel_shader_compile'),
      initial: glCapture(),
      frames: [],
      touch: document.body.classList.contains('touch'),
    }
  })
  report.readyMs = Date.now() - start
  report.initial.requests = requests.splice(0).length
  console.log(
    'Boot',
    report.width,
    report.height,
    report.readyMs,
    report.initial.links,
    report.initial.firstDraws.length,
    report.initial.images.length,
    report.initial.buffers,
    report.initial.vaos,
    report.parallel,
    report.touch,
  )
  const views = {
    inland: [-5.1, 1.51, 0.245 + Math.PI, -0.02],
    west: [-5.1, 1.51, 1.81, -0.12],
    east: [-5.1, 1.51, -1.32, -0.12],
    return: [-5.1, 1.51, 0.245, -0.43],
    repeat: [-5.1, 1.51, 0.245 + Math.PI, -0.02],
    trail: [-0.4, 18.5, 2.97, 0.07],
    creek: [5.08, 15.91, -0.54, -0.44],
    third: [-5.1, 1.51, 0.245, -0.43],
  }
  for (const key of (process.env.VIEWS || Object.keys(views).join(',')).split(',')) {
    const { pixels, ...row } = await page.evaluate(
      ({ key, pose, index }) => {
        const g = anua.renderer.getContext()
        const t = performance.now()
        anua.player.third = key === 'third'
        anua.frame(...pose, 1.35 + index / 30, 9.7)
        const jsMs = performance.now() - t
        const pixels = readPixel()
        return {
          key,
          jsMs,
          readbackMs: performance.now() - t,
          pixels,
          ...glCapture(),
          error: g.getError(),
          draws: anua.renderer.info.render.calls,
          tri: anua.renderer.info.render.triangles,
        }
      },
      { key, pose: views[key], index: report.frames.length },
    )
    const bytes = Buffer.from(pixels, 'base64')
    row.sha = createHash('sha256').update(bytes).digest('hex')
    row.requests = requests.splice(0)
    report.frames.push(row)
    console.log(
      key,
      'cpu',
      row.jsMs.toFixed(1),
      'total',
      row.readbackMs.toFixed(0),
      'links',
      row.links,
      'programs',
      row.firstDraws.join('/'),
      'textures',
      row.textures,
      row.images.join('/'),
      'buffers',
      row.buffers,
      row.bufferBytes,
      'vao',
      row.vaos,
      'other requests',
      row.requests.length,
    )
    await writeFile(dir + '/' + key + '.rgba', bytes)
    await writeFile(dir + '/turn.json', JSON.stringify({ ...report, errors }, null, 2))
    assert.deepEqual(errors, [])
    assert.equal(row.error, 0)
    if (process.env.REFERENCE) {
      const bytesBefore = await readFile(resolve(process.env.REFERENCE, key + '.rgba'))
      assert.ok(bytesBefore.equals(bytes), 'Changed pixels in ' + key)
    }
    if (process.env.CHECK) {
      assert.equal(row.requests.length, 0, key)
      assert.equal(row.buffers, 0, key)
      assert.equal(row.textures, 0, key)
      assert.equal(row.vaos, 0, key)
      assert.equal(row.links, 0, key)
      assert.equal(row.images.length, 0, key)
      assert.equal(row.firstDraws.length, 0, key)
    }
  }
  if (process.env.UI) {
    await page.evaluate(() => {
      document.getElementById('hud').hidden = false
      anua.resume()
    })
    await page.waitForFunction(() => {
      if (document.getElementById('opening').textContent.includes('Opening 15 s')) {
        anua.stop()
        return true
      }
      return false
    })
    await page.keyboard.press('m')
    assert.equal(await page.locator('#opening').isVisible(), true)
    console.log('opening meter:', await page.locator('#opening').innerText())
    await page.screenshot({ path: dir + '/meter.png' })
    await page.keyboard.press('Escape')
    const third = await page.evaluate(() => anua.player.third)
    await page.keyboard.press('v')
    assert.equal(await page.evaluate(() => anua.player.third), !third)
    assert.deepEqual(errors, [])
  }
} finally {
  await browser.close()
}
