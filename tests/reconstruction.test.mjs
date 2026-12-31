import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3, PerspectiveCamera, Vector4, Matrix4, WebGLRenderTarget, DepthTexture, Object3D, Mesh } from 'three'
import {
  reconstruction,
  reconstructionJitter,
  reconstructionPhases,
  historyBytes,
  reconstructionSource,
  reconstructionWGSL,
} from '../gpu/reconstruction.js'

import { lightField } from '../src/light-field.js'
import { compile } from '../tools/gpu-shaders.mjs'
import { textureStore } from '../gpu/textures.js'
import { reconstructionMode } from '../src/renderer.js'
import { readResolution } from '../src/resolution.js'

test('8 jitter phases are unique, subpixel bounded and periodically repeat', () => {
  const seq = Array.from({ length: 8 }, (_, i) => reconstructionJitter(i))
  assert.equal(new Set(seq.map((p) => p.join(','))).size, 8)
  for (const p of seq) assert(p.every((x) => x >= -0.5 && x < 0.5))
  assert.deepEqual(reconstructionJitter(8), seq[0])
})

test('scale-dependent sampling covers each cycle and stays bounded after rounding', () => {
  for (const [width, count] of [[100, 8], [85, 11], [75, 14], [67, 18], [50, 32], [49, 32]]) {
    for (const mode of ['advanced', 'linear', 'neural']) {
      assert.equal(reconstructionPhases(width, 100, mode), count)
      const cycle = Array.from({ length: count }, (_, i) => reconstructionJitter(i, count))
      assert.equal(new Set(cycle.map(pair => pair.join(','))).size, count)
      assert.deepEqual(reconstructionJitter(count, count), cycle[0])
      assert(cycle.flat().every(x => Math.abs(x) <= .5))
    }
    assert.equal(reconstructionPhases(width, 100, 'classic'), 8)
  }
})

test('jitter offsets projected UV by exactly the requested fraction of an input pixel', () => {
  const camera = new PerspectiveCamera(65, 809 / 1465, 0.035, 425)
  const nominal = camera.projectionMatrix.clone()
  const p = new Vector4(0.48, -0.3, -2.7, 1)
  const a = p.clone().applyMatrix4(nominal)
  for (let i = 0; i < 8; i++) {
    const pair = reconstructionJitter(i),
      j = [pair[0] / 809, pair[1] / 1465]
    camera.projectionMatrix.copy(nominal)
    camera.projectionMatrix.elements[8] -= 2 * j[0]
    camera.projectionMatrix.elements[9] -= 2 * j[1]
    const b = p.clone().applyMatrix4(camera.projectionMatrix)
    assert(Math.abs((b.x / b.w - a.x / a.w) * 0.5 - j[0]) < 1e-9)
    assert(Math.abs((b.y / b.w - a.y / a.w) * 0.5 - j[1]) < 1e-9)
    assert.equal(a.z / a.w, b.z / b.w)
  }
})

test('color at output and depth/class at input avoid an extra motion field', () => {
  assert.equal(historyBytes(809, 1465, 1079, 1953), 26339776)
  const old = 16 * 809 * 1465 + 8 * 1079 * 1953
  assert(historyBytes(809, 1465, 1079, 1953) < old)
})

test('direct and tiled resolves compile with the same bindings and synchronize before leaving edge groups', async () => {
  const { translate } = await import('naga-wasm')
  const direct = reconstructionSource()
  const tiled = reconstructionSource(true)
  assert.equal(direct, reconstructionWGSL)
  const bindings = source => source.split('\n').filter(line => line.includes('@binding('))
  assert.deepEqual(bindings(tiled), bindings(direct))
  assert(!direct.includes('workgroupBarrier'))
  assert(tiled.includes('workgroupBarrier();'))
  assert(tiled.indexOf('workgroupBarrier();') < tiled.indexOf('if(any(gid.xy>=size))'))
  for (const source of [direct, tiled, reconstructionSource(false, true), reconstructionSource(true, true)]) {
    assert.deepEqual(bindings(source), bindings(direct))
    assert.equal(source.includes('fn neuralSpatial('), !source.includes('fn reconstructionFilter('))
    assert(!source.includes('records['))
    const words = translate({ from: 'wgsl', source, to: 'spirv' })
    assert.equal(words[0], 0x07230203)
  }
})

