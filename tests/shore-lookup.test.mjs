import test from 'node:test'
import assert from 'node:assert/strict'
import { pageIndex, pages, shoreLookupGLSL, shorePagesGLSL } from '../src/shore-pages.js'
import { compile } from '../tools/gpu-shaders.mjs'
import { makeSurface } from '../src/surfaces.js'

// The prepared path chooses the outer page throughout the overlap.
// The old mask changes page halfway across. Check both masks including
// the corners, where only the smallest edge distance matters.
function mask(x, z, layer) {
  const { left, south, span } = pages[layer]
  const u = (x - left) / span, v = (z - south) / (.75 * span)
  const t = Math.max(0, Math.min(1, Math.min(u, v, 1 - u, 1 - v) / (layer ? .012 : .043)))
  return t * t * (3 - 2 * t)
}

test('primary survey preserves the wet edge mask across all four transitions', () => {
  const offsets = [-.51, -.5, -.49999, -.25, 0, .25, .49999, .5, .51]
  for (const x of [0, 13, 67.5, 68, ...offsets.flatMap(d => [20 + d, -20 - d])]) {
    for (const z of [-30, -29.5, 0, 71.5, 72, ...offsets.flatMap(d => [-9.5 - d, 21 + d])]) {
      const d = Math.max(Math.abs(x) - 20, -9.5 - z, z - 21)
      const primary = d <= -.5 ? 0 : 1
      assert.equal(mask(x, z, primary), mask(x, z, pageIndex(x, z)))
      if (Math.abs(d) < .5) {
        assert.equal(mask(x, z, 0), 1)
        assert.equal(mask(x, z, 1), 1)
      }
    }
  }
})

test('prepared shore reads share one blend and reserve the second tap for the overlap', () => {
  const { fragment, textures } = compile({
    vert: 'void main(){gl_Position=vec4(position,1.);}',
    frag: shorePagesGLSL + shoreLookupGLSL + `
      uniform highp sampler2DArray shoreMap;
      void main(){
        ShoreLookup q=shoreLookup(gl_FragCoord.xy);
        gl_FragColor=(shoreRead(shoreMap,q,0.)+shoreRead(shoreMap,q,2.))*shoreMask(q.primary);
      }
    `,
  })
  assert.equal(textures.length, 1)
  assert.equal(fragment.match(/textureSampleLevel\(/g).length, 2)
  assert.match(shoreLookupGLSL, /abs\(d\)<\.5/)
  assert.match(shoreLookupGLSL, /if\(!lookup.overlap\)return value;/)
})

test('ground reconstructs a second stationary foam rim only inside the survey overlap', () => {
  const m = makeSurface({ multisample: { value: true } }, { 'sand-n': {} }, 'sand', ['GROUND', 'LOCAL_COLOR'])
  const { fragment } = compile({ defines: m.defines, vert: m.vertexShader, frag: m.fragmentShader })
  const fn = name => fragment.split('fn ' + name)[1].split('\n}')[0]
  assert.equal(fn('rimOnPage').match(/textureSampleLevel\(img_shoreMap,/g).length, 4)
  const rim = fn('rimFootprint')
  assert.match(rim, /shoreLookup[\s\S]*\.primary[\s\S]*rimOnPage[\s\S]*\.overlap[\s\S]*return/)
  assert.match(rim, /return[^;]*;[\s\S]*\.home[\s\S]*rimOnPage[\s\S]*\.weight[\s\S]*return mix/)
})

test('rock runoff and wet bands follow the same overlap without doubling ordinary stone reads', () => {
  for (const mobile of [false, true]) {
    const m = makeSurface({ multisample: { value: !mobile } }, { 'granite-n': {} }, 'granite', ['STONE', 'DOUBLE'])
    const { fragment } = compile({ defines: m.defines, vert: m.vertexShader, frag: m.fragmentShader })
    const fn = name => fragment.split('fn ' + name)[1].split('\n}')[0]
    assert.equal(fn('smoothFilm').match(/textureSampleLevel\(img_grid,/g).length, 4)
    assert.match(fn('stoneFilm'), /smoothFilm[^;]+img_rockWet[\s\S]*if [\s\S]*smoothFilm[^;]+img_rockWet/)
    for (const [name, sample] of [['runoffFront', 'smoothFilm'], ['stoneWater', 'stoneFilm']]) {
      const body = fn(name)
      const [primary, overlap] = body.split('.overlap;')
      assert.match(primary, /shoreLookup[\s\S]*\.primary/)
      assert.equal(primary.split(sample).length, 2)
      assert.match(overlap, /if [\s\S]*\.home[\s\S]*\.weight[\s\S]*mix\(/)
      assert.equal(overlap.split(sample).length, 2)
      assert.match(overlap, /shoreMask/)
    }
  }
})
