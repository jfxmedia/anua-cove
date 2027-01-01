import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { grid, series } from '../src/geometry.js'
import { sceneryVisibility } from '../src/visibility.js'
import { facingEnvelope, behindEnvelope, firstRetained, afterLastRetained } from '../src/terrain-facing.js'

function planeSide(g, j, eye) {
  const p = g.attributes.position, i = g.index
  const a = new T.Vector3().fromBufferAttribute(p, i.getX(j))
  const b = new T.Vector3().fromBufferAttribute(p, i.getX(j+1)).sub(a)
  const c = new T.Vector3().fromBufferAttribute(p, i.getX(j+2)).sub(a)
  return b.cross(c).normalize().dot(eye.clone().sub(a))
}

test('heightfield face envelopes reject only when every triangle faces away', () => {
  const g = grid(series(-2, 2, 19), series(-2, 2, 23),
    (x,z) => .2 * x + .1 * z + .13 * Math.sin(x) * Math.cos(z))
  g.computeBoundingBox()
  const box = new T.Box3()
  const env = facingEnvelope(g.attributes.position, g.index.array, 0, g.index.count, box)
  assert(env)
  assert.deepEqual(box, g.boundingBox)
  let rejected = 0, retained = 0
  for (let x = -18; x <= 18; x += 5)
    for (let z = -21; z <= 21; z += 7)
      for (let y = -6; y <= 6; y += .5) {
        const eye = new T.Vector3(x,y,z)
        if (!behindEnvelope(env, eye)) { retained++; continue }
        rejected++
        for (let j = 0; j < g.index.count; j += 3)
          assert(planeSide(g, j, eye) < -.075)
      }
  assert(rejected > 50 && retained > 50)
  // A degenerate or reversed face cannot certify a complete tile.
  const invalid = g.index.array.slice()
  invalid[0] = invalid[1]
  const invalidBounds = new T.Box3()
  assert.equal(facingEnvelope(g.attributes.position, invalid, 0, invalid.length, invalidBounds), undefined)
  assert.deepEqual(invalidBounds, g.boundingBox)
  ;[invalid[0], invalid[1], invalid[2]] = [g.index.array[1], g.index.array[0], g.index.array[2]]
  assert.equal(facingEnvelope(g.attributes.position, invalid, 0, invalid.length, g.boundingBox), undefined)
})

function route() {
  const x = series(-20, 20, 120), z = series(-35, 5, 120)
  const g = grid(x,z,(x,z)=>.5*Math.sin(x*.7) + .75*Math.sin(z*.9))
  const m = new T.ShaderMaterial({defines: {GROUND:1, LOCAL_COLOR:1}})
  const mesh = new T.Mesh(g,m)
  mesh.userData.homeGridSize = [x.length,z.length]
  mesh.layers.enable(1)
  mesh.layers.enable(2)
  const vis = sceneryVisibility(mesh,new T.Vector3(0,1,0),true)
  function draw(cam, layer, side) {
    m.side = side
    vis.cameras(cam,cam,true)
    vis.prepare(cam,layer)
    return Array.from({length:mesh._multiDrawCount},(_,i)=>{
      const start=mesh._multiDrawStarts[i]/mesh.geometry.index.array.BYTES_PER_ELEMENT
      return [start,start+mesh._multiDrawCounts[i]]
    })
  }
  return { mesh, vis, draw }
}
test('only the primary perspective survey sheds backs; the same source reaches mirrored and sun passes', () => {
  const {mesh, vis, draw} = route()
  const eye = new T.PerspectiveCamera(65,.65,.035,1100)
  let removed = 0
  for (const x of [-8,0,9]) {
    eye.position.set(x,1.55,0)
    eye.lookAt(x+1,0,-15)
    eye.updateMatrixWorld()
    const original = draw(eye,0,T.DoubleSide)
    const candidate = draw(eye,0,T.FrontSide)
    let c=0
    for (const [start,end] of original) {
      let i=start
      for (;c<candidate.length && candidate[c][0]<end;c++){
        const [a,b]=candidate[c]
        assert(a>=i && b<=end)
        for (;i<a;i+=3){assert(planeSide(mesh.geometry,i,eye.position)<-.075);removed++}
        i=b
      }
      for (;i<end;i+=3){assert(planeSide(mesh.geometry,i,eye.position)<-.075);removed++}
    }
    assert.equal(c,candidate.length)
    for (const layer of [1,2]) assert.deepEqual(draw(eye,layer,T.FrontSide),draw(eye,layer,T.DoubleSide))
  }
  assert(removed>100)
  const ortho=new T.OrthographicCamera(-10,10,10,-10,.03,80)
  ortho.position.copy(eye.position);ortho.quaternion.copy(eye.quaternion);ortho.updateMatrixWorld()
  assert.deepEqual(draw(ortho,0,T.FrontSide),draw(ortho,0,T.DoubleSide))
  // A transformed model is not the immutable world-space survey.
  mesh.position.x=.2;mesh.updateMatrixWorld()
  assert.deepEqual(draw(eye,0,T.FrontSide),draw(eye,0,T.DoubleSide))
  vis.dispose()
})
test('keep the single-span source path instead of opening a fragmented gather', () => {
  const {mesh,vis,draw} = route()
  const eye=new T.PerspectiveCamera(130,1,.035,1100)
  eye.position.set(0,2,35)
  eye.lookAt(0,0,-12)
  eye.updateMatrixWorld()
  const baseline=draw(eye,0,T.DoubleSide)
  assert.equal(baseline.length,1)
  const trimmed = draw(eye,0,T.FrontSide)
  assert.equal(trimmed.length,1)
  const [a,b] = baseline[0], [c,d] = trimmed[0]
  assert(c>=a && d<=b && (c>a || d<b))
  for (let i=a; i<c; i+=3) assert(planeSide(mesh.geometry,i,eye.position)<-.075)
  for (let i=d; i<b; i+=3) assert(planeSide(mesh.geometry,i,eye.position)<-.075)
  vis.dispose()
})

test('range trimming keeps interior gaps and handles signed bit and word boundaries', () => {
  const mask = new Uint32Array(4)
  for (let i=0;i<128;i++) if (!(i===32 || i===61 || i===96)) mask[i>>>5] |= 1 << (i & 31)
  for (let a=0;a<128;a+=3) for (let b=a+1;b<=128;b+=5) {
    const retained = [32,61,96].filter(i=>i>=a && i<b)
    const first = firstRetained(mask,a,b)
    const end = afterLastRetained(mask,first,b)
    assert.equal(first,retained[0]??b)
    assert.equal(end,retained.length ? retained.at(-1)+1 : b)
  }
})
