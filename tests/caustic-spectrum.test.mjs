import test from 'node:test'
import assert from 'node:assert/strict'
import { causticCarriers, causticPhaseFields, causticSpectrumGLSL, shortWaveField } from '../src/caustic-spectrum.js'
import { facetsGLSL } from '../src/caustics.js'
import { readFileSync } from 'node:fs'

test('the same continuous short-wave height generates the physical optical gradient',()=>{
 let worst=0,energy=0,count=0
 const delta=.00001
 for(const t of [.14,1.07,3.88,9.26])for(let z=-2.29;z<4.01;z+=.173)for(let x=-5.17;x<1.09;x+=.187){
  const f=shortWaveField(x,z,t)
  const dx=(shortWaveField(x+delta,z,t).height-shortWaveField(x-delta,z,t).height)/(2*delta)
  const dz=(shortWaveField(x,z+delta,t).height-shortWaveField(x,z-delta,t).height)/(2*delta)
  worst=Math.max(worst,Math.abs(dx-f.sx),Math.abs(dz-f.sz))
  energy+=f.sx*f.sx+f.sz*f.sz;count++
 }
 assert(worst<2e-8,'finite-difference gradient mismatch: '+worst)
 const rms=Math.sqrt(energy/count)
 assert(Math.abs(rms/.15607544-1)<.05,'short-wave roughness changed: '+rms)
})

test('seven physical carriers resist a new unresolved high-frequency alias',()=>{
 assert.equal(causticCarriers.length,7);assert.equal(causticPhaseFields.length,2)
 let peak=0
 for(const [kx,kz,a,omega,phase,ma,mb] of causticCarriers){
  const k=Math.hypot(kx,kz)
  assert(Math.abs(omega-Math.sqrt(9.81*k+7.2e-5*k*k*k))<.00002)
  // Exact bound of the affine gradient over the modulation cosine box.
  // A convex Euclidean norm is maximal at a corner, not an interior point.
  for(const u of [-1,1])for(const v of [-1,1]){
   const dx=kx+ma*u*causticPhaseFields[0][0]+mb*v*causticPhaseFields[1][0]
   const dz=kz+ma*u*causticPhaseFields[0][1]+mb*v*causticPhaseFields[1][1]
   peak=Math.max(peak,Math.hypot(dx,dz))
  }
 }
 assert(2*Math.PI/peak>.247,'phase creates a shorter-than-designed wavelength')
 assert.equal(causticSpectrumGLSL.match(/\bcos\(/g).length,3)
 assert.equal(causticSpectrumGLSL.match(/\bsin\(/g).length,1)
 assert(facetsGLSL.includes(causticSpectrumGLSL))
 assert.equal(facetsGLSL.match(/\bvec2 windSlope\(/g).length,1)
 assert(!facetsGLSL.includes('CAUSTIC_SPECTRUM_VARIATION'))
 // Both normal production shaders consume the single shared slope field.
 for (const name of ['caustics', 'water']) {
  const source=readFileSync(new URL('../src/'+name+'.js',import.meta.url),'utf8')
  assert.match(source,/facetsGLSL\s*\+/)
  assert.match(source,/lensSlope\(/)
 }
})
