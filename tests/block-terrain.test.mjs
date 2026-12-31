import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { grid } from '../src/geometry.js'
import { surveyFaceError } from '../src/terrain-detail.js'
import { sceneryVisibility, tileIndex, viewVolume } from '../src/visibility.js'

test('terrain cells match individual tiles through hidden turns, reflection clipping and LOD changes', () => {
  const axis = Array.from({ length: 65 }, (_, i) => i)
  const geometry = grid(axis, axis.slice(0, 49), x => (x - 30) * 0.08)
  const mesh = new T.Mesh(geometry, new T.ShaderMaterial({ defines: { GROUND: 1, LOCAL_COLOR: 1 } }))
  mesh.layers.enable(2)
  mesh.userData.gridSize = [65, 49]
  mesh.userData.tileSize = 2
  // The reference visits every tile in the same two resident index streams.
  const ref = new T.Mesh(geometry.clone())
  ref.userData.gridSize = mesh.userData.gridSize
  const tiles = tileIndex(ref.geometry, 2, undefined, ref)
  const vis = sceneryVisibility(mesh, new T.Vector3(0, 1, 0), true)
  assert.deepEqual(geometry.index.array, ref.geometry.index.array)
  const eye = new T.OrthographicCamera(-18, 18, 12, -12, 0.1, 130)
  const mirror = eye.clone()
  const runs = m => Array.from({ length: m._multiDrawCount }, (_, i) =>
    [m._multiDrawStarts[i], m._multiDrawCounts[i]])
  function check(distance, far, hidden = false, reduced = true) {
    eye.position.set(20, 5, 70)
    eye.lookAt(24, 0, 24)
    mirror.position.set(38, -5, 70)
    mirror.lookAt(32, 0, hidden ? 100 : 24)
    eye.updateMatrixWorld()
    mirror.updateMatrixWorld()
    vis.cameras(eye, mirror, true, null, new T.Vector3(-distance, 0, 24), reduced)
    for (const [camera, layer] of [[mirror, 2], [eye, 0]]) {
      const volume = viewVolume(camera)
      tiles.select({ intersectsBox: b => b.distant === far && volume.intersectsBox(b) }, layer)
      vis.prepare(camera, layer)
      assert.equal(mesh.visible, !(layer === 2 && hidden))
      assert.equal(geometry.drawRange.count, ref.geometry.drawRange.count)
      assert.deepEqual(runs(mesh), runs(ref))
      // Only the invisible mirror pass can advance the distance band here.
      if (hidden) break
    }
  }
  check(40, false)
  check(41, true, true)
  check(37, true)
  check(34, false)
  check(37, false)
  check(50, false, false, false)
  // A custom volume can reject tiles even inside all six camera planes.
  const lens = viewVolume(eye)
  vis.eye.intersectsBox = b => b.min.z < 17 && lens.intersectsBox(b)
  tiles.select({ intersectsBox: b => !b.distant && vis.eye.intersectsBox(b) })
  vis.prepare(eye, 0)
  assert.deepEqual(runs(mesh), runs(ref))
  vis.dispose()
})

function surface(home, enabled) {
  // Include odd final strips and nonuniform spacing. No shoreline or terrain
  // stream is allowed to change the collision/survey positions or normals.
  const axis = Array.from({length: 104}, (_, i) => i + i * i * 0.0002)
  const g = grid(axis, axis.slice(0, 86), (x,z) => 2 + Math.sin(x / 48) * Math.cos(z / 43))
  const mesh = new T.Mesh(g, new T.ShaderMaterial({defines:{ GROUND:1, LOCAL_COLOR:1 }}))
  mesh.layers.enable(2)
  mesh.userData[home ? 'homeGridSize' : 'gridSize'] = [104,86]
  mesh.userData.tileSize = 8
  const positions = g.attributes.position.array.slice(), normals = g.attributes.normal.array.slice()
  const originals = Array.from(g.index.array)
  const vision = sceneryVisibility(mesh, new T.Vector3(0,1,0), true, null, enabled)
  // Keep the entire test patch inside the frustum and change only the anchor.
  const cam = new T.OrthographicCamera(-150,150,150,-150,0.1,200)
  cam.position.set(50,100,50); cam.up.set(0,0,-1); cam.lookAt(50,0,50); cam.updateMatrixWorld()
  function draw(x,z,reduced,layer) {
    vision.cameras(cam,cam,true,null,new T.Vector3(x,3,z),reduced)
    vision.prepare(cam,layer)
    assert.deepEqual(g.attributes.position.array,positions)
    assert.deepEqual(g.attributes.normal.array,normals)
    const result = []
    for (let n=0;n<mesh._multiDrawCount;n++) {
      const start = mesh._multiDrawStarts[n]/g.index.array.BYTES_PER_ELEMENT
      result.push(...g.index.array.subarray(start, start+mesh._multiDrawCounts[n]))
    }
    return result
  }
  if (enabled) {
    vision.prepareAll(0)
    assert.equal(mesh.geometry.drawRange.count, originals.length, 'prewarming must not draw overlapping LODs')
  }
  return {draw, originals}
}