test('cooperative input tiles cover both taps at every jitter phase and partial workgroup', () => {
  const f = Math.fround
  // Check each axis independently, including upscaling a single texel and
  // the native AA case where a rounded whole-pixel crossing needs ten slots.
  let widest = 0
  const axes = [[1, 1], [1, 2], [7, 9], [9, 13], [723, 1079], [1309, 1953], [1920, 3840], [1953, 1953], [3840, 3840]]
  for (const [dim, size] of axes) {
    const phases = reconstructionPhases(dim, size, 'advanced')
    for (let i = 0; i < phases; i++) for (const jitter of reconstructionJitter(i, phases)) {
      const shift = f(jitter / dim)
      const base = at => Math.floor(f(f(f(f((at + .5) / size) + shift) * dim) - .5))
      for (let start = 0; start < size; start += 8) {
        const end = Math.min(start + 7, size - 1)
        const first = base(start), last = base(end) + 1
        widest = Math.max(widest, last - first + 1)
        for (let at = start; at <= end; at++) {
          const tap = base(at)
          assert(tap >= first && tap + 1 <= last)
        }
      }
    }
  }
  assert.equal(widest, 10)
})

test('matched one-sample PC and handheld trials need both switches and respect existing profiles', () => {
  const selected = (query, storage) => reconstructionMode(new URLSearchParams(query), storage)
  for (const query of [
    '',
    'temporal=1',
    'upscale=reconstruct',
    'upscale=spatial&msaa=1',
    'msaa=1',
    'upscale=control&msaa=4',
  ]) {
    assert.equal(selected(query), null)
  }
  for (const name of ['reconstruct', 'control']) {
    const query = 'upscale=' + name + '&msaa=1'
    assert.deepEqual(selected(query), { name, initialScale: 75 })
    assert.equal(
      selected(query, {
        getItem() {
          throw Error('Storage unavailable')
        },
      }).initialScale,
      75,
    )
    for (const saved of ['100', '80', '67', 'auto']) {
      const storage = { getItem: (key) => (key === 'anua.renderScale' ? saved : null) }
      const trial = selected(query, storage)
      assert.equal(trial.initialScale, null)
      for (const touch of [true, false])
        assert.equal(
          trial.initialScale ?? readResolution(storage, touch),
          readResolution(storage, touch),
        )
    }
  }
})

function temporalFixture(search = '') {
  globalThis.GPUTextureUsage = {
    RENDER_ATTACHMENT: 1,
    TEXTURE_BINDING: 2,
    STORAGE_BINDING: 4,
    COPY_SRC: 8,
  }
  globalThis.GPUBufferUsage = { UNIFORM: 16, COPY_DST: 32 }
  const writes = [],
    imagesMade = [],
    dispatches = []
  let activePipeline
  const device = {
    createTexture(options) {
      const t = {
        ...options,
        dimension: '2d',
        mipLevelCount: 1,
        destroy: () => {
          t.destroyed = true
        },
        createView: (options) => ({ texture: t, options }),
      }
      imagesMade.push(t)
      return t
    },
    createShaderModule: ({ code }) => ({ code }),
    createComputePipeline: ({ compute }) => ({ module: compute.module, getBindGroupLayout: () => ({}) }),
    createSampler: (options) => options,
    createBuffer: () => ({ destroy() {} }),
    createBindGroup: (options) => options,
    queue: { writeBuffer: (_buffer, _offset, data) => writes.push(data.slice()) },
  }
  const pending = () => ({
    beginComputePass: () => ({
      setPipeline(pipeline) { activePipeline = pipeline },
      setBindGroup() {},
      dispatchWorkgroups: (x, y) => dispatches.push([x, y]),
      end() {},
    }),
  })
  const images = textureStore(device, () => {})
  const base = new WebGLRenderTarget(100, 84),
    composite = new WebGLRenderTarget(100, 84)
  base.depthTexture = new DepthTexture(100, 84)
  const hull = new Mesh(),
    stone = new Mesh(),
    copy = new Object3D()
  const previousLocation = globalThis.location
  globalThis.location = { search }
  let effect
  try {
    effect = reconstruction(device, images, pending, base, composite, hull, stone, () => {})
  } finally {
    if (previousLocation === undefined) delete globalThis.location
    else globalThis.location = previousLocation
  }
  return { writes, imagesMade, dispatches, images, base, composite, hull, stone, copy, effect,
    get activePipeline() { return activePipeline } }
}

