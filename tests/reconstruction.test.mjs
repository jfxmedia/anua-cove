import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector2, Vector3, PerspectiveCamera, Vector4, Matrix4, WebGLRenderTarget, DepthTexture, Object3D, Mesh, Scene } from 'three'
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
import { leafDew } from '../src/dew.js'
import { cascadeFoam } from '../src/cascade-foam.js'
import { streamLife } from '../src/stream-life.js'
import { skyDome } from '../src/atmosphere.js'
import { followCamera } from '../src/camera.js'
import { Walker } from '../src/physics.js'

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

function temporalFixture() {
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
  const effect = reconstruction(device, images, pending, base, composite, hull, stone, () => {})
  return { writes, imagesMade, dispatches, images, base, composite, hull, stone, copy, effect,
    get activePipeline() { return activePipeline } }
}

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

test('real foliage drips, submerged particles and drifting litter cannot support mixed leaf history', () => {
  const { effect, images, base, composite, copy } = temporalFixture()
  const world = new Scene(), water = new Scene(), sea = new Mesh()
  const dew = leafDew(world, {}, { value: new Vector2(720, 360) }, { hinges: [] }, []).points
  const { surface, bubbles, suds } = cascadeFoam(world, water, {}, {})
  const life = streamLife(world, {}, { model: {} })
  const sky = skyDome({})
  effect.resize(100, 84, 134, 112, copy, true, false, sea.material)
  const classify = images.target(base).motionTags
  assert.equal(classify(sky), 0, 'Ordinary sky behind a leaf may still stabilize the silhouette')
  for (const overlay of [dew, bubbles, life.points, life.leaves]) {
    assert.equal(overlay.parent, world)
    assert.equal(classify(overlay), 16, 'Reactive scene overlay: ' + (overlay.name || overlay.type))
    assert.equal(classify(overlay) & 15, 0)
  }
  // Surface foam and suds render later and use the existing separate sea
  // stencil. They must still reject the underlying surface motion code.
  const seaClassify = images.target(composite).motionTags
  for (const overlay of [surface, suds]) {
    assert.equal(overlay.parent, water)
    assert.equal(seaClassify(overlay), 0)
  }
  effect.dispose()
})

test('eased optical zoom preserves valid history and applies prior-lens surface drift only once', () => {
  assert.match(reconstructionWGSL, /let zooming=f.policy.z<1.;/)
  assert.match(reconstructionWGSL, /select\(s,uv\+f.jitter.xy,zooming\)/)
  assert.match(reconstructionWGSL, /if\(zooming\)\{prevUV=\.5\+\.5\*old.xy\/max\(old.w,1e-8\)\+deltaPx\/r;\}/)
  const w = 809, h = 1465, ow = 1079, oh = 1953
  for (const fps of [30, 60]) for (const steps of [-1, 1]) {
    const { effect, writes, base, composite, copy } = temporalFixture()
    base.setSize(w, h)
    composite.setSize(w, h)
    const sea = new Mesh()
    effect.resize(w, h, ow, oh, copy, true, false, sea.material)
    effect.setProfile('advanced')
    const camera = new PerspectiveCamera(65, ow / oh, .035, 1100)
    const player = new Walker([], () => {})
    const u = { focus: { value: new Vector4() }, trackVP: { value: new Matrix4() }, trackFrame: { value: new Vector4() } }
    const follow = followCamera(camera, u)
    const frame = i => {
      const time = 1 + i / fps
      follow.update(player, time)
      camera.updateMatrixWorld()
      effect.begin(camera, time, u)
      effect.draw(time, 12, camera,
        new Matrix4().multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse), -1)
      effect.finish(camera)
      return writes.at(-1)
    }
    assert.equal(frame(0)[50], 0)
    follow.zoom(steps, false)
    let zoomed = 0, uncovered = 0
    for (let i = 1; i <= fps; i++) {
      const oldVP = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      const zoom = camera.zoom
      const data = frame(i)
      assert.equal(data[50], camera.zoom === zoom ? 1 : .5)
      assert(Math.abs(u.trackFrame.value.w - 1 / fps) < 1e-12)
      assert(u.trackVP.value.equals(oldVP))
      if (data[50] !== .5) continue
      zoomed++
      const transform = new Matrix4().fromArray(data)
      for (const depth of [.04, .12, 1.6, 7, 256, 1089]) {
        const eyeZ = new Vector4(0, 0, -depth, 1).applyMatrix4(camera.projectionMatrix)
        const d = eyeZ.z / eyeZ.w
        for (const [x, y] of [[.01, .5], [.5, .5], [.99, .5], [.28, .07], [.72, .93]]) {
          const ray = new Vector4(x * 2 - 1, y * 2 - 1, d, 1)
          const point = ray.clone().applyMatrix4(camera.projectionMatrixInverse)
          point.divideScalar(point.w).applyMatrix4(camera.matrixWorld)
          const previous = point.clone().applyMatrix4(oldVP)
          const projected = new Vector4(ray.x + 2 * data[52], ray.y + 2 * data[53], d, 1).applyMatrix4(transform)
          const oldUV = [.5 + .5 * projected.x / projected.w, .5 + .5 * projected.y / projected.w]
          const expectedUV = [.5 + .5 * previous.x / previous.w, .5 + .5 * previous.y / previous.w]
          assert(Math.abs(oldUV[0] - expectedUV[0]) * ow < .001)
          assert(Math.abs(oldUV[1] - expectedUV[1]) * oh < .001)
          assert(Math.abs(projected.w * depth - previous.w) < depth * 1e-5)
          if (expectedUV[0] < 0 || expectedUV[0] >= 1 || expectedUV[1] < 0 || expectedUV[1] >= 1) {
            assert(oldUV[0] < 0 || oldUV[0] >= 1 || oldUV[1] < 0 || oldUV[1] >= 1)
            uncovered++
          }
          // A moving water/leaf offset projects in the *previous* camera,
          // as driftPixels does. Adding it in old input pixels must reach
          // the same prior point, not apply the zoom scale a second time.
          const offset = new Vector4(depth * .00015, -depth * .00012, depth * .00009, 0)
          const dp = offset.clone().applyMatrix4(oldVP)
          const drift = [w, h].map((size, k) => .5 * size *
            ((k ? dp.y : dp.x) - (k ? previous.y : previous.x) * dp.w / previous.w) / (previous.w + dp.w))
          const moved = previous.clone().add(dp)
          assert(Math.abs(oldUV[0] + drift[0] / w - (.5 + .5 * moved.x / moved.w)) * ow < .001)
          assert(Math.abs(oldUV[1] + drift[1] / h - (.5 + .5 * moved.y / moved.w)) * oh < .001)
        }
      }
    }
    assert(zoomed >= Math.floor(.4 * fps))
    if (steps > 0) assert(uncovered > 0)
    effect.setProfile('linear')
    assert.equal(frame(fps + 1)[50], 0)
    effect.reset()
    assert.equal(frame(fps + 2)[50], 0)
    effect.dispose()
  }
})

