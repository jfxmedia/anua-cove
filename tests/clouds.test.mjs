import assert from 'node:assert/strict'
import test from 'node:test'
import { LinearFilter, RepeatWrapping, Vector3 } from 'three'
import { atmosphere, skyDome } from '../src/atmosphere.js'
import { cloudNoise, sampleCloudNoise } from '../src/cloud-noise.js'
import { cloudField, cloudTransmission } from '../src/clouds.js'
import { rng } from '../src/coast.js'
import { covePose } from '../tools/cove-start.mjs'
import { compile } from '../tools/gpu-shaders.mjs'

const beach = { x: covePose[0], z: covePose[1] }

test('the sunlight probe interpolates the wrapped volume at GPU texel centres and seams', () => {
  const texture = cloudNoise()
  const { data, width: n } = texture.image
  assert(texture.isData3DTexture && !texture.generateMipmaps)
  assert.equal(texture.minFilter, LinearFilter)
  for (const wrap of [texture.wrapS, texture.wrapT, texture.wrapR]) assert.equal(wrap, RepeatWrapping)
  for (let channel = 0; channel < 4; channel++) {
    let corner = 0
    for (const z of [0, n - 1]) for (const y of [0, n - 1]) for (const x of [0, n - 1]) {
      const value = data[4 * (x + n * (y + n * z)) + channel] / 255
      assert.equal(sampleCloudNoise((x + .5)/n, (y + .5)/n, (z + .5)/n, channel), value)
      corner += value / 8
    }
    assert(Math.abs(sampleCloudNoise(-1, 0, 2, channel) - corner) < 1e-12)
  }
  texture.dispose()
})

test('the same air parcel grows and dissipates, with wind shear and reproducible seeks', () => {
  const field = cloudField(3259382345)
  const ray = new Vector3(0, 1, 0)
  const travel = { x: 0, y: 0 }
  const sample = (t, moisture = .7) => {
    travel.x = .21 * t
    travel.y = -.075 * t
    field.update(t, travel, moisture, 0, { x: 35 * travel.x, z: 35 * travel.y })
    return cloudTransmission(field, ray)
  }
  // Follow the large lobes at wind speed. A sliding, frozen panorama
  // would give a constant reading along this path.
  const start = sample(0), values = []
  for (let t = 0; t < 1800; t += 5) values.push(sample(t))
  const darkest = Math.min(...values), peak = values.indexOf(darkest)
  assert(darkest < .35 && values.slice(0, peak).includes(1) && values.slice(peak).includes(1))
  assert(sample(peak * 5, 0) > darkest)
  assert.equal(sample(0), start)
})

test('the storm removes the directional beam, keeps diffuse light and clears without resetting the sky', () => {
  const { u, clock } = atmosphere(0)
  function sample(t, hour = 12) {
    u.t.value = t
    clock(hour, beach)
    return { direct: u.direct.value.r, fill: u.ambient.value.g, body: u.cloudBody.value.toArray() }
  }
  for (const h of [0, 8.5, 12, 17.8]) {
    const sun = sample(150, h), storm = sample(300, h)
    assert(sun.direct > 0 && storm.direct === 0 && storm.fill > 0)
    assert(sample(340, h).direct > 0)
    assert.deepEqual(sample(300, h), storm)
    assert.notDeepEqual(sample(660, h).body, storm.body)
  }
  const clear = sample(150), dim = sample(314)
  assert(dim.direct > 0 && dim.direct < clear.direct)
  assert(dim.fill > clear.fill)
  assert(sample(300).fill < clear.fill)
})

test('unequal cloud cover on opposite horizons cannot flash the fill at sunset', () => {
  const { u, clock } = atmosphere(0)
  u.t.value = 17
  const sample = h => {
    clock(h, beach)
    return [...u.ambient.value.toArray(), ...u.horizon.value.toArray()]
  }
  for (const hour of [6, 18]) {
    const before = sample(hour - .000001), after = sample(hour + .000001)
    assert(before.every((v, i) => Math.abs(v - after[i]) < .00001))
  }
})

test('sun dominates daylight across seeds while dry clouds can still cross the whole disc', () => {
  const random = rng(1393)
  let sunny = 0, samples = 0, shadow = 0, haze = 0
  const visits = new Set()
  for (let i = 0; i < 32; i++) {
    const { u, clock } = atmosphere(Math.floor(random() * 2 ** 32))
    const field = { body: u.cloudBody.value, edge: u.cloudEdge.value }
    for (let t = 0; t < 10800; t += 17) {
      u.t.value = t
      clock(6 + t / 900, beach)
      if (!t) visits.add(field.body.toArray().join(','))
      const beam = cloudTransmission(field, u.sun.value) * (1 - .22 * u.rainState.value.w)
      assert(beam >= 0 && beam <= 1)
      samples++
      if (beam >= .5) sunny++
      if (t % 360 < 250 && field.edge.w === 0) {
        if (beam === 0) shadow++
        if (beam > .1 && beam < .8) haze++
      }
    }
  }
  assert.equal(visits.size, 32)
  assert(shadow && haze)
  assert(sunny / samples > .86 && sunny / samples < .94, sunny / samples)
})

test('the dome and mirror use a single volume binding and keep the sky at far depth', () => {
  const { material: m } = skyDome({})
  assert.equal(m.depthWrite, false)
  assert.match(m.vertexShader, /gl_Position=p.xyww/)
  assert.match(m.fragmentShader, /reflected\?0\.:1\./)
  const shader = compile({ defines: m.defines, vert: m.vertexShader, frag: m.fragmentShader })
  assert.deepEqual(shader.textures.map(t => [t.name, t.type]), [
    ['twilightMap', 'sampler3D'], ['skyMap', 'sampler3D'],
  ])
  assert.match(shader.fragment, /textureSampleLevel\(img_skyMap/)
})
