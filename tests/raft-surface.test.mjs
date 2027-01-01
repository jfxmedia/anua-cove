import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from 'three'
import { compile } from '../tools/gpu-shaders.mjs'
import { motionTag } from '../gpu/motion-inputs.js'
import { raftSurface } from '../src/raft-surface.js'
import { raftCapacity } from '../src/rock-rafts.js'

test('rock foam follows resolved pool and wake heights in one clipped, reactive batch', () => {
  const scene = new Scene()
  const { mesh } = raftSurface(scene, {}, {})
  assert.deepEqual(scene.children, [mesh])
  const { geometry, material } = mesh
  assert(!mesh.visible && geometry.instanceCount === 0)
  assert(material.transparent && material.depthTest && !material.depthWrite)
  assert.equal(motionTag(mesh), 0)
  const { defines, vertexShader: vert, fragmentShader: frag } = material
  const { attributes, textures } = compile({ defines, vert, frag })
  for (const name of attributes) assert(geometry.attributes[name], name)
  const maps = textures.map(t => t.name)
  for (const key of ['depth', 'shoreBubbles', 'poolMap', 'wavelets', 'islandSky', 'movingTex', 'shadowTex'])
    assert(maps.includes(key), key)
  assert(maps.length <= 8)
  assert.match(frag, /gl_FragCoord.z<=texelFetch\(depth/)
  assert.match(frag, /sat\(foamAmount\)/)
})

test('split rafts preserve projected area, keep stable grain, and release all slots on a reset', () => {
  const p = {x: 12.7, y: .51, z: 21, angle: 1.6, radius: .075, aspect: 2.1, air: .65, seed: .33, alpha: .47}
  const active = [p]
  const field = {step: () => active, reset() {}, stats: {}}
  const { mesh, step, reset } = raftSurface(new Scene(), {}, {}, field)
  const g = mesh.geometry
  const {axis, film, anchor} = g.attributes
  step(0, {})
  assert(mesh.visible && g.instanceCount === 1)
  assert.equal(anchor.getW(0), Math.fround(.47))
  assert.equal(film.getX(0), Math.fround(.65))
  const area = axis.getZ(0) * axis.getW(0)
  assert(Math.abs(area - p.radius ** 2) < 1e-9)
  p.radius /= Math.SQRT2
  active.push({...p, angle: -.31, aspect: 1.3, seed: .2})
  step(.02, {})
  assert.equal(g.instanceCount, 2)
  assert(Math.abs(axis.getZ(0) * axis.getW(0) + axis.getZ(1) * axis.getW(1) - area) < 1e-9)
  assert.equal(film.getY(0), Math.fround(.33))
  while (active.length < raftCapacity) active.push(p)
  step(.1, {})
  assert.equal(g.instanceCount, raftCapacity)
  for(const a of [axis, film, anchor]) assert(a.array.every(Number.isFinite) && a.count === raftCapacity)
  active.length = 0
  step(.12, {})
  assert(!mesh.visible && g.instanceCount === 0)
  active.push(p)
  step(.2, {})
  reset()
  assert(!mesh.visible && g.instanceCount === 0)
})
