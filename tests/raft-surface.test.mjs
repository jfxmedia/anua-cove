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
  const maps = textures.map((t) => t.name)
  for (const key of ['depth', 'poolMap', 'wavelets', 'islandSky', 'movingTex', 'shadowTex'])
    assert(maps.includes(key), key)
  assert(maps.length <= 7)
  assert(!frag.slice(frag.lastIndexOf('void main')).includes('grit') && !maps.includes('shoreBubbles'))
  assert(!geometry.attributes.axis)
  assert.equal(geometry.index.count / 3, 21)
  const pos = geometry.attributes.position
  assert(Array.from({ length: pos.count }, (_, i) => pos.getY(i)).some((y) => y > 0.99))
  assert.match(frag, /reflect\(-eye,n\)/)
  assert.match(frag, /gl_FragCoord.z>texelFetch\(depth/)
  assert.match(frag, /sat\(foamAmount\)/)
})

test('caps keep independent sizes and packing, and release all slots on a reset', () => {
  const p = { x: 12.7, y: 0.51, z: 21, radius: 0.007, pack: 0.65, seed: 0.33, alpha: 0.47 }
  const active = [p]
  const field = { step: () => active, reset() {}, stats: {} }
  const { mesh, step, reset } = raftSurface(new Scene(), {}, {}, field)
  const g = mesh.geometry
  const { film, anchor } = g.attributes
  step(0, {})
  assert(mesh.visible && g.instanceCount === 1)
  assert.equal(anchor.getW(0), Math.fround(0.007))
  assert.equal(film.getX(0), Math.fround(0.47))
  assert.equal(film.getY(0), Math.fround(0.65))
  active.push({ ...p, radius: 0.0025, pack: 0, seed: 0.2, pop: 0.5 })
  step(0.02, {})
  assert.equal(g.instanceCount, 2)
  assert.equal(anchor.getW(1), Math.fround(0.0025))
  assert.equal(film.getY(1), 0)
  assert.equal(film.getW(0), 0)
  assert.equal(film.getW(1), 0.5)
  assert.equal(film.getZ(0), Math.fround(0.33))
  while (active.length < raftCapacity) active.push(p)
  step(0.1, {})
  assert.equal(g.instanceCount, raftCapacity)
  for (const a of [film, anchor]) assert(a.array.every(Number.isFinite) && a.count === raftCapacity)
  active.length = 0
  step(0.12, {})
  assert(!mesh.visible && g.instanceCount === 0)
  active.push(p)
  step(0.2, {})
  reset()
  assert(!mesh.visible && g.instanceCount === 0)
})
