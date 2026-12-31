// Offline only: inspect the actual presentation pass without a renderer.
// The pre-vertex control changes only the placement of exposure arithmetic.
import assert from 'node:assert/strict'
import { Camera } from 'three'
import { exposure } from '../src/exposure.js'

export function presentationSource(spatial) {
  const meter = exposure(false, undefined, null, spatial)
  meter.resize(9, 7, 13, 9)
  let program
  try {
    meter.render({
      setRenderTarget(target) { this.target = target },
      render(scene) {
        if (this.target) return
        const { vertexShader: vert, fragmentShader: frag, defines } = scene.children[0].material
        program = { vert, frag, defines: { ...defines } }
      },
    }, 1, new Camera())
    assert(program)
    return program
  } finally {
    meter.dispose()
  }
}

export function previousPresentation(program) {
  const frag = program.frag
    .replace('uniform sampler2D source,smallHalo,wideHalo;', 'uniform sampler2D source,exposureMap,smallHalo,wideHalo;')
    .replace('flat varying vec2 adaptation;\n', '')
    .replace(' vec3 tight=readLight', ' float stops=dot(texture2D(exposureMap,vec2(.5)).rg,vec2(5.,5./255.))-1.;\n vec3 tight=readLight')
    .replace('*adaptation.x;', '*exp2(stops);')
    .replace('+adaptation.y*', '+.20*smoothstep(.92,3.,stops)*')
  assert(!frag.includes('adaptation') && frag.includes('texture2D(exposureMap'))
  return {
    ...program, frag,
    vert: 'varying vec2 coord; void main(){coord=uv; gl_Position=vec4(position.xy,0.,1.);}',
  }
}
