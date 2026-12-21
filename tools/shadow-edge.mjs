// Measure the actual cove fragment functions on a sun-facing strip with
// a single opaque edge. No game assets, scene content or postprocessing.
import { launch } from './browser.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { first } from '../src/atmosphere.js'
const source = process.env.BASELINE ? await readFile(process.env.BASELINE, 'utf8') : first
const start = source.includes('float contactFilter(') ? 'float contactFilter(' : 'float visibility('
const shader = source.slice(source.indexOf(start), source.indexOf('float ggx('))
const browser = await launch()
try {
  const page = await browser.newPage()
  const lines = await page.evaluate((glsl) => {
    const canvas = document.createElement('canvas')
    const width = (canvas.width = 512)
    canvas.height = 1
    const gl = canvas.getContext('webgl2', { antialias: false })
    const program = gl.createProgram()
    function compile(type, src) {
      const s = gl.createShader(type)
      gl.shaderSource(s, '#version 300 es\n' + src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s))
      gl.attachShader(program, s)
    }
    compile(
      gl.VERTEX_SHADER,
      `void main(){
      gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);
    }`,
    )
    compile(
      gl.FRAGMENT_SHADER,
      `precision highp float;
      uniform highp sampler2DShadow shadowTex,movingTex;
      uniform bool reducedEffects;
      const float texel=1./3072.;
      const mat4 lightVP=mat4(1.),fixedVP=mat4(1.);
      const vec3 sun=vec3(0.,0.,1.);
      out vec4 frag;
      ${glsl}
      void main(){
        float d=(gl_FragCoord.x-256.)/64.;
        float lit=visibility(vec3(d*texel*2.,0.,0.),sun);
        frag=vec4(vec3(lit),1.);
      }`,
    )
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program))
    gl.useProgram(program)
    gl.disable(gl.DITHER)
    const target = gl.TEXTURE_2D
    for (const [slot, name] of ['shadowTex', 'movingTex'].entries()) {
      gl.activeTexture(gl.TEXTURE0 + slot)
      gl.uniform1i(gl.getUniformLocation(program, name), slot)
      gl.bindTexture(target, gl.createTexture())
      gl.texStorage2D(target, 1, gl.DEPTH_COMPONENT24, 3072, 8)
      gl.texParameteri(target, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE)
      gl.texParameteri(target, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL)
      gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    }
    function sample(caster) {
      for (const slot of [0, 1]) {
        gl.activeTexture(gl.TEXTURE0 + slot)
        const a = Uint32Array.from({ length: 3072 * 8 }, (_, i) =>
          slot === caster && i % 3072 < 1536 ? Math.round(0.42 * 0xffffffff) : 0xffffffff,
        )
        gl.texSubImage2D(target, 0, 0, 0, 3072, 8, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, a)
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      const pixels = new Uint8Array(width * 4)
      gl.readPixels(0, 0, width, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      if (gl.getError() !== gl.NO_ERROR) throw new Error('invalid edge fixture')
      return Array.from(pixels.filter((_, i) => !(i % 4)))
    }
    const lines = [sample(0), sample(1)]
    const reduced = gl.getUniformLocation(program, 'reducedEffects')
    if (reduced) {
      gl.uniform1i(reduced, 1)
      lines.push(sample(1))
    }
    return lines
  }, shader)
  if (!process.env.BASELINE) assert.equal(lines.length, 3)
  for (const [i, line] of lines.entries()) {
    const steps = line.slice(1).map((v, j) => v - line[j])
    const span = line.findIndex((v) => v >= 230) - line.findIndex((v) => v >= 26)
    const mm = (40 * 1000) / 3072 / 64
    // Compare a separable filtered depth test with the ungrouped kernel.
    const weights = i === 1 ? [1, 3, 4, 3, 1] : [1, 2, 1]
    const sum = weights.reduce((a, b) => a + b)
    const error = line.map((sample, j) => {
      const d = (j + 0.5 - 256) / 64
      const lit = weights.reduce(
        (a, b, k) => a + b * Math.max(0, Math.min(1, 0.5 + d + k - (weights.length - 1) / 2)),
        0,
      )
      return Math.abs(sample - (255 * lit) / sum)
    })
    const result = {
      edge: ['fixed', 'moving', 'moving reduced'][i],
      width10to90mm: +(span * mm).toFixed(2),
      maxStep: Math.max(...steps),
      minStep: Math.min(...steps),
      levels: new Set(line).size,
      maxKernelError: +Math.max(...error).toFixed(2),
    }
    console.log(JSON.stringify(result))
    assert.equal(line[0], 0)
    assert.equal(line.at(-1), 255)
    if (!process.env.BASELINE) {
      assert(result.minStep >= -1, 'edge reverses')
      assert(result.maxKernelError < 2, 'weights depart from reference kernel')
    }
  }
} finally {
  await browser.close()
}
