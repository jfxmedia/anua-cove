import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Vector4 } from 'three'
import { reconstructionJitter, historyBytes, reconstructionWGSL } from '../gpu/reconstruction.js'

test('8 jitter phases are unique, subpixel bounded and periodically repeat',()=>{
  const seq=Array.from({length:8},(_,i)=>reconstructionJitter(i))
  assert.equal(new Set(seq.map(p=>p.join(','))).size,8)
  for(const p of seq)assert(p.every(x=>x>=-.5&&x<.5))
  assert.deepEqual(reconstructionJitter(8),seq[0])
})

test('jitter offsets projected UV by exactly the requested fraction of an input pixel',()=>{
  const camera=new PerspectiveCamera(65,809/1465,.035,425)
  const nominal=camera.projectionMatrix.clone()
  const p=new Vector4(.48,-.3,-2.7,1)
  const a=p.clone().applyMatrix4(nominal)
  for(let i=0;i<8;i++){
    const pair=reconstructionJitter(i),j=[pair[0]/809,pair[1]/1465]
    camera.projectionMatrix.copy(nominal)
    camera.projectionMatrix.elements[8]-=2*j[0]
    camera.projectionMatrix.elements[9]-=2*j[1]
    const b=p.clone().applyMatrix4(camera.projectionMatrix)
    assert(Math.abs((b.x/b.w-a.x/a.w)*.5-j[0])<1e-9)
    assert(Math.abs((b.y/b.w-a.y/a.w)*.5-j[1])<1e-9)
    assert.equal(a.z/a.w,b.z/b.w)
  }
})

test('color at output and depth/class at input avoid an extra motion field',()=>{
  assert.equal(historyBytes(809,1465,1079,1953),26339776)
  const old=16*809*1465+8*1079*1953
  assert(historyBytes(809,1465,1079,1953)<old)
})

test('compute reconstruction WGSL validates',async()=>{
  const {translate}=await import('naga-wasm')
  const words=translate({from:'wgsl',source:reconstructionWGSL,to:'spirv'})
  assert.equal(words[0],0x07230203)
})
