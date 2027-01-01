import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import { Vector2, Vector4 } from 'three'
import { atmosphere } from '../src/atmosphere.js'
import { forestWeather } from '../src/forest-weather.js'
import { offshoreWind } from '../src/sea-wind.js'
import { leafWeather } from '../src/leaf-weather.js'
import { makeSurface } from '../src/surfaces.js'
import { compile } from '../tools/gpu-shaders.mjs'
import { textureRequirements } from '../gpu/texture-limits.js'
import { leafWater, side } from '../tools/leaf-water.mjs'

function sample(h, t = 0) {
  const state = new Vector4(), drift = new Vector2()
  const humidity = forestWeather(h, t, state, drift)
  return { state, drift, humidity }
}

test('cool hours condense water, warm hours dry out and crossing midnight does not reset the air', () => {
  const { u, clock } = atmosphere(null)
  const read = hour => {
    clock(hour)
    return u.forestWeather.value.clone()
  }
  const dawn = read(6.4), noon = read(12), dusk = read(17.8)
  assert(dawn.x > dusk.x && dusk.x > noon.x + .45)
  assert(dawn.y > dusk.y && dusk.y > noon.y + .15)
  u.t.value = 420
  assert.notDeepEqual(read(6.4), dawn)
  u.t.value = 0
  assert.deepEqual(read(6.4), dawn)
  for (const h of [0, 6, 18, 24]) {
    assert(read(h + .00001).sub(read(h - .00001)).length() < .0001)
  }
})

test('fog clears and returns at a fixed hour, leaving water on still damp leaves', () => {
  let peak = 0, clear = 1, residual = 0
  for (let t = 0; t < 1200; t += 2) {
    const { state, humidity } = sample(8.5, t)
    assert(state.toArray().every(v => v >= 0 && v <= 1))
    assert(humidity >= .19 && humidity <= 1.421)
    peak = Math.max(peak, state.y)
    clear = Math.min(clear, state.y)
    if (state.y < .03) residual = Math.max(residual, state.x)
  }
  assert(peak > .75 && clear < .03 && residual > .40)
})

test('the advected mist follows the same breeze even after a long session or a time jump', () => {
  for (const t of [0, 40, 77, 600, 24000]) {
    const wind = offshoreWind(t, {})
    const d = sample(6, t + .001).drift.sub(sample(6, t - .001).drift).multiplyScalar(500)
    assert(Math.abs(d.x - (.21 * wind.x + .075 * wind.y)) < 1e-7)
    assert(Math.abs(d.y - (-.075 * wind.x + .21 * wind.y)) < 1e-7)
  }
})

test('reproducible drop tile stores curved normals, thickness and varied formation thresholds', async () => {
  const { data, info } = await sharp('public/assets/leaf-water.png').raw().toBuffer({ resolveWithObject: true })
  assert.deepEqual([info.width, info.height, info.channels], [side, side, 4])
  assert(data.equals(leafWater()))
  let full = 0, early = 0, curved = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 2] < 18) continue
    full++
    if (data[i + 3] < 110) early++
    if (Math.hypot(data[i] - 128, data[i + 1] - 128) > 24) curved++
  }
  assert(full > side * side * .10 && full < side * side * .5)
  assert(early > .03 * full && early < .50 * full && curved > .65 * full)
})

test('plant finishes keep the dry scan and add one filtered water sample only to lit leaves', () => {
  const shader = m => compile({ defines: m.defines, vert: m.vertexShader, frag: m.fragmentShader })
  const u = { multisample: { value: true } }
  const ids = 'coastal-leaf frond parlor pachira ramon ridge blade musa epiphyte monstera quequeste arum fern calathea bloom sward grass'.split(' ')
  assert.deepEqual(Object.keys(leafWeather).sort(), ids.sort())
  assert(leafWeather.frond[0] < leafWeather.parlor[0] && leafWeather.fern[2] < leafWeather.monstera[2])
  for (const id of ids) {
    const flags = ['FOLIAGE', 'DOUBLE', 'LOCAL_COLOR', 'FLEX']
    if (['grass', 'blade', 'musa', 'frond', 'bloom'].includes(id)) flags.push(id.toUpperCase())
    if (id === 'coastal-leaf') flags.push('COAST_PALM')
    const normal = (id === 'grass' ? 'sward' : id) + '-n'
    const textures = { [normal]: {}, 'leaf-water': {} }
    const m = makeSurface(u, textures, id, flags)
    const f = m.uniforms
    assert.deepEqual([...f.leafFinish.value, ...f.dropScale.value], leafWeather[id])
    assert.equal(f.normalTex.value, textures[normal])
    assert.equal(f.leafWater.value, textures['leaf-water'])
    const lit = shader(m), limits = textureRequirements([lit])
    assert(limits.maxSampledTexturesPerShaderStage <= 16 && limits.maxSamplersPerShaderStage <= 16)
    assert.equal(lit.fragment.match(/textureSampleGrad\(img_leafWater,/g)?.length, 1, id)
    assert(!shader(m.sunPass).textures.some(t => t.name === 'leafWater'))
  }
  const stem = makeSurface(u, {}, 'blade', ['FOLIAGE', 'FLEX', 'STALK'])
  assert(!shader(stem).textures.some(t => t.name === 'leafWater'))
})
