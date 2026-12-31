import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { refractionGLSL } from '../src/refraction.js'

test('above-water transmission uses one scene pixel for depth and colour in both cameras', () => {
  const source = readFileSync(new URL('../src/water.js', import.meta.url), 'utf8')
  const start = source.indexOf('void main()', source.indexOf('const waveFrag'))
  const surface = source.slice(start, source.indexOf('`', start))
  assert.match(surface, /ivec2 pixelCoord=ivec2\(gl_FragCoord.xy\);/)
  assert.match(surface, /baseDepth=bedDepth\(pixelCoord\);/)
  // The haze blend may skip a hidden bed. Require the sole remaining
  // colour lookup to use the exact coordinates and depth sampled above.
  const calls = [...surface.matchAll(/\bbedLight\(([^)]*)\)/g)]
  assert.deepEqual(calls.map((call) => call[1]), ['pixelCoord,baseDepth,direct'])
  assert.doesNotMatch(surface.replace(/\/\/.*/g, ''), /\b(?:under|depth|travelerLow|travelerHigh)\b/)
  assert.match(refractionGLSL, /texelFetch\(depth,pixel,0\)/)
  assert.match(refractionGLSL, /texelFetch\(under,pixel,0\)/)
})

test('transmission keeps both optical paths only at a mixed upper-creek weight', () => {
  const source = readFileSync(new URL('../src/water.js', import.meta.url), 'utf8')
  // Check the real shader, not a disconnected diagnostic variant.
  const transport = source.slice(source.indexOf(' float path=-min(optical,45.);'), source.indexOf(' vec3 lagoon='))
  assert.match(transport, /if\(upstream<1\.\)trans=exp\(path\*mix\(vec3\(\.96,\.479,\.441\),vec3\(\.72,\.215,\.167\),fresh\)\);/)
  assert.match(transport, /if\(upstream>0\.\)trans=mix\(trans,exp\(path\*vec3\(\.285,\.087,\.058\)\),upstream\);/)

  // WGSL mix is x*(1-a)+y*a. Every transmission component is finite
  // and nonnegative on the optical domain: the inactive endpoint is
  // exactly zero, while the mixed case is unchanged. Include endpoints
  // and the immediately adjacent f32 values so no near-one weight is
  // silently treated as a full creek contribution or near-zero as sea.
  const f = Math.fround
  const mix = (a,b,w) => f(f(a*f(1-w))+f(b*w))
  const channels = [[.96,.72,.285],[.479,.215,.087],[.441,.167,.058]].map(row=>row.map(f))
  const weights = [0,2**-24,...Array.from({length:63},(_,i)=>(i+1)/64),1-2**-24,1]
  for(const optical of [0,2**-24,.0015,.008,.14,1,3,9,30,45,60]) {
    const path = f(-Math.min(f(optical),45))
    for(const fresh of weights) for(const upstream of weights) {
      for(const [sea,estuary,creek] of channels) {
        const seaTransmission = () => f(Math.exp(f(path*mix(sea,estuary,fresh))))
        const creekTransmission = () => f(Math.exp(f(path*creek)))
        const expected = mix(seaTransmission(),creekTransmission(),upstream)
        let actual = 0, lanes = 0
        if(upstream<1) {actual = seaTransmission();lanes++}
        if(upstream>0) {actual = mix(actual,creekTransmission(),upstream);lanes++}
        assert.equal(actual,expected)
        assert.equal(lanes,upstream>0&&upstream<1?2:1)
      }
    }
  }
})