test('aligned history trial requires an unchanged nominal camera and cannot use rigid object history directly', async () => {
  const { effect, writes, base, composite, copy, hull, stone } = temporalFixture('?resolveStill=1')
  const w = 809, h = 1465, ow = 1079, oh = 1953
  const camera = new PerspectiveCamera(65, ow / oh, .035, 1100)
  camera.position.set(302, 121, 34)
  camera.rotation.set(-.23, 1.17, 0, 'YXZ')
  base.setSize(w, h)
  composite.setSize(w, h)
  effect.resize(w, h, ow, oh, copy)
  assert(effect.stationary)
  const { translate } = await import('naga-wasm')
  for (const tiled of [false, true]) for (const spatial of [false, true]) {
    const control = reconstructionSource(tiled, spatial)
    const trial = reconstructionSource(tiled, spatial, true)
    assert(!control.includes('history=previousTap(at,historyTag)'))
    assert.match(trial,/f.policy.z>1.&&tag!=2u&&tag!=3u&&all\(deltaPx==vec2f\(0.\)\)/)
    assert.match(trial,/history=previousTap\(at,historyTag\)/)
    assert.equal(translate({ from: 'wgsl', source: trial, to: 'spirv' })[0], 0x07230203)
  }
  const draw = (i, depth = -1) => {
    camera.updateMatrixWorld()
    effect.begin(camera, i / 60)
    effect.draw(i / 60, 12, camera,
      new Matrix4().multiplyMatrices(camera.matrixWorld,camera.projectionMatrixInverse), depth)
    effect.finish(camera)
    return writes.at(-1)[50]
  }
  assert.equal(draw(0), 0)
  assert.equal(draw(1), 2)
  // On the phone grid, a still eye maps every jittered current sample to
  // the same nominal output pixel. Check the f32 uploaded matrix and
  // rounded coordinates at several depths and positions.
  const data = writes.at(-1)
  const transform = new Matrix4().fromArray(data)
  const f = Math.fround
  for (const d of [.1, .5, .9, .99, .999]) {
    for (const x of [0, 13, 539, 901, 1078]) for (const y of [0, 7, 977, 1464, 1952]) {
      const uv = [f((x+.5)/ow), f((y+.5)/oh)]
      const dims = [w, h]
      const s = uv.map((u, i) => f((Math.min(dims[i]-1, Math.max(0,
        Math.floor(f(f(u+data[52+i])*dims[i]))))+.5)/dims[i]))
      const old = new Vector4(f(2*s[0]-1),f(2*s[1]-1),f(2*d-1),1).applyMatrix4(transform)
      const projected = [old.x,old.y].map((v, i) =>
        f(f(f(.5+f(.5*f(v/old.w)))+uv[i])-f(s[i]-data[52+i])))
      assert(Math.abs(projected[0]-uv[0])*ow < .001)
      assert(Math.abs(projected[1]-uv[1])*oh < .001)
    }
  }
  hull.matrixWorld.makeTranslation(.01,0,0)
  stone.matrixWorld.makeTranslation(0,.01,0)
  assert.equal(draw(2), 2) // Rigid objects still use their own transforms in the shader.
  camera.position.x += 1e-10
  assert.equal(draw(3), 1) // Even subpixel eye movement cannot use the aligned case.
  assert.equal(draw(4), 2)
  camera.rotation.y += .001
  assert.equal(draw(5), 1)
  assert.equal(draw(6), 2)
  camera.fov = 79
  camera.updateProjectionMatrix()
  assert.equal(draw(7), 0)
  assert.equal(draw(8), 2)
  assert.equal(draw(9, 1), 0)
  assert.equal(draw(10), 0)
  assert.equal(draw(11), 2)
  effect.dispose()
})

