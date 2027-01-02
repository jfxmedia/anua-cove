import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PerspectiveCamera, Scene, Vector3 } from 'three'
import { compile } from '../tools/gpu-shaders.mjs'
import { motionTag } from '../gpu/motion-inputs.js'
import { mossShoots, mossRoots } from '../src/moss-shoots.js'
import { viewVolume } from '../src/visibility.js'
import { detailClusters } from '../src/detail-clusters.js'

const bytes = await readFile('public/assets/moss-roots.bin')
const roots = mossRoots(await new Response(bytes).arrayBuffer())

test('moss roots clear the pool and exposed channel and favour both projecting lips', () => {
  assert.throws(() => mossRoots(new ArrayBuffer(13)))
  assert(roots.length > 5000)
  for (const { point, normal, size } of roots) {
    assert(point.y >= .60 && point.y <= 2.32 && Math.abs(point.z - 22) > .10)
    assert(Math.abs(normal.length() - 1) < 1e-6)
    assert(size > .007 && size < .036)
  }
  for (const sign of [-1, 1]) {
    const lip = roots.filter(r => sign * (r.point.z - 22) > 0 && r.edge > .5)
    assert(lip.length > 50)
    assert(new Set(lip.map(r => r.seed)).size > 40)
  }
})

test('a hierarchy bound never loses an in-frame root across camera turns or zoom', () => {
  const visit = detailClusters(roots, 1.7, 5)
  const camera = new PerspectiveCamera(65, 9/16, .035, 200)
  const projected = new Vector3()
  for (const zoom of [.7, 1, 1.5]) {
    camera.zoom = zoom
    camera.updateProjectionMatrix()
    camera.position.set(12 + zoom, 1.34, 21.4)
    camera.lookAt(14.5, 1.3, 21 + zoom)
    camera.updateMatrixWorld()
    const view = viewVolume(camera)
    const focal = 360 * camera.projectionMatrix.elements[5]
    const seen = new Set()
    visit(camera, view, focal, r => seen.add(r))
    assert(seen.size && seen.size < roots.length)
    for (const r of roots) {
      const z = -projected.copy(r.point).applyMatrix4(camera.matrixWorldInverse).z
      if (view.containsPoint(r.point) && r.size * focal > 5 * z) assert(seen.has(r))
    }
  }
})

test('the same moss returns after a turn and only close shoots gain leaf blades', async () => {
  let requests = 0
  const world = new Scene()
  const moss = mossShoots(world, {}, async () => {
    requests++
    return new Response(bytes)
  })
  const camera = new PerspectiveCamera(65, 9/16, .035, 200)
  function pose(x, height, reverse = false) {
    camera.position.set(x, 1.34, 21.4)
    camera.lookAt(reverse ? 0 : 14.5, 1.3, 21.47)
    camera.updateMatrixWorld()
    moss.update(camera, viewVolume(camera), height)
    return world.children.map(m => m.geometry.instanceCount)
  }
  assert.deepEqual(pose(0, 977), [0, 0])
  assert.equal(requests, 0)
  pose(10.5, 977)
  await moss.ready
  const [mid, fine] = pose(11.2, 977)
  assert(mid && !fine)
  const close = pose(13.65, 977)
  assert(close[0] > mid && close[1] > 500 && close[1] < close[0])
  const attr = moss.leaves.geometry.attributes.root
  const version = attr.version, saved = attr.array.slice(0, 4 * close[1])
  assert.deepEqual(pose(13.65, 977), close)
  assert.equal(attr.version, version)
  assert.deepEqual(pose(12, 977, true), [0, 0])
  assert(pose(13.65, 320)[1] < close[1])
  assert.deepEqual(pose(13.65, 977), close)
  assert.deepEqual(attr.array.slice(0, saved.length), saved)
  assert.equal(requests, 1)
  assert.deepEqual(pose(0, 977), [0, 0])
  assert(world.children.every(m => !m.visible))
  moss.dispose()
})

test('two reactive opaque meshes share a wet shader and retain the mat on a failed request', async () => {
  const world = new Scene()
  const moss = mossShoots(world, {}, async () => new Response(null, { status: 404 }))
  const camera = new PerspectiveCamera()
  camera.position.set(14, 1, 22)
  moss.update(camera, viewVolume(camera), 977)
  await moss.ready
  const { material } = moss.stems
  const { defines, vertexShader: vert, fragmentShader: frag } = material
  const { attributes, textures } = compile({ defines, vert, frag })
  assert(textures.length <= 6)
  assert.match(vert, /wallRunoff/)
  assert.match(vert, /siteWeather\(p.xz\)/)
  assert.match(frag, /mossColor\(.*wet\)/)
  for (const mesh of world.children) {
    assert.equal(mesh.material, material)
    assert(!mesh.visible && !mesh.layers.isEnabled(2))
    assert(material.depthWrite && material.depthTest && !material.transparent)
    assert.equal(motionTag(mesh), 0)
    for (const name of attributes) assert(mesh.geometry.attributes[name], name)
  }
  assert.equal(moss.stems.geometry.index.count / 3, 54)
  assert.equal(moss.leaves.geometry.index.count / 3, 60)
  moss.dispose()
})

test('distinct attached moss forms share two draws and keep minute fans in wet wall pockets', () => {
  const tiny = roots.filter(r => r.fan)
  assert(tiny.length > 30 && tiny.length < roots.length*.2)
  assert(tiny.every(r => Math.abs(r.normal.y)<.30 && r.point.y<1.62 && r.size<.011))
  const moss=mossShoots(new Scene(),{})
  const stems=moss.stems.geometry.attributes, blades=moss.leaves.geometry.attributes
  assert.equal(Object.keys(stems).length,8)
  assert.equal(Object.keys(blades).length,8)
  const at=(a,i)=>new Vector3().fromBufferAttribute(a,i)
  for(const [pos,off] of [['position','bladeOffset'],['turfPosition','turfOffset'],['fanShape','fanShape']]){
    for(let j=0;j<3;j++){
      const first=at(stems[pos],12*j), last=at(stems[pos],12*j+9)
      if(pos==='position') {
        assert(last.z>.65&&last.y<.30)
        assert.deepEqual(first,at(stems[pos],j*3))
      }else if(pos==='turfPosition'){
        assert(last.y>.5&&last.z<0)
      }else {
        assert(first.distanceTo(last)<.39&&last.y<.13)
      }
      for(let i=0;i<10;i++){
        const k=40*j+4*i,f=3*blades.uv.getX(k),seg=Math.floor(f)
        const p=at(stems[pos],12*j+3*seg).lerp(at(stems[pos],12*j+3*(seg+1)),f-seg)
        assert(at(blades[pos],k).distanceTo(p)<1e-6)
        if(pos==='fanShape'){
          const unpack=v=>new Vector3(...[1,256,65536].map(n=>(Math.floor(blades[off].getW(v)/n)%256-128)/255))
          assert.equal(unpack(k).length(),0)
          assert((i%2?1:-1)*unpack(k+3).x>0)
          assert(Math.abs(unpack(k+3).y)<.05)
        } else {
          assert.equal(at(blades[off],k).length(),0)
          assert(Math.abs(at(blades[off],k+1).cross(at(blades[off],k+2)).dot(at(blades[off],k+3)))>1e-7)
        }
      }
    }
  }
  moss.dispose()
})
