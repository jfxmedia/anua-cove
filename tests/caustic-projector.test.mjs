import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { readFileSync } from 'node:fs'
import { wavesGLSL, projectorWavesGLSL, gradientStep } from '../src/surf.js'
import { causticProjector, facetsGLSL } from '../src/caustics.js'
import { shortWaveField } from '../src/caustic-spectrum.js'
import { falls } from '../src/jungle-creek.js'
import { compile } from '../tools/gpu-shaders.mjs'

test('the projector shares the upper creek chart without changing incident or local joins', () => {
  // The ordinary water and wavelet consumers still compile their original
  // wave path. The projector only changes how the existing inputs arrive.
  const incident = source => source.match(/float edge=min\(24\.-abs\(p.x\)[\s\S]*?return mix\(raw,local,weight\);/)[0]
  assert.equal(incident(projectorWavesGLSL), incident(wavesGLSL))
  const inputs = source => source.slice(0, source.indexOf('vec3 ' + (source === wavesGLSL ? 'waveSample(' : 'projectorWave(')))
    .replace(/\/\/[^\n]*/g, '').trim()
  assert.equal(inputs(projectorWavesGLSL), inputs(wavesGLSL))
  assert.match(projectorWavesGLSL, /vec4 chart=creekCell\(p\);\s*if\(chart\.r>0\.\)\{\s*channel=1\.;\s*salinity=1\.;\s*return vec3\(creekHeight\(chart,p\),0\.,0\.\);/)
  assert.match(projectorWavesGLSL, /else channel=channelMix\(p\);/)
  assert.match(projectorWavesGLSL, /float weight=channel>0\.\?channel:poolMix\(p\);/)
  assert.match(projectorWavesGLSL, /vec4 cell=channel>0\.\?springAt\(p\):basin\(p\);/)
  assert.match(projectorWavesGLSL, /local\.x=channelLevel\(p,cell,local\.x\);\s*salinity=cell\.b;/)
  assert.match(projectorWavesGLSL, /foam=vec3\(cell\.ba,1\.\)\*weight;/)
  assert.match(projectorWavesGLSL, /if\(weight==1\.\)return local;/)
  // Four axial height taps retain the original order and step size.
  assert.match(projectorWavesGLSL, /vec2 plus=vec2\(projectorHeight\(p\+dx,tm\),projectorHeight\(p\+dx\.yx,tm\)\);/)
  assert.match(projectorWavesGLSL, /vec2 minus=vec2\(projectorHeight\(p-dx,tm\),projectorHeight\(p-dx\.yx,tm\)\);/)
  assert(projectorWavesGLSL.includes('return (plus-minus)/' + 2 * gradientStep + ';'))
})

test('the upper codec yields the same height and salinity for every occupied encoded height', () => {
  const f = Math.fround
  const evaluate = (q, x, z) => {
    let h = f(f(f(q[0] * 65280) + f(q[1] * 255)) / 8192)
    const run = f(f(x) - f(falls.x))
    if (Math.abs(run) < f(.2) && Math.abs(f(f(z) - f(falls.z))) < 1)
      h = f(f(falls.y) + (run < 0 ? 0 : f(f(falls.drop) + f(f(.058) * run))))
    return h
  }
  // springAt(p) previously sampled this exact same chart texel and
  // overwrote blue. The upper height decoder only reads red and green.
  assert.match(wavesGLSL, /if\(p\.y>=17\.5\)cell\.b=1\.;/)
  assert.match(wavesGLSL, /dot\(cell\.rg,vec2\(65280\.,255\.\)\)\/8192\./)
  assert.match(wavesGLSL, /if\(p\.y>=17\.5\)return creekHeight\(cell,p\);/)
  let checked = 0
  for (const [x,z] of [[11.4,22],[15.4999,22],[15.5001,22],[15.7,22],[4,17.5]]) {
    for (let encoded = 257; encoded <= 65535; encoded++) {
      const chart = [f((encoded >> 8) / 255),f((encoded & 255) / 255),f((encoded % 251)/255),.3]
      const previous = [chart[0],chart[1],1,chart[3]]
      assert.equal(evaluate(previous,x,z),evaluate(chart,x,z))
      // The original channel mask is exactly one at an occupied upper sample.
      assert.equal(previous[2],1)
      checked++
    }
  }
  assert.equal(checked,326395)
  // Bilinear chart sampling can return fractional values on every
  // channel, including the interpolated dry/wet edge of the bank.
  let random = 98123
  const byte = () => { random = (Math.imul(random,1664525) + 1013904223) >>> 0; return random >>> 24 }
  for (let i=0;i<8192;i++){
    const chart=Array.from({length:4}, () => f((byte() + byte()/255)/256))
    const previous=[chart[0],chart[1],1,chart[3]]
    assert.equal(evaluate(previous,11.4,22),evaluate(chart,11.4,22))
  }
})

test('projector wind reuse requires bit-identical displaced coordinates and preserves active wakes', () => {
  const f = Math.fround
  const bits = value => new Uint32Array(new Float32Array([value]).buffer)[0]
  let reused = 0, active = 0
  for (const x of [-32,-.000001,-0,0,5,11.4,15.5,42.1])
    for (const z of [-20,0,16.4,17.5,22,64])
      for (const vx of [0,-0,2**-25,-.000004, .15,-.7])
        for (const vz of [0,-0,2**-25,.000004,.7]) {
          const p = [f(x),f(z)]
          const changed = [f(p[0]-f(f(.076)*f(vx))),f(p[1]-f(f(.076)*f(vz)))]
          const equal = bits(p[0]) === bits(changed[0]) && bits(p[1]) === bits(changed[1])
          const first = shortWaveField(...changed,12.7)
          const previous = shortWaveField(...p,12.7)
          const next = equal ? first : shortWaveField(...p,12.7)
          assert.deepEqual(next,previous)
          if (equal) reused++
          else active++
        }
  assert(reused>0 && active>0)
  const source = readFileSync(new URL('../src/caustics.js',import.meta.url),'utf8')
  assert.match(source, /all\(equal\(floatBitsToUint\(windPoint\),floatBitsToUint\(p\)\)\)\?wind:windSlope\(p,t,unused\)/)
  const eye = readFileSync(new URL('../src/water.js',import.meta.url),'utf8')
  assert.match(facetsGLSL, /return p-\.076\*wake;/)
  assert.match(facetsGLSL, /return slope\*mix\(\.42,\.94,s\)\+wind\*mix\(\.17,\.91,s\);/)
  assert.match(source, /windPoint=windPointAt\(p,wake.xy\)/)
  assert.match(eye, /windSlope\(windPointAt\(p,trail.xy\),t,ripplePoint\)/)
  for (const shader of [source, eye]) assert.match(shader, /shoalLens\(lensSlope\(wind,|lens=lensSlope\(wind,/)
})

test('the actual caustic material translates on its existing bindings', () => {
  const u = {
    causticQuality:{ value:2 }, causticCenter:{ value:new T.Vector2() },
    causticMap:{ value:null }, sun:{ value:new T.Vector3(0,1,0) },
    eyeDepth:{ value:0 }, t:{ value:1 },
  }
  const projector = causticProjector(u)
  let material
  projector.render({
    setRenderTarget(){},
    render(scene){material=scene.children[0].material},
  },null,{ x:11.4,z:22 },32)
  try {
    assert(material.vertexShader.includes(projectorWavesGLSL))
    const program = compile({ defines:material.defines,vert:material.vertexShader,frag:material.fragmentShader })
    const names=program.textures.map(t=>t.name).sort()
    assert.deepEqual(names,['poolMap','shoreMap','waveMap','wavelets'].sort())
    assert.match(program.vertex,/projectorWave/)
    assert.match(program.vertex,/projectorGradient/)
    assert.match(program.vertex,/bitcast<vec2<u32>>/)
  } finally { projector.dispose() }
})
