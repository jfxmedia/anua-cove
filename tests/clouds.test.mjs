import { rainBeam } from '../src/shower-field.js'
import { showerAt, visitWeather, replayWeather } from '../src/rain-cycle.js'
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
    return { direct: u.direct.value.r, fill: u.ambient.value.g, t, stormCell: u.stormCell.value.toArray(), body: u.cloudBody.value.toArray() }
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
  assert.equal(dim.fill, clear.fill)
  assert.equal(sample(300).fill, clear.fill)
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

test('sun dominates daylight across seeds while dry clouds can still cross the whole disc', test => {
  test.after(replayWeather)
  const random = rng(1393)
  let sunny = 0, samples = 0, shadow = 0, haze = 0
  const visits = new Set()
  for (let i = 0; i < 32; i++) {
    const seed = Math.floor(random() * 2 ** 32)
    const { u, clock } = atmosphere(seed)
    const visit = visitWeather(seed)
    const field = { body: u.cloudBody.value, edge: u.cloudEdge.value,
      lift: u.cloudLift.value, deck: u.cloudDeck.value, stormCell: u.stormCell.value }
    for (let t = 0; t < 10800; t += 17) {
      u.t.value = t
      visit(t, 6 + t / 900)
      clock(6 + t / 900, beach)
      if (!t) visits.add(field.body.toArray().join(','))
      const beam = cloudTransmission(field, u.sun.value) * rainBeam(showerAt(t, beach.x, beach.z))
      assert(beam >= 0 && beam <= 1)
      samples++
      if (beam >= .5) sunny++
      if (!u.rainState.value.x && field.edge.w === 0) {
        if (beam === 0) shadow++
        if (beam > .1 && beam < .8) haze++
      }
    }
  }
  assert.equal(visits.size, 32)
  assert(shadow && haze)
  assert(sunny / samples > .90 && sunny / samples < .96, sunny / samples)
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

test('the same moist columns deepen before dawn and leave separate sheets above clear air', () => {
  const random = rng(1197), layers = new Vector3()
  const samples = Array.from({ length: 20 }, () => cloudField(Math.floor(random() * 2 ** 32)))
  const directions = Array.from({ length: 256 }, (_, i) => {
    const y = .15 + .85 * i / 255, r = Math.sqrt(1 - y * y)
    return new Vector3(r * Math.cos(2.4 * i), y, r * Math.sin(2.4 * i))
  })
  function observe(hour, moisture) {
    let detached = 0, overlapping = 0, cirrus = 0, clear = 0, depth = 0, base = 0
    for (const field of samples) {
      field.update(70, { x: 14, y: -5 }, moisture, 0, beach, hour)
      depth += field.lift.x
      assert(field.lift.x >= 495 && field.lift.x <= 1085)
      for (const v of directions) {
        const beam = cloudTransmission(field, v, layers)
        assert(beam >= 0 && beam <= 1)
        if (layers.x > .1) base++
        if (layers.y > .08 && layers.x < .01) detached++
        if (layers.y > .08 && layers.x > .1) overlapping++
        if (layers.z > .02 && layers.x + layers.y === 0) cirrus++
        if (beam === 1) clear++
        if (beam > .025) assert(Math.abs(beam - Math.exp(-layers.x - layers.y - layers.z)) < 1e-10)
      }
    }
    return { detached, overlapping, cirrus, clear, depth, base }
  }
  const dawn = observe(4, .72), noon = observe(12, .72), dry = observe(4, 0)
  assert(dawn.depth > noon.depth && dawn.depth > dry.depth)
  assert(dawn.detached > noon.detached && dawn.detached > dry.detached)
  assert(dawn.overlapping && dawn.cirrus && dawn.clear && dawn.base > dry.base)
  assert.deepEqual(observe(4, .72), dawn)
})

test('cloud motion stays continuous across tile seams and the long-visit day boundary', () => {
  const field = cloudField(3701), ray = new Vector3(), layers = new Vector3()
  const read = t => {
    field.update(t, { x: .21 * t, y: -.075 * t }, .8, 0, beach, t / 900 % 24)
    return Array.from({ length: 72 }, (_, i) => {
      ray.set(Math.cos(i * 2.4), .12 + i / 40, Math.sin(i * 2.4)).normalize()
      cloudTransmission(field, ray, layers)
      return layers.toArray()
    }).flat()
  }
  const start = read(21600)
  const seam = 21600 + field.body.x * 2039 / (35 * .21)
  for (const t of [21600, seam]) {
    const before = read(t - .001), after = read(t + .001)
    assert(before.some((x, i) => x !== after[i]))
    assert(before.every((x, i) => Math.abs(Math.exp(-x) - Math.exp(-after[i])) < .005))
  }
  assert.deepEqual(read(21600), start)
})

test('water left aloft can drift past a new gap without restarting rain or lowering the base', () => {
  const field = cloudField(73), ray = new Vector3(), layers = new Vector3()
  const sample = remnants => {
    field.update(400, { x: 84, y: -30 }, .35, 0, beach, 15, remnants)
    const depth = []
    for (let i = 0; i < 384; i++) {
      ray.set(Math.cos(i * 2.4), .12 + i / 220, Math.sin(i * 2.4)).normalize()
      cloudTransmission(field, ray, layers)
      depth.push(layers.toArray())
    }
    return depth
  }
  const dry = sample(0), after = sample(.89)
  assert.equal(field.edge.w, 0)
  assert(after.some(([low, sheet], i) => low === 0 && sheet > dry[i][1] + .2))
  assert(after.every(([low, , ice], i) => low === dry[i][0] && ice === dry[i][2]))
  assert.deepEqual(sample(0), dry)
})
