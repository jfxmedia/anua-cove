import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { causticProjector, rayReach, receiverView, shaftFootprint } from '../src/caustics.js'
import { rayGrid, rayTiles } from '../src/ray-grid.js'
import { tileIndex, viewVolume } from '../src/visibility.js'
import { seaColumn } from '../src/water.js'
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

test('a low sun skips the projector only above the underwater transition', () => {
  const u = {
    causticQuality: { value: 2 },
    causticCenter: { value: new T.Vector2() },
    causticMap: { value: null },
    sun: { value: new T.Vector3(1, 0.1, 0) },
    eyeDepth: { value: -0.1 },
    t: { value: 0 },
  }
  const projector = causticProjector(u)
  const renderer = { setRenderTarget() {}, render() {} }
  const render = () => projector.render(renderer, null, null, 32)
  render()
  assert.equal(projector.passes, 0)
  u.eyeDepth.value = -0.028
  render()
  assert.equal(projector.passes, 1)
  assert.equal(u.causticMap.value, projector.target.texture)
  u.eyeDepth.value = -0.1
  render()
  assert.equal(projector.passes, 1)
  assert.equal(u.causticMap.value, null)
  u.sun.value.y = 0.101
  render()
  assert.equal(projector.passes, 2)
  projector.dispose()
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

test('narrow sea columns cull side strips, retain every face and leave horizon order intact', () => {
  const patch = new T.PlaneGeometry(4.4, 4.4, 56, 64).rotateX(-Math.PI / 2)
  const select = (grid, column, view) => {
    const tiles = tileIndex(grid, 2.2, undefined, null, 192, column)
    const g = tiles.select(view)
    return g.index.array.slice(0, g.drawRange.count)
  }
  const faces = (a) =>
    Array.from({ length: a.length / 3 }, (_, i) => a.subarray(3 * i, 3 * i + 3).join(',')).sort()
  const strip = { intersectsBox: (b) => b.min.x <= 0.3 && b.max.x >= -0.3 }
  const narrow = select(patch.clone(), seaColumn, strip)
  assert(narrow.length > 0 && narrow.length < select(patch.clone(), null, strip).length)
  assert.deepEqual(faces(select(patch.clone(), seaColumn, null)), faces(patch.index.array))
  // Check both halves of every cell straddling a strip boundary.
  const kept = new Set(faces(narrow))
  const x = patch.attributes.position
  for (let i = 0; i < patch.index.count; i += 3) {
    const face = patch.index.array.subarray(i, i + 3)
    if (face.some((v) => x.getX(v) <= 0.3) && face.some((v) => x.getX(v) >= -0.3))
      assert(kept.has(face.join(',')))
  }
  patch.translate(0, 0, -60)
  assert.deepEqual(select(patch.clone(), seaColumn, null), select(patch, null, null))
})

test('projector culling keeps grazing rays without admitting the corners of a square', () => {
  const view = receiverView()
  const frustum = new T.Frustum()
  const tile = new T.Box3(new T.Vector3(-1, -6.7, -1), new T.Vector3(1, 1.1, 1))
  for (const plane of frustum.planes) plane.constant = 100
  const plane = frustum.planes[0]
  plane.setComponents(3, 0, 4, -12)
  view.set(frustum)
  // The closest point on the plane to the corner (1,1) is exactly 1 m away.
  assert(view.intersects(tile, 1))
  assert(!view.intersects(tile, 0.99))
  plane.setComponents(-3, 2, -4, -14.2)
  view.set(frustum)
  assert(view.intersects(tile, 1.001))
  assert(!view.intersects(tile, 0.99))
  plane.setComponents(0, -1, 0, -7)
  view.set(frustum)
  assert(!view.intersects(tile, 50))
  view.set(null)
  assert(!view.intersects(tile, 1))
})

test('submerged light bounds retain refracted samples outside the bed frustum through turns', () => {
  const view = receiverView(), focus = new T.Vector3(), box = new T.Box3()
  let outside = 0
  for (const aspect of [.55, 1.78]) {
    const camera = new T.PerspectiveCamera(aspect < 1 ? 90 : 64, aspect, .035, 1200)
    for (const y of [-.01, -2.25, -6]) for (const pitch of [-1.4, -.17, .82]) {
      camera.position.set(-2, y, -18)
      camera.rotation.set(pitch, y * 2, 0, 'YXZ')
      camera.updateMatrixWorld()
      const eye = viewVolume(camera)
      for (const sun of [new T.Vector3(0,1,0), new T.Vector3(1,.01,0).normalize(),
        new T.Vector3(-.5,.4,-.7).normalize()]) {
        view.set(shaftFootprint(new T.Frustum(), eye, y, sun))
        // Reconstruct the shader ray and refract the incident light
        // independently of the CPU support function.
        const beam = sun.clone().multiplyScalar(-1 / 1.333)
        beam.y = -Math.sqrt(1 - (1 - sun.y ** 2) / 1.333 ** 2)
        for (const x of [-1, -.5, 0, .5, 1]) for (const v of [-1, 0, 1]) {
          const ray = new T.Vector3(x, v, 1).unproject(camera).sub(camera.position).normalize()
          for (const travel of [0, .01, .5, 2, 6, 10, 13]) {
            focus.copy(camera.position).addScaledVector(ray, travel)
            const d = Math.max(0, 2.25 + focus.y) / -beam.y
            focus.x += beam.x * d
            focus.z += beam.z * d
            if (travel > .1 && !eye.containsPoint(focus)) outside++
            box.set(focus, focus)
            assert(view.intersects(box, 0))
          }
        }
      }
    }
  }
  assert(outside > 100)
})

test('offshore dives trim the projector, keeping mirror and inland coverage on re-entry', () => {
  const camera = new T.PerspectiveCamera(78, .67, .035, 1200)
  const u = {
    causticQuality: { value: 2 }, causticCenter: { value: new T.Vector2() },
    causticMap: { value: null }, sun: { value: new T.Vector3(0,1,0) },
    eyeDepth: { value: .62 }, t: { value: 0 },
  }
  const projector = causticProjector(u, camera)
  let count
  const renderer = { isAnuaGPU: true, setRenderTarget() {},
    render(scene) { count = scene.children[0].geometry.drawRange.count } }
  function draw(z, full = false, reflected = false) {
    camera.position.set(-2, -.62, z)
    camera.rotation.set(-.17, 0, 0)
    camera.updateMatrixWorld()
    const view = { eye: viewVolume(camera) }
    if (reflected) {
      const mirror = camera.clone()
      mirror.rotation.y = Math.PI
      mirror.updateMatrixWorld()
      view.mirror = viewVolume(mirror)
    }
    projector.render(renderer, full ? null : view, camera.position, 96)
    return count
  }
  try {
    const all = draw(-18, true), trimmed = draw(-18)
    assert(trimmed > 0 && trimmed < all)
    assert(draw(-18, false, true) > trimmed)
    for (const z of [0, 22]) assert.equal(draw(z), draw(z, true))
    assert.equal(draw(-18), trimmed)
  } finally { projector.dispose() }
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
    // Visibility grouping must preserve both halves of every cell, even
    // where rounded positions fall just below a six-column boundary.
    const tiles = rayTiles(grid, cols, (box) => {
      const left = Math.round(((box.min.x + 16) * cols) / 32)
      const right = Math.round(((box.max.x + 16) * cols) / 32)
      assert.equal(left % 6, 0)
      assert.equal(right, Math.min(cols, left + 6))
      return box
    })
    assert.deepEqual(triangles(tiles.select(null).index), triangles(original.index))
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