test('optical zoom cannot preserve history across genuine lens, mode or camera cuts', () => {
  const { effect, writes, copy } = temporalFixture()
  const camera = new PerspectiveCamera(65, 1.2, .035, 1100)
  effect.resize(100, 84, 134, 112, copy)
  let i = 0
  const draw = () => {
    const time = i++ / 60
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    effect.begin(camera, time)
    effect.draw(time, 12, camera,
        new Matrix4().multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse), -1)
    effect.finish(camera)
    return writes.at(-1)[50]
  }
  assert.equal(draw(), 0)
  camera.zoom *= 1.04
  assert.equal(draw(), .5)
  camera.zoom *= 1.09
  assert.equal(draw(), 0)
  const cuts = [
    () => { camera.near *= 1.01 },
    () => { camera.far *= .99 },
    () => { camera.aspect *= 1.01 },
    () => { camera.fov -= .1 },
    () => { camera.filmOffset += .02 },
    () => { camera.position.x += 2 },
    () => { camera.rotation.y += .8 },
    () => { effect.setProfile('advanced') },
    () => { effect.reset() },
  ]
  for (const cut of cuts) {
    assert.equal(draw(), 1)
    camera.zoom *= 1.02
    cut()
    assert.equal(draw(), 0)
  }
  effect.dispose()
})

test('Automatic Neural spatial keeps tracking across dynamic scale, native off and restore', () => {
  const fixture = temporalFixture()
  const { effect, writes, base, composite, copy, images } = fixture
  const camera = new PerspectiveCamera(65, 1079 / 1953, .035, 1100)
  const sea = new Mesh(), leaf = new Mesh()
  leaf.material.defines = { FOLIAGE: 1 }
  const ow = 1079, oh = 1953
  const resize = percent => {
    const w = Math.round(ow * percent / 100), h = Math.round(oh * percent / 100)
    const active = percent !== 100
    base.setSize(w, h)
    composite.setSize(w, h)
    effect.resize(w, h, ow, oh, copy, active, false, active ? sea.material : null)
    effect.setProfile('neural')
  }
  const u = { trackFrame: { value: new Vector4() }, trackVP: { value: new Matrix4() } }
  let i = 0
  const frame = () => {
    const time = (++i) / 60
    camera.updateMatrixWorld()
    effect.begin(camera, time, u)
    effect.draw(time, 12, camera,
      new Matrix4().multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse), -1)
    effect.finish(camera)
    assert.equal(effect.profile, 'neural')
    assert(effect.tracking)
    assert(fixture.activePipeline.module.code.includes('var c=neuralSpatial('))
    assert.equal(images.target(base).motionTags(leaf), 5)
    assert.equal(writes.at(-1)[56], 1)
    return writes.at(-1)[50]
  }
  for (const percent of [75, 67, 50, 60, 85]) {
    resize(percent)
    assert.equal(frame(), 0, 'Changed input grid cannot reuse metadata')
    assert.equal(frame(), 1)
  }
  resize(100) // The quick shortcut disables temporal, but not its saved profile.
  assert(!effect.active && !effect.tracking)
  assert.equal(effect.profile, 'neural')
  assert.equal(images.target(base).stencil, undefined)
  resize(75) // Automatic starts again at the initial mobile scale.
  assert.equal(frame(), 0, 'Restored temporal must start cold')
  assert.equal(frame(), 1)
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
  assert.equal(images.target(base).motionTags(leaf), 16)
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