function edges(indices) {
  const boundary=new Set()
  for(let i=0;i<indices.length;i+=3){
    const [a,b,c]=indices.slice(i,i+3)
    const x=k=>k%104, z=k=>Math.floor(k/104)
    assert((z(b)-z(a))*(x(c)-x(a))>(z(c)-z(a))*(x(b)-x(a)), 'winding')
    for(const [i,j] of [[a,b],[b,c],[c,a]]) {
      if(!boundary.delete(j+','+i)){
        assert(!boundary.has(i+','+j),'duplicate face')
        boundary.add(i+','+j)
      }
    }
  }
  return boundary
}
const triangles = src => Array.from({length:src.length/3},(_,i)=>src.slice(3*i,3*i+3).join(',')).sort()

for(const home of [true,false]) test('independent '+(home?'home':'ridge')+' detail preserves near survey and every shared edge',()=>{
  const baseline=surface(home,false), mixed=surface(home,true)
  for(const [x,z] of [[-1,4],[101,70],[55,51],[-1,4]]) {
    const src=mixed.draw(x,z,true,0), ref=baseline.draw(x,z,true,0)
    assert(src.length<ref.length)
    assert.deepEqual(edges(src),edges(mixed.originals))
    // The direct path under the player and points within the 34m full
    // radius (even after returning across the hysteresis band) stay exact.
    const near=t=>t.split(',').every(v=>Math.hypot(+v%104+(+v%104)**2*.0002-x,
      Math.floor(+v/104)+Math.floor(+v/104)**2*.0002-z)<32)
    assert.deepEqual(triangles(src).filter(near),triangles(ref).filter(near))
    assert.deepEqual(mixed.draw(x,z,true,2),src)
    assert.deepEqual(triangles(mixed.draw(x,z,false,0)),triangles(mixed.originals))
  }
  if(!home)assert.deepEqual(triangles(mixed.draw(-500,-500,true,0)),triangles(baseline.draw(-500,-500,true,0)))
})

test('vertical error bound catches interior peaks even on uneven sample spacing', () => {
  const g=grid([0,0.2,3],[0,1.8,2],(x,z)=>x+2*z+(x===0.2 && z===1.8?2:0))
  const p=g.attributes.position
  assert(Math.abs(surveyFaceError(p,3,0,6,2)-2)<1e-6)
  assert(Math.abs(surveyFaceError(p,3,6,8,2)-2)<1e-6)
})

test('horizon survey keeps every western boundary and restores full detail on a return', () => {
  const { draw, originals } = surface(true, false)
  for (const reduced of [false, true]) for (const layer of [0, 2]) {
    const far = draw(510, 155, reduced, layer)
    assert(far.length < originals.length / 3)
    assert.deepEqual(edges(far), edges(originals))
    assert.deepEqual(triangles(draw(50, 22, reduced, layer)), triangles(originals))
  }
})

test('coastal rocks keep their old depth limit when the lens sees across the island', () => {
  const world = new T.Scene()
  const stones = new T.InstancedMesh(new T.BoxGeometry(), new T.ShaderMaterial({ defines: { STONE: 1 } }), 2)
  stones.layers.enable(2)
  for (const [i,z] of [410,560].entries()) {
    stones.setMatrixAt(i, new T.Matrix4().makeTranslation(0, 0, -z))
    stones.setColorAt(i, new T.Color())
  }
  world.add(stones)
  const vis = sceneryVisibility(world, new T.Vector3(0, 1, 0))
  const eye = new T.PerspectiveCamera(65, 1, 0.035, 1100)
  const mirror = new T.PerspectiveCamera()
  mirror.projectionMatrix.copy(eye.projectionMatrix)
  for (const [z, count] of [[0, 1], [-180, 2], [0, 1]]) {
    for (const lens of [eye, mirror]) {
      lens.position.z = z
      lens.updateMatrixWorld()
    }
    vis.cameras(eye, mirror, true)
    for (const [lens, layer] of [[mirror, 2], [eye, 0]]) {
      vis.prepare(lens, layer)
      assert.equal(stones.count, count)
    }
  }
  vis.dispose()
})
