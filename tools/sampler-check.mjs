// Test native WebGL 2 capacity or force the packed path with DRAW_LIMIT=1.
// Reserve the real driver's extra slots when drawing the constrained layout.
import { launch } from './browser.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const out = process.argv[2] || 'docs/compatibility'
const archive = resolve(process.env.ARCHIVE || 'dist')
const browser = await launch()
try {
  await mkdir(out, { recursive: true })
  const page = await browser.newPage({
    viewport: { width: +(process.env.W || 800), height: +(process.env.H || 460) },
  })
  const errors = []
  page.setDefaultTimeout(180000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (errors.length < 8 && (m.type() === 'error' || /INVALID_|[Tt]oo many texture/.test(m.text()))) {
      errors.push(m.text().slice(-600))
      console.log(errors.at(-1))
    }
  })
  // Playwright fulfills all assets directly from the local dist tree.
  await page.route('**/*', (route) => {
    const { pathname } = new URL(route.request().url())
    const file = resolve(archive, '.' + pathname + (pathname.endsWith('/') ? 'index.html' : ''))
    return file.startsWith(archive + '/') ? route.fulfill({ path: file }) : route.abort()
  })
  await page.addInitScript((drawLimited) => {
    const proto = WebGL2RenderingContext.prototype,
      link = proto.linkProgram,
      query = proto.getParameter
    const seen = new Map()
    window.checks = { drawLimited, largestCombined: 0, programs: 0, heavy: [] }
    const reserved = new WeakMap()
    if (drawLimited) {
      // Select the same variant a real 16-unit context would select.
      proto.getParameter = function (key) {
        return key === this.MAX_TEXTURE_IMAGE_UNITS ? 16 : query.call(this, key)
      }
      const use = proto.useProgram
      proto.useProgram = function (p) {
        use.call(this, p)
        const slots = reserved.get(p)
        if (slots) this.uniform1iv(slots.location, slots.units)
      }
    }
    function samplers(gl, program) {
      const names = []
      const types = [
        gl.SAMPLER_2D,
        gl.SAMPLER_3D,
        gl.SAMPLER_2D_ARRAY,
        gl.SAMPLER_2D_SHADOW,
        gl.SAMPLER_CUBE,
      ]
      const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS)
      for (let i = 0; i < count; i++) {
        const u = gl.getActiveUniform(program, i)
        if (types.includes(u.type)) for (let j = 0; j < u.size; j++) names.push(u.name)
      }
      return names
    }
    proto.linkProgram = function (program) {
      link.call(this, program)
      const gl = this
      const shaders = gl.getAttachedShaders(program)
      const source = (type) =>
        gl.getShaderSource(shaders.find((sh) => gl.getShaderParameter(sh, gl.SHADER_TYPE) === type))
      const vs = source(gl.VERTEX_SHADER),
        fs = source(gl.FRAGMENT_SHADER)
      const key = vs + '\n' + fs
      if (seen.has(key)) return
      seen.set(key, true)
      const combined = samplers(gl, program)
      window.checks.programs++
      window.checks.largestCombined = Math.max(combined.length, window.checks.largestCombined)
      if (
        combined.length < 14 &&
        !fs.includes('uniform sampler2D currentMap') &&
        !fs.includes('#define GROUND 1')
      )
        return
      // Separate names shared across stages to count *fragment* usage.
      let renamed = vs
      for (const name of new Set(combined)) {
        const id = name.split('[')[0]
        renamed = renamed.replace(new RegExp('\\b' + id + '\\b', 'g'), 'vertexOnly_' + id)
      }
      const shader = (type, source) => {
        const s = gl.createShader(type)
        gl.shaderSource(s, source)
        gl.compileShader(s)
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s))
        return s
      }
      const trial = (v, f) => {
        const p = gl.createProgram()
        for (const s of [shader(gl.VERTEX_SHADER, v), shader(gl.FRAGMENT_SHADER, f)]) {
          gl.attachShader(p, s)
          gl.deleteShader(s)
        }
        link.call(gl, p)
        const success = gl.getProgramParameter(p, gl.LINK_STATUS)
        const result = { success, log: gl.getProgramInfoLog(p), names: success ? samplers(gl, p) : [] }
        gl.deleteProgram(p)
        return result
      }
      const split = trial(renamed, fs)
      if (!split.success) throw Error(split.log)
      const fragment = split.names.filter((name) => !name.startsWith('vertexOnly_'))
      const extra = drawLimited ? Math.max(0, query.call(gl, gl.MAX_TEXTURE_IMAGE_UNITS) - 16) : 0
      const padding = extra
        ? 'uniform highp sampler2D reservedSlots[' +
          extra +
          '];\nuniform float testGate;\nvoid main(){ originalMain(); if(testGate>0.){' +
          Array.from(
            { length: extra },
            (_, i) => 'pc_fragColor+=texture(reservedSlots[' + i + '],vec2(.5));',
          ).join('\n') +
          '}}'
        : ''
      const padded = extra
        ? fs.replace(/void\s+main\s*\(\s*\)/, 'void originalMain()') + '\n' + padding
        : fs
      const budget = trial(vs, padded)
      if (drawLimited && extra) {
        // Send the constrained variant through the normal rendering pipeline.
        // The extra samples stay behind a zero-valued uniform. Bind them to
        // unused units, away from the game's shadow and array samplers.
        const frag = shaders.find(
          (sh) => gl.getShaderParameter(sh, gl.SHADER_TYPE) === gl.FRAGMENT_SHADER,
        )
        gl.shaderSource(frag, padded)
        gl.compileShader(frag)
        link.call(gl, program)
        if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
          const max = gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS)
          reserved.set(program, {
            location: gl.getUniformLocation(program, 'reservedSlots[0]'),
            units: Int32Array.from({ length: extra }, (_, i) => max - 1 - i),
          })
        }
      }
      const name = fs.includes('#define GROUND 1')
        ? 'terrain'
        : fs.includes('float excitation=')
          ? 'ocean'
          : fs.match(/#define SHADER_NAME (.+)/)?.[1] || 'surface'
      const record = {
        name,
        combined: combined.length,
        fragment: fragment.length,
        vertex: split.names.length - fragment.length,
        samplers: fragment,
        linked: budget.success,
        log: budget.log,
        extraSlots: extra,
        activePadding: budget.names.filter((n) => n.startsWith('reservedSlots')).length,
      }
      window.checks.heavy.push(record)
      console.log('SAMPLERS ' + JSON.stringify(record))
    }
  }, process.env.DRAW_LIMIT === '1')
  page.on('console', (m) => {
    if (m.text().startsWith('SAMPLERS')) console.log(m.text())
  })
  const route = process.argv.includes('--water') ? '/water/' : '/'
  await page.goto('http://127.0.0.1:3191' + route + '?verify')
  await page.waitForFunction(() => {
    window.anua?.stop()
    return document.body.dataset.ready === 'true'
  })
  const scenes = {
    side: [-1.69, 0.78, -1.41, -0.17, 1.375, 9.72],
    inland: [-3.5, -0.34, -2.36, -0.17, 1.375, 9.7],
    opening: [-5.1, 1.51, -0.06, -0.33, 1.375, 9.7],
    night: [-5.1, 1.51, -0.06, -0.33, 18.11, 21],
    trail: [-0.45, 19.35, 0.03, -0.08, 3, 9.7],
    creek: [4.86, 1.82, -0.53, -0.46, 2.4, 9.7],
  }
  for (const key of (process.env.VIEWS || 'side,inland,opening,night,trail,creek').split(',')) {
    await page.evaluate((pose) => {
      document.getElementById('hud').hidden = true
      anua.view.reset()
      anua.frame(...pose)
    }, scenes[key])
    await page.screenshot({ path: out + '/' + key + '.png' })
  }
  const report = await page.evaluate(() => {
    const gl = anua.renderer.getContext()
    return {
      ...window.checks,
      driver: anua.driver,
      separateSea: anua.renderer.capabilities.separateSea,
      limitsText: document.getElementById('textureLimits')?.textContent,
      maxFragment: gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS),
      maxCombined: gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS),
      width: gl.drawingBufferWidth,
      height: gl.drawingBufferHeight,
      glError: gl.getError(),
    }
  })
  report.errors = errors
  report.version = browser.version()
  await writeFile(out + '/samplers.json', JSON.stringify(report, null, 2))
  console.log(
    report.driver,
    report.maxFragment,
    report.programs,
    report.glError,
    report.heavy.map((a) => [a.name, a.fragment, a.linked]),
  )
  assert.deepEqual(errors, [])
  assert.equal(report.glError, 0)
  for (const name of ['terrain', 'ocean']) assert(report.heavy.some((r) => r.name === name))
  if (!process.env.ARCHIVE) {
    assert.equal(report.separateSea, report.maxFragment >= 17)
    assert(report.limitsText.includes(report.maxFragment + ' texture units available'))
    const ocean = report.heavy.find((r) => r.name === 'ocean')
    assert.equal(ocean.samplers.includes('seaMaps'), !report.separateSea)
    assert.equal(ocean.samplers.includes('chopMap'), report.separateSea)
    assert.equal(ocean.samplers.includes('foamMap'), report.separateSea)
  }
  for (const entry of report.heavy) {
    assert(entry.linked, entry.name + ' ' + entry.log)
    assert.equal(entry.activePadding, entry.extraSlots)
    assert(entry.fragment <= report.maxFragment)
  }
} finally {
  await browser.close()
}
