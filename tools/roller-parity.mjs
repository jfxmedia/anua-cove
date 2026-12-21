// Compare production PNG decoding in Chrome, Node and the actual seaPulse
// shader. Use a second WebGL2 context so readback cannot disturb gameplay.
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import { launchGpu } from './browser.mjs'
import { wavesGLSL, setSwellField, tide } from '../src/surf.js'
import { train } from '../src/wave-layout.js'
import { offshoreWind } from '../src/sea-wind.js'
setSwellField(await sharp('public/assets/swell.png').raw().toBuffer())
const browser = await launchGpu()
try {
  const page = await browser.newPage({ viewport: { width: 256, height: 144 } })
  page.setDefaultTimeout(300000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 200))
  })
  const port = Number(process.env.PORT || 3000)
  await page.goto('http://127.0.0.1:' + port + '/?start=rollers&view=first&hour=9.5&verify')
  await page.waitForFunction(() => {
    window.anua?.stop()
    return document.body.dataset.ready
  })
  const points = []
  for (let i = 0; i < 80; i++) {
    const t = [
      0.21,
      1.4,
      2.22,
      3.017,
      5.48,
      17.97,
      89.16,
      605.57,
      train.period + 0.009,
      0,
      180.6,
      19.51,
    ][i % 12]
    // Keep the offshore CPU comparison outside the solved basins.
    points.push([-3.33 + ((i * 17) % 47) * 0.193, -19.52 + ((i * 31) % 113) * 0.13, t])
  }
  for (let i = 0; i < 16; i++) points.push([-2.9 + 0.16 * i, 0.38 + 0.24 * (i % 4), 2.22])
  for (let i = 0; i < 32; i++)
    points.push([-7.73 + (i % 3) * 0.14, -1.71 + Math.floor(i / 3) * 0.12, 2.22])
  const data = await page.evaluate(
    ({ points, code, winds }) => {
      const { view } = anua
      const uniforms = view.water.waterScene.children.find((o) => o.material?.uniforms?.waveMap).material
        .uniforms
      const canvas = document.createElement('canvas')
      canvas.width = points.length
      canvas.height = 1
      const gl = canvas.getContext('webgl2', {
        alpha: true,
        antialias: false,
        premultipliedAlpha: false,
      })
      gl.disable(gl.DITHER)
      const program = gl.createProgram()
      function shader(type, source) {
        const q = gl.createShader(type)
        gl.shaderSource(q, source)
        gl.compileShader(q)
        if (!gl.getShaderParameter(q, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(q))
        gl.attachShader(program, q)
      }
      shader(
        gl.VERTEX_SHADER,
        `#version 300 es
   void main(){ gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.); }`,
      )
      shader(
        gl.FRAGMENT_SHADER,
        `#version 300 es
   precision highp float;
   precision highp sampler2D;
   uniform vec3 probes[128];out vec4 value;
   ${code}
   void main(){
    vec3 p=probes[int(gl_FragCoord.x)];
    vec3 res=seaPulse(p.xy,p.z);
    float q=floor(32768.+32768.*res.x+.5);
    value=vec4(floor(q/256.)/255.,mod(q,256.)/255.,res.y+.5,1.);
   }`,
      )
      gl.linkProgram(program)
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
      gl.useProgram(program)
      gl.uniform3fv(gl.getUniformLocation(program, 'probes[0]'), points.flat())
      gl.uniform2fv(gl.getUniformLocation(program, 'surfOrigin'), uniforms.surfOrigin.value.toArray())
      for (const [i, name] of ['waveMap', 'poolMap'].entries()) {
        const im = uniforms[name].value.image
        gl.activeTexture(gl.TEXTURE0 + i)
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
        for (const filter of [gl.TEXTURE_MAG_FILTER, gl.TEXTURE_MIN_FILTER])
          gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR)
        for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
          gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE)
        if (im.data)
          gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            gl.RGBA,
            im.width,
            im.height,
            0,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            im.data,
          )
        else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im)
        gl.uniform1i(gl.getUniformLocation(program, name), i)
      }
      // The game sets one sea state per frame. Here adjacent pixels can
      // represent completely different simulation times.
      const wind = gl.getUniformLocation(program, 'seaWind')
      gl.enable(gl.SCISSOR_TEST)
      for (const [i, { x, y, z, w }] of winds.entries()) {
        gl.uniform4f(wind, x, y, z, w)
        gl.scissor(i, 0, 1, 1)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
      }
      const px = new Uint8Array(points.length * 4)
      gl.readPixels(0, 0, points.length, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
      if (gl.getError()) throw Error('WebGL readback failed')
      return points.map(([x, z, t], i) => ({
        x,
        z,
        t,
        cpu: view.swash.level(x, z, t),
        gpu: (px[4 * i] * 256 + px[4 * i + 1] - 32768) / 32768,
      }))
    },
    { points, code: wavesGLSL, winds: points.map(([, , t]) => offshoreWind(t, {})) },
  )
  const gpu = data.map((q) => Math.abs(q.cpu - q.gpu) * 1000)
  const cpu = data.slice(0, 80).map((q) => Math.abs(tide(q.x, q.z, q.t) - q.cpu) * 1000)
  const report = {
    browser: browser.version(),
    samples: data.length,
    maxGpuMm: Math.max(...gpu),
    meanGpuMm: gpu.reduce((a, b) => a + b, 0) / gpu.length,
    maxCpuMm: Math.max(...cpu),
    errors,
  }
  console.log(report)
  await writeFile(process.argv[2] ?? 'docs/swim/parity.json', JSON.stringify({ ...report, data }, null, 2) + '\n')
  assert.deepEqual(errors, [])
  assert(report.maxCpuMm < 0.005 && report.maxGpuMm < 2)
} finally {
  await browser.close()
}
