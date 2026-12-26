import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { BrushField, hingeSide, hingeGLSL } from '../src/brush.js'
import { packWorldHinges, worldHingeIDs } from '../src/hinge-layout.js'
import { sceneryVisibility } from '../src/visibility.js'
import { definesFor } from '../gpu/layout.js'
import { makeSurface } from '../src/surfaces.js'
import { compile } from '../tools/gpu-shaders.mjs'

function fixture(packed=true) {
  const brush=new BrushField(packed)
  const roots=[[1,2,3],[100,120,140],[1,0,0]]
  const ids=roots.map(p=>brush.register(...p, .71))
  const world=new T.Scene(),g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute([
    1.9,2.5,3.4, 100.5,120.125,140.1, .00001,0.04,0.1, -2,0,1
  ],3))
  g.setAttribute('hinge',new T.Float32BufferAttribute([
    ...roots[0],ids[0], ...roots[1],ids[1], ...roots[2],ids[2], -2,0,1,0
  ],4))
  g.setIndex([0,1,2,1,2,3])
  const m=new T.Mesh(g,new T.ShaderMaterial({defines:{FLEX:1,FOLIAGE:1,LOCAL_COLOR:1}}))
  m.layers.enable(3);world.add(m)
  return { brush,m,world,ids }
}

test('packed vertices preserve IDs, exact Float32 pivots, and cancellation cases',()=>{
 const {brush,m,world,ids}=fixture()
 const g=m.geometry,hinge=g.attributes.hinge.array.slice(),rest=g.attributes.position.array.slice()
 const expected=worldHingeIDs(g,brush)
 assert.deepEqual([...expected.slots],[ids[0],ids[1],-ids[2],0])
 const stats=packWorldHinges(world,brush)
 assert.equal(stats.meshes,1)
 assert.equal(stats.needsRestFetch,1)
 assert.equal(stats.savedBytes,48)
 assert.equal(stats.pivotBankBytes,hingeSide*hingeSide*16)
 assert(brush.rotations.image.height===hingeSide*2)
 assert.deepEqual(g.attributes.position.array,rest)
 assert.equal(g.attributes.hinge,undefined)
 assert.equal(definesFor(m).PACKED_HINGE,1)
 const a=g.attributes.packedHingeID.array
 for(let i=0;i<a.length;i++){
   const slot=Math.abs(a[i]),pos=i*3,h=i*4
   assert.equal(slot,hinge[h+3])
   if(!slot)continue
   assert.deepEqual([...brush.data.subarray((hingeSide*hingeSide+slot)*4,(hingeSide*hingeSide+slot)*4+3)],[...hinge.subarray(h,h+3)])
   const original=Array.from(rest.subarray(pos,pos+3),(v,j)=>Math.fround(hinge[h+j]+Math.fround(v-hinge[h+j])))
   if(a[i]>0)assert.deepEqual(original,[...rest.subarray(pos,pos+3)])
 }
 assert.match(hingeGLSL,/packedHingeID>0.*q.xyz/)
})

test('pivot bank remains untouched by brush rotation updates, resets and partial rows',()=>{
 const {brush,ids}=fixture()
 const other=hingeSide*hingeSide*4
 const pivots=brush.data.slice(other)
 for (const id of ids) {
  const h=brush.hinges[id]
  h.rotation.set(.1,.2,.3,.92)
  h.rotation.toArray(brush.data,id*4)
  brush.active.add(h)
  brush.dirty.add(id)
 }
 brush.ready=true
 brush.upload()
 for(const range of brush.rotations.updateRanges)assert(range.start+range.count<=other)
 brush.reset()
 assert.deepEqual(brush.data.subarray(other),pivots)
 const id=brush.register(.7, .8, .9)
 brush.upload()
 assert(brush.rotations.updateRanges.some(r=>r.start===id*4))
 assert(brush.rotations.updateRanges.some(r=>r.start===other+id*4))
})

test('unsupported, shared, local-transform, invalid or skinned layouts stay original',()=>{
 const a=fixture(false);assert.equal(packWorldHinges(a.world,a.brush).meshes,0)
 const b=fixture();b.m.position.x=.001;assert.equal(packWorldHinges(b.world,b.brush).meshes,0)
 const c=fixture();c.world.add(c.m.clone());assert.equal(packWorldHinges(c.world,c.brush).meshes,0)
 const d=fixture();d.m.geometry.attributes.hinge.setX(0,2);assert.equal(packWorldHinges(d.world,d.brush).fallback,1)
 const e=fixture();e.m.userData.moving=true;assert.equal(packWorldHinges(e.world,e.brush).meshes,0)
 for(const f of [a,b,c,d,e])assert(f.m.geometry.attributes.hinge)
})

test('visibility snapshots full swept bounds before the input is packed',()=>{
 const {brush,m,world}=fixture()
 // Synthetic tile same expanded motion extents before/after compaction.
 const p=[],h=[],ix=[]
 for(let n=0;n<940;n++)for(let k=0;k<3;k++){
  p.push(k*.02,1,-3-n*.003);h.push(1,2,3,1);ix.push(ix.length)
 }
 m.geometry.setAttribute('position',new T.Float32BufferAttribute(p,3))
 m.geometry.setAttribute('hinge',new T.Float32BufferAttribute(h,4))
 m.geometry.setIndex(ix)
 const v=sceneryVisibility(world,new T.Vector3(0,1,0),true)
 const camera=new T.PerspectiveCamera(65,1,.035,425)
 camera.updateMatrixWorld()
 v.cameras(camera,camera,true,new Set([brush.hinges[1]]))
 v.prepare(camera,0)
 const before=m.geometry.drawRange.count
 assert(before>0)
 assert.equal(packWorldHinges(world,brush).meshes,1)
 v.prepare(camera,0)
 assert.equal(m.geometry.drawRange.count,before)
 v.dispose()
})

test('lit and depth WGSL use a smaller float vertex input but the same textures',()=>{
 const material=makeSurface({multisample:{value:true}}, {'blade':{},'blade-n':{}}, 'blade',['FLEX','FOLIAGE','DOUBLE','LOCAL_COLOR'])
 for(const m of [material,material.sunPass]){
   const mesh=new T.Mesh(new T.BufferGeometry(),m)
   const base=definesFor(mesh)
   const variants=[base,{...base,PACKED_HINGE:1}].map(defines=>compile({defines,vert:m.vertexShader,frag:m.fragmentShader}))
   const [old, packed]=variants
   assert(old.attributes.includes('hinge') && !old.attributes.includes('packedHingeID'))
   assert(packed.attributes.includes('packedHingeID') && !packed.attributes.includes('hinge'))
   assert.deepEqual(packed.textures,old.textures)
 }
})
