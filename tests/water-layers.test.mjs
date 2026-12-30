import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { bindWaterLayers, particleMarkers } from '../src/water-layers.js'
import { verticesPerPatch } from '../gpu/breaker-kernel.js'

function menu(storage) {
  const inputs = {}
  let state
  bindWaterLayers((id) => (inputs[id] = {}), storage, (layers) => { state = { ...layers } })
  return {
    inputs,
    read: () => state,
    change(id, checked) {
      inputs[id].checked = checked
      inputs[id].onchange()
    },
  }
}

test('water layers persist independently, including all hidden and all visible', () => {
  const data = new Map()
  const storage = { getItem: (k) => data.get(k), setItem: (k, value) => data.set(k, value) }
  const controls = menu(storage)
  assert.deepEqual(controls.read(), { surface: true, mesh: false, particles: false, particleEffects: true })
  for (let i = 0; i < 8; i++) {
    const expected = { surface: !!(i & 1), mesh: !!(i & 2), particles: !!(i & 4), particleEffects: true }
    controls.change('waterSurface', expected.surface)
    controls.change('waterMesh', expected.mesh)
    controls.change('waterParticles', expected.particles)
    assert.deepEqual(controls.read(), expected)
    assert.deepEqual(menu(storage).read(), expected)
  }
  assert.equal(data.size, 1)
})

test('old marker preferences survive the master switch and reloads', () => {
  let saved = JSON.stringify({ surface: false, mesh: true, particles: true })
  const storage = { getItem: () => saved, setItem: (_, value) => { saved = value } }
  const controls = menu(storage)
  assert(controls.inputs.waterParticleEffects.checked)
  assert(controls.inputs.waterParticles.checked)
  controls.change('waterParticleEffects', false)
  const restored = menu(storage)
  assert(restored.inputs.waterParticles.disabled)
  assert(!restored.inputs.waterParticles.checked)
  assert.deepEqual(restored.read(), {
    surface: false, mesh: true, particles: true, particleEffects: false,
  })
  restored.change('waterParticleEffects', true)
  assert(!restored.inputs.waterParticles.disabled)
  assert(restored.inputs.waterParticles.checked)
  assert.equal(restored.read().surface, false)
})

test('unavailable or corrupt browser storage leaves all three switches usable', () => {
  const denied = () => { throw Error('denied') }
  for (const storage of [undefined, { getItem: denied, setItem: denied },
    { getItem: () => '{' }, { getItem: () => '{"mesh":"false"}' }]) {
    const controls = menu(storage)
    assert.equal(controls.read().mesh, false)
    controls.change('waterMesh', true)
    assert.deepEqual(controls.read(), { surface: true, mesh: true, particles: false, particleEffects: true })
  }
})

test('markers reuse live buffers and reject inactive and out-of-view drops', () => {
  const scene = new T.Scene()
  const geometry = new T.BufferGeometry()
  for (const [name, size] of Object.entries({
    position: 3, radius: 1, drop: 2, bead: 3, parcel: 4, center: 4, state: 3, film: 3,
  })) geometry.setAttribute(name, new T.BufferAttribute(new Float32Array(verticesPerPatch * size), size))
  const source = new T.Points(geometry)
  geometry.setDrawRange(0, 1)
  geometry.attributes.position.setX(0, -1)
  geometry.attributes.position.setX(1, 1)
  const caps = new T.Mesh(geometry.clone())
  caps.geometry.instanceCount = 3
  const jetFoam = { surface: caps, bubbles: caps, suds: caps }
  caps.geometry.attributes.parcel.setX(0, 1)
  const breakers = { count: 1 }
  const draw = particleMarkers(scene, {}, {
    spray: source, air: source, stream: source, haze: source, dew: source, sheet: source, caps, jetFoam, breakers,
  })
  const get = (kind) => scene.getObjectByName('Water markers · ' + kind)
  const view = { containsPoint: (p) => p.x > 0 }
  draw(true, view)
  assert.equal(get('spray').visible, false)
  assert.equal(get('foam').geometry.drawRange.count, 3)
  for (const kind of ['cascade foam', 'plunge suds', 'plunge air']) {
    assert.equal(get(kind).geometry.drawRange.count, 3)
    assert.equal(get(kind).geometry.attributes.position, caps.geometry.attributes.parcel)
  }
  assert.equal(get('foam').geometry.attributes.position, caps.geometry.attributes.parcel)
  assert.equal(get('breakers').geometry.drawRange.count, verticesPerPatch)
  assert.equal(get('breakers').geometry.attributes.position, geometry.attributes.position)
  geometry.setDrawRange(0, 2)
  caps.visible = false
  breakers.count = 0
  draw(true, view)
  assert.equal(get('stream').visible, true)
  assert.equal(get('spray').geometry.drawRange.count, 2)
  assert.equal(get('foam').visible, false)
  assert.equal(get('breakers').visible, false)
  draw(false)
  assert(scene.children.every((o) => !o.visible))
})
