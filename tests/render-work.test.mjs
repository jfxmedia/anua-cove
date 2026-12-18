import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { rayReach } from '../src/caustics.js'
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

test('sunlight tile bounds include refraction on steep and back-facing waves', () => {
  assert.equal(rayReach(0), 1 / 0.36)
  assert(rayReach(0.89, 0.1) < rayReach(0.89))
  for (let i = 0; i <= 64; i++) {
    const y = i / 64
    const incident = new T.Vector3(-Math.sqrt(1 - y * y), -y, 0)
    for (const x of [-100, -3, -1, 0, 1, 3, 100]) {
      for (const z of [0, 0.5, 2, 40]) {
        const normal = new T.Vector3(x, 1, z).normalize()
        // GLSL refract(I, N, eta) with the projector's air-to-water ratio.
        const eta = 1 / 1.333
        const dot = normal.dot(incident)
        const k = 1 - eta * eta * (1 - dot * dot)
        const ray = incident
          .clone()
          .multiplyScalar(eta)
          .addScaledVector(normal, -eta * dot - Math.sqrt(k))
        const horizontal = Math.hypot(ray.x, ray.z)
        for (const slope of [0, 0.1, 0.5, 2]) {
          const travel = horizontal / Math.max(0.36, -ray.y - horizontal * slope)
          assert(travel <= rayReach(y, slope) + 1e-10)
          assert(travel <= rayReach(y) + 1e-10)
        }
      }
    }
  }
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