test('jittered clip history tracks the previous lens and rigid poses away from the origin', () => {
  const { writes, base, composite, hull, stone, copy, effect } = temporalFixture()
  const w = 809, h = 1465, ow = 1079, oh = 1953
  base.setSize(w, h)
  composite.setSize(w, h)
  effect.resize(w, h, ow, oh, copy)
  effect.setProfile('advanced')
  const camera = new PerspectiveCamera(65, ow / oh, .035, 1100)
  camera.position.set(302, 121, 34)
  camera.rotation.set(-.23, 1.17, 0, 'YXZ')
  const draw = (i) => {
    camera.updateMatrixWorld()
    effect.begin(camera, i / 60)
    const inverse = new Matrix4().multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
    effect.draw(i / 60, 12, camera, inverse, -1)
    effect.finish(camera)
    return writes.at(-1)
  }
  stone.userData.throwSeed = 7
  assert.equal(draw(0)[50], 0)
  for (let i = 1; i <= 14; ++i) {
    const lens = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse)
    const oldModels = [new Matrix4(), hull.matrixWorld.clone(), stone.matrixWorld.clone()]
    camera.position.x += .03
    camera.rotation.y += .015
    hull.matrixWorld.makeTranslation(.01 * i, 0, 0)
    stone.matrixWorld.makeTranslation(0, -.02 * i, .005 * i)
    const data = draw(i)
    assert.equal(data.length, 60)
    assert.deepEqual([...data.slice(50, 52)], [1, 1])
    for (const [id, model] of [new Matrix4(), hull.matrixWorld, stone.matrixWorld].entries()) {
      const transform = new Matrix4().fromArray(data, id * 16)
      for (const depth of [.3, 1.5, 7, 42, 256, 925]) {
        const eye = new Vector4(.07 * depth, -.1 * depth, -depth, 1)
        const expected = eye.clone().applyMatrix4(camera.matrixWorld)
          .applyMatrix4(model.clone().invert()).applyMatrix4(oldModels[id]).applyMatrix4(lens)
        const clip = eye.applyMatrix4(camera.projectionMatrix).divideScalar(depth)
        clip.x += 2 * data[52]
        clip.y += 2 * data[53]
        const actual = clip.applyMatrix4(transform)
        assert(Math.abs(actual.w * depth - expected.w) < depth * 1e-5)
        assert(Math.abs(actual.x / actual.w - expected.x / expected.w) * ow / 2 < .002)
        assert(Math.abs(actual.y / actual.w - expected.y / expected.w) * oh / 2 < .002)
      }
    }
  }
  camera.fov = 79
  camera.updateProjectionMatrix()
  assert.equal(draw(15)[50], 0)
  assert.equal(draw(16)[50], 1)
  effect.dispose()
})

