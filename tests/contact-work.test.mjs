import test from 'node:test'
import assert from 'node:assert/strict'
import { contactGLSL } from '../src/contact-light.js'
import { resolveHistory } from '../src/exposure.js'
import { compile } from '../tools/gpu-shaders.mjs'

// Replay the exact quantized ring positions in traceHemispheres. Fixture
// blockers, their first-hit masks and coverage factors are deliberately
// arbitrary: a rejected or previously occupied blocker must contribute
// identically regardless of whether the repeated sample is omitted.
function replay(radiusPx, spin, skip) {
  const slices = 3, rings = 5
  let reads = 0, occlusion = 0
  const noise = (spin * 17.7 + .345) % 1
  for (let slice = 0; slice < slices; slice++) {
    const angle = (slice + spin) * (Math.PI / slices)
    let previous, used = 0
    for (let j=0; j<rings; j++) {
      if (skip && used === 0xffffffff) break
      const f = (j + .28 + .63 * noise) / rings
      const x = Math.floor(Math.cos(angle)*(1.48 + radiusPx*f*f)+.5)
      const y = Math.floor(Math.sin(angle)*(1.48 + radiusPx*f*f)+.5)
      const key = x + ',' + y
      if (skip && key === previous) continue
      previous=key
      for (let side=0; side<2; side++) {
        reads++
        const k = ((x*17+y*29+side*71+slice*13)>>>0)%89
        if (k%5===0) continue
        const arc=(k===12?0xffffffff:((1<<(k%7+1))-1)<<(k%24))>>>0
        const firstHit=(arc&~used)>>>0
        if (!firstHit) continue
        used=(used|arc)>>>0
        const share=firstHit.toString(2).replaceAll('0','').length
        occlusion+=share*(k/89)
      }
    }
  }
  return { reads, occlusion }
}

test('AO skips only repeated ring texels or a fully occupied slice, preserving first-hit coverage', () => {
  assert.match(contactGLSL, /if\(used==0xffffffffu\)break;/)
  assert.match(contactGLSL, /if\(all\(equal\(offset,previous\)\)\)continue;/)
  let before=0, after=0
  for (let radius=3; radius<=32; radius+=.25) {
    for (let j=0;j<100;j++) {
      const original=replay(radius,j/100,false)
      const reduced=replay(radius,j/100,true)
      assert.equal(reduced.occlusion,original.occlusion)
      assert(reduced.reads<=original.reads)
      before+=original.reads;after+=reduced.reads
    }
  }
  assert(after<before)
})

test('temporal resolve retains the current depth code and defers history and neighbors when rejected', () => {
  assert(resolveHistory.indexOf('gl_FragColor=vec4(c,code)')<resolveHistory.indexOf('if(blend<=0.)return'))
  assert(resolveHistory.indexOf('if(blend<=0.)return')<resolveHistory.indexOf('textureLod(history'))
  assert(resolveHistory.indexOf('if(weight<=0.)return')<resolveHistory.indexOf('textureLod(source,coord-dx'))
  const p = compile({
    defines: {},
    vert: 'varying vec2 coord; void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}',
    frag: resolveHistory,
  })
  assert(p.fragment.includes('textureSampleLevel'))
  assert(p.textures.some(t=>t.name==='history'))
})
