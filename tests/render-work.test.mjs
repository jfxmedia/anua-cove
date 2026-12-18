import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { rayGrid } from '../src/ray-grid.js'
import { mipLevelCount } from '../gpu/textures.js'
import { compile } from '../tools/gpu-shaders.mjs'

test('explicit sample bounds keep the upper trilinear level and honor small targets', () => {
  const t = { generateMipmaps: true, userData: {} }
  assert.equal(mipLevelCount(t, 1280, 1600), 11)
  t.userData.maxSampleLod = 3.82
  assert.equal(mipLevelCount(t, 1280, 1600), 5)
  t.userData.maxSampleLod = 0.12 + 0.5 * Math.log2(43) + 0.94 + 0.81
  assert.equal(mipLevelCount(t, 701, 1401), 6)
  assert.equal(mipLevelCount(t, 2, 7), 3)
  assert.equal(mipLevelCount(t, 1, 1), 1)
  t.userData.maxSampleLod = 2
  assert.equal(mipLevelCount(t, 35, 88), 3)
  t.generateMipmaps = false
  assert.equal(mipLevelCount(t, 1280, 1600), 1)
})

test('the projector keeps each original oriented triangle and its surveyed slope at block boundaries', () => {
  const heightAt = (x, z) => Math.sin(x * 1.3) + z / 12
  // Partial blocks on the right and bottom, and a second row of full blocks.
  for (const cols of [20, 48, 100]) {
    const rows = cols * 1.25
    const original = new T.PlaneGeometry(32, 40, cols, rows)
    original.rotateX(-Math.PI / 2).translate(0, 0, -1)
    const pos = original.attributes.position
    for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)))
    const grid = rayGrid(cols, heightAt)
    assert.deepEqual(grid.attributes.position.array, pos.array)
    const triangles = (index) => {
      const list = []
      for (let i = 0; i < index.count; i += 3) list.push(index.array.subarray(i, i + 3).join(','))
      return list.sort()
    }
    assert.deepEqual(triangles(grid.index), triangles(original.index))
    const row = cols + 1
    for (let i = 0; i < pos.count; i++) {
      const edge = i < row || i >= pos.count - row || i % row === 0 || i % row === cols
      const slope = (d) => (edge ? 0 : Math.fround(((pos.getY(i + d) - pos.getY(i - d)) * cols) / 64))
      assert.equal(grid.attributes.bedSlope.getX(i), slope(1))
      assert.equal(grid.attributes.bedSlope.getY(i), slope(row))
    }
  }
})

test('the water preset specializes fragment slopes without changing vertex work', () => {
  const p = compile({
    defines: {},
    vert: 'void main(){gl_Position=vec4(position,1.);}',
    frag: `uniform bool fineSurface;
      void main(){
        float slope=.1;
        if(fineSurface && gl_FragCoord.y<7.)slope=sin(gl_FragCoord.x);
        gl_FragColor=vec4(slope);
      }`,
  })
  assert(p.surfaceVariant)
  assert.match(p.fragment, /@id\(1\) override fineSurface: bool/)
  assert.doesNotMatch(p.vertex, /fineSurface/)
  assert(!p.uniforms.some((u) => u.name === 'fineSurface'))
})

test('mirror clipping uses a pipeline override without dropping independent cutouts', () => {
  const program = {
    defines: {},
    vert: 'void main(){gl_Position=vec4(position,1.);}',
    frag: `uniform bool reflected;
      uniform float coverage;
      void main(){
        if(reflected && gl_FragCoord.y<1.)discard;
        if(coverage<.5)discard;
        gl_FragColor=vec4(!reflected ? 1. : coverage);
      }`,
  }
  const p = compile(program)
  assert.equal(p.mirrorVariant, true)
  assert.match(p.fragment, /@id\(0\) override mirrorPass: bool/)
  assert.equal(p.fragment.match(/discard;/g).length, 2)
  assert.deepEqual(
    p.uniforms.map((u) => u.name),
    ['coverage'],
  )
  // Do not specialize a value that also affects vertex transformations.
  program.vert = 'uniform bool reflected; void main(){gl_Position=vec4(position, reflected ? 2. : 1.);}'
  const shared = compile(program)
  assert(!shared.mirrorVariant)
  assert(shared.uniforms.some((u) => u.name === 'reflected'))
  assert.doesNotMatch(shared.fragment, /override mirrorPass/)
})