test('temporal resources switch at native size and reject stale input after cuts, freeze and reset', async () => {
  const fixture = temporalFixture()
  const { writes, imagesMade, dispatches, images, base, composite, hull, stone, copy, effect } = fixture
  const camera = new PerspectiveCamera(65, 100 / 84, 0.035, 425)
  const resize = (w, h) => effect.resize(100, 84, w, h, copy)
  resize(100, 84)
  effect.begin(camera)
  assert.equal(effect.active, false)
  assert.equal(effect.bytes, 0)
  assert.equal(imagesMade.length, 0)
  const original = images.target(base)
  assert.equal(original.depth.view.texture.format, 'depth24plus')
  resize(134, 112)
  assert.equal(effect.active, true)
  assert.equal(effect.bytes, historyBytes(100, 84, 134, 112))
  assert.equal(original.depth.view.texture.destroyed, true)
  const target = images.target(base)
  assert.equal(target.depth.view.texture.format, 'depth24plus-stencil8')
  assert.equal(target.stencil.options.aspect, 'stencil-only')
  assert.equal(images.texture(base.depthTexture).view.options.aspect, 'depth-only')
  assert.equal(images.target(composite).alphaSkip, copy)
  const u = { trackFrame: { value: new Vector4() }, trackVP: { value: new Matrix4() } }
  const frame = (time, hour = 12, eyeDepth = -1, dispatchSize = [17, 14]) => {
    camera.updateMatrixWorld()
    const saved = camera.projectionMatrix.clone(),
      inverse = camera.projectionMatrixInverse.clone()
    effect.begin(camera, time, u)
    assert(!camera.projectionMatrix.equals(saved))
    const resolved = effect.draw(
      time,
      hour,
      camera,
      new Matrix4().multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse),
      eyeDepth,
    )
    effect.finish(camera)
    assert(camera.projectionMatrix.equals(saved) && camera.projectionMatrixInverse.equals(inverse))
    assert(resolved?.isTexture)
    assert.deepEqual(dispatches.at(-1), dispatchSize)
    return writes.at(-1)[50]
  }
  // A stone can be picked up again without an invisible frame. The new
  // throw cannot inherit the previous stone's motion from the pool bed.
  stone.userData.throwSeed = 0
  assert.equal(frame(0), 0)
  assert.equal(writes.at(-1)[51], 0)
  assert.equal(frame(0.03), 1)
  assert.equal(writes.at(-1)[51], 1)
  stone.userData.throwSeed = 19
  assert.equal(frame(0.045), 1)
  assert.equal(writes.at(-1)[51], 0)
  assert.equal(frame(0.045), 0)
  assert.equal(frame(0.06), 1)
  assert.equal(writes.at(-1)[51], 1)
  camera.zoom = 1.1
  camera.updateProjectionMatrix()
  assert.equal(frame(0.09), 0)
  camera.position.x += 2
  assert.equal(frame(0.12), 0)
  camera.rotation.y += 1
  assert.equal(frame(0.15), 0)
  assert.equal(frame(0.18, 18), 0)
  assert.equal(frame(0.21, 18), 1)
  assert.equal(frame(0.6, 18), 0)
  assert.equal(frame(0.4, 18), 0)
  effect.reset()
  assert.equal(frame(0.43, 18), 0)
  resize(134, 112)
  assert.equal(frame(0.46, 18), 0)
  assert.equal(frame(0.49, 18, 0), 0)
  assert.equal(frame(0.52, 18, 0.5), 0)
  assert.equal(frame(0.55, 18), 0)
  assert.equal(frame(0.58, 18), 1)
  effect.setProfile('advanced')
  assert.equal(effect.phases, 14)
  assert.equal(frame(.61, 18), 0)
  assert.deepEqual([...writes.at(-1).slice(57,59)], [1, 0])
  effect.setProfile('advanced')
  assert.equal(frame(.64, 18), 1)
  effect.setProfile('linear')
  assert.equal(frame(.67, 18), 0)
  assert.deepEqual([...writes.at(-1).slice(57,59)], [1, 1])
  effect.setProfile('classic')
  assert.equal(frame(.7, 18), 0)
  assert.deepEqual([...writes.at(-1).slice(57,59)], [0, 0])
  const histories = imagesMade.filter((image) => image.label?.includes('history'))
  assert.equal(histories.length, 4)
  effect.resize(100, 84, 134, 112, copy, true, false, null, true)
  assert.equal(frame(.73, 18), 1, 'effects alone preserve the accumulated image')
  const outputs = histories.filter(t => t.format === 'rgba8unorm')
  assert.equal(outputs.length, 2)
  for (const w of [80, 100]) {
    base.setSize(w, 84)
    composite.setSize(w, 84)
    effect.resize(w, 84, 134, 112, copy)
    assert.equal(await effect.inspect(), null)
    assert.equal(frame(w === 80 ? .76 : .79, 18), 0)
    assert(outputs.every(t => !t.destroyed))
    assert.equal(imagesMade.filter(t => t.label?.includes('color history')).length, 2)
    assert.equal(imagesMade.filter(t => t.label?.includes('depth/class') && !t.destroyed).length, 2)
  }
  // Raw 75% and Quality can share both dimensions but never attachments.
  effect.resize(100, 84, 134, 112, copy, false)
  assert(histories.every((t) => t.destroyed))
  assert.equal(effect.active, false)
  assert.equal(effect.bytes, 0)
  assert.equal(images.target(base).stencil, undefined)
  assert.equal(images.target(composite).alphaSkip, null)
  resize(134, 112)
  assert.equal(frame(0.61), 0)
  assert.equal(frame(0.64), 1)
  resize(100, 84)
  assert(histories.every((t) => t.destroyed))
  assert.equal(effect.bytes, 0)
  assert.equal(images.target(base).stencil, undefined)
  assert.equal(images.target(composite).alphaSkip, null)
  assert.equal(effect.draw(0.5, 18, camera), null)

  // Native AA can run without changing the scene dimensions. A normal
  // one-sample control at the same size must still allocate no history.
  const sea = new Mesh(), leaf = new Mesh()
  leaf.material.defines = { FOLIAGE: 1, RANGE_FADE: 1 }
  const aa = (material) => effect.resize(100, 84, 100, 84, copy, true, true, material)
  aa(sea.material)
  assert.equal(effect.active, true)
  assert.equal(effect.tracking, true)
  assert.equal(images.target(base).motionTags(leaf), 5)
  const skin = new Mesh(), bird = new Mesh(), branch = new Mesh()
  skin.isSkinnedMesh = true
  skin.material.defines = { TRAVELER: 1 }
  bird.userData.moving = branch.userData.movingBranch = true
  hull.userData.moving = stone.userData.moving = true
  const classify = images.target(base).motionTags
  for (const mesh of [skin, bird, branch]) {
    assert.equal(classify(mesh), 16)
    assert.equal(classify(mesh) & 15, 0) // Do not introduce a new fitted spatial class.
  }
  assert.equal(classify(hull), 2)
  assert.equal(classify(stone), 3)
  assert.equal(classify(new Mesh()), 0)
  assert.equal(images.target(composite).motionTags(sea), 6)
  assert.equal(images.target(composite).motionTags(copy), 0)
  assert.equal(images.target(composite).depth.depthStoreOp, 'store')
  assert.equal(images.texture(composite.depthTexture).view.options.aspect, 'depth-only')
  leaf.material.transparent = true
  assert.equal(images.target(base).motionTags(leaf), 0)
  assert.equal(frame(1, 12, -1, [13, 11]), 0)
  assert.equal(frame(1.03, 12, -1, [13, 11]), 1)
  assert.equal(writes.at(-1)[56], 1)
  assert.deepEqual(u.trackFrame.value.toArray().slice(0, 3), [100, 84, 1])
  assert(Math.abs(u.trackFrame.value.w - .03) < 1e-8)
  assert.equal(frame(1.5, 12, -1, [13, 11]), 0)
  assert.equal(u.trackFrame.value.w, 0)
  camera.rotation.y += Math.PI
  assert.equal(frame(1.51, 12, -1, [13, 11]), 0)
  assert.equal(u.trackFrame.value.w, 0)
  assert(u.trackVP.value.equals(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)))
  const waterDepth = images.target(composite).depth.view.texture
  aa(null)
  leaf.material.transparent = false
  assert.equal(images.target(base).motionTags(leaf), 0)
  assert.equal(images.target(base).motionTags(skin), 0)
  assert.equal(waterDepth.destroyed, true)
  assert.equal(images.target(composite).depth.depthStoreOp, 'discard')
  assert.equal(images.target(composite).stencil, undefined)
  assert.equal(frame(1.53, 12, -1, [13, 11]), 0)
  assert.equal(writes.at(-1)[56], 0)
  assert.equal(frame(1.56, 12, -1, [13, 11]), 1)
  aa(sea.material)
  assert.equal(frame(1.59, 12, -1, [13, 11]), 0)

  // Check the shader bound to the pass, independently of the saved profile.
  const standard = fixture.activePipeline
  assert.equal(standard.module.code, reconstructionWGSL)
  effect.resize(100, 84, 134, 112, copy, true, false, sea.material)
  effect.setProfile('neural')
  assert.equal(frame(1.62), 0)
  const neural = fixture.activePipeline
  assert(neural.module.code.includes('var c=neuralSpatial('))
  assert.deepEqual([...writes.at(-1).slice(56, 59)], [1, 1, 0])
  effect.setProfile('advanced')
  assert.equal(frame(1.65), 0)
  assert.equal(fixture.activePipeline, standard)
  effect.setProfile('neural')
  assert.equal(frame(1.68), 0)
  assert.equal(fixture.activePipeline, neural)
  aa(sea.material)
  assert.equal(frame(1.71, 12, -1, [13, 11]), 0)
  assert.equal(effect.profile, 'neural')
  assert.equal(fixture.activePipeline, standard)
  assert.deepEqual([...writes.at(-1).slice(56, 59)], [1, 1, 0])
  resize(100, 84)
  assert.equal(effect.active, false)
  assert.equal(effect.bytes, 0)
  assert.equal(composite.depthTexture, null)
  effect.dispose()
})

test('lighting unprojects and recovers the eye pixel at every jitter phase', () => {
  const light = lightField({ sun: { value: new Vector3(0, 1, 0) } }, {}, false)
  const camera = new PerspectiveCamera(72, 809 / 1465, .035, 425)
  const p = new Vector4(.23, -.38, -1.8, 1)
  let material
  const renderer = {
    setRenderTarget() {},
    render(scene) { material = scene.children[0].material },
  }
  light.resize(809, 1465)
  for (let i = 0; i < 9; i++) {
    const [x,y] = i < 8 ? reconstructionJitter(i) : [0,0]
    camera.projectionMatrix.elements[8] = -2 * x / 809
    camera.projectionMatrix.elements[9] = -2 * y / 1465
    light.render(renderer, camera, i / 60)
    const lens = material.uniforms.tanFov.value
    const clip = p.clone().applyMatrix4(camera.projectionMatrix)
    const u = .5 + .5 * clip.x / clip.w, v = .5 + .5 * clip.y / clip.w
    assert(Math.abs(clip.w * (2 * u - 1 + lens.z) * lens.x - p.x) < 1e-12)
    assert(Math.abs(clip.w * (2 * v - 1 + lens.w) * lens.y - p.y) < 1e-12)
    assert(Math.abs(.5 - .5 * (p.x / (p.z * lens.x) + lens.z) - u) < 1e-12)
    assert(Math.abs(.5 - .5 * (p.y / (p.z * lens.y) + lens.w) - v) < 1e-12)
  }
  const shader = compile({defines: material.defines, vert: material.vertexShader, frag: material.fragmentShader})
  assert(shader.fragment.length > 0)
  light.dispose()
})

test('each input coordinate has exactly one metadata writer inside its jittered footprint', () => {
  const f = Math.fround
  // Check each axis independently. The Cartesian product must write the
  // whole grid once, even on odd displays and the rounded Auto ladder.
  for (const out of [1, 2, 7, 133, 192, 1079, 1953, 2560, 3840]) {
    for (const scale of [.5, .6, .67, .75, .85, 1]) {
      const size = Math.round(out * scale)
      const owner = x => Math.floor(f(f((x + .5) / out) * size))
      let written = 0
      for (let at = 0; at < out; at++) {
        const cell = owner(at)
        if (owner(at - 1) >= cell) continue
        assert.equal(cell, written++)
        const uv = f((at + .5) / out)
        for (const jitter of [-.5, 0, .49999]) {
          const base = Math.floor(f(f(f(uv + f(jitter / size)) * size) - .5))
          assert(base === cell || base + 1 === cell)
        }
      }
      assert.equal(written, size)
    }
  }
})
