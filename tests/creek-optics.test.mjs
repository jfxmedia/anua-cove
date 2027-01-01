import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { land, smooth } from '../src/coast.js'
import { creekAt, falls, pool } from '../src/jungle-creek.js'
import { waveVert, waveFrag } from '../src/water.js'
import { compile } from '../tools/gpu-shaders.mjs'
import { textureRequirements } from '../gpu/texture-limits.js'

// Confidence equations from the new shader, evaluated against real creek
// geometry. The receiver and the entry must belong to the same wet reach.
function confidence(receiver, waterY) {
  const c = creekAt(receiver[0], receiver[2])
  if (!c || c.bank > 1.25) return 0
  const wet = c.level - land(receiver[0], receiver[2])
  const receiverDepth = c.level - receiver[1]
  return smooth(-.015, .035, wet)*smooth(0, .04, receiverDepth)*
    (1-smooth(.04, .16, receiverDepth-wet))*(1-smooth(.13, .50, Math.abs(c.level-waterY)))
}

test('the real creek gravel and submerged stones can survive a grazing haze fallback but never the upper shelf', () => {
  let valid = 0
  for (let x = pool.x - 2; x < falls.x - .7; x += .15) {
    for (let z = pool.z - 2; z < pool.z + 2; z += .15) {
      const bed = land(x,z), c = creekAt(x,z)
      if (!c || c.level !== falls.y || c.level - bed < .08) continue
      const receiver = [x, bed, z], stone = [x, c.level - .055, z]
      assert(confidence(receiver, falls.y) > .99)
      assert(confidence(stone, falls.y) > .99)
      assert.equal(confidence([x,c.level+.03,z],falls.y),0)
      assert.equal(confidence(receiver,falls.y+falls.drop),0)
      valid++
    }
  }
  assert(valid > 500)
  assert.equal(confidence([-8,-.2,4],falls.y),0)
  assert.match(waveFrag,/receiver=pos-view\*\(thickness\*length\(cameraPosition-pos\)\/here\)/)
  assert.match(waveFrag,/if\(creekOptics>0\. && haze>\.005\)/)
  assert.match(waveFrag,/if\(inCreekChart\(receiver.xz\)\)/)
  assert.match(waveFrag,/haze\*=1\.-recover/)
  assert.match(waveFrag,/bottom=mix\(vec3\(\.41,\.385,\.292\)\*air\*skyShare,lagoon,creekOptics\)/)
  const shading=waveFrag.slice(waveFrag.indexOf('void main()'))
  assert.deepEqual([...shading.matchAll(/\bbedLight\(([^)]*)\)/g)].map(m=>m[1]),['pixelCoord,baseDepth,bedSun'])
  assert(shading.includes('bedSun=clearSun*(1.-smoothstep(9.,22.,here))'))
})

test('geometrical grazing rays from the low bank regain visible gravel rather than a generic sand veil', () => {
  // Centre-ray analytical samples, not a rendered image. Same opaque
  // receiver and water entry on both versions. Include oblique views,
  // where the old path-length blend replaces some genuine submerged detail.
  const eye=[8,2,21]
  let count=0, hazeSum=0, recovered=0
  for(let x=9;x<15;x+=.1) for(let z=19.5;z<24.5;z+=.1){
    const c=creekAt(x,z), bed=land(x,z)
    if(!c || c.level!==falls.y || c.level-bed<=.075)continue
    const d=[x-eye[0],bed-eye[1],z-eye[2]], path=Math.hypot(...d)
    const t=(falls.y-eye[1])/d[1]
    const entry=[eye[0]+d[0]*t,eye[2]+d[2]*t]
    const site=creekAt(...entry), water=falls.y-land(...entry)
    if(!site || site.level!==falls.y || water<=.045 || entry[1]<18.5)continue
    const thickness=path*(1-t), mu=-d[1]/path
    const ct=Math.sqrt(1-(1-mu*mu)/1.333**2)
    const column=Math.min(water,thickness*mu)
    const haze=smooth(1.18,5,thickness/Math.max(.01,water/ct))*smooth(.04,.65,column)
    if(haze<=.005)continue
    const recover=confidence([x,bed,z],falls.y)*smooth(.005,.055,haze)
    assert(recover>=0 && recover<=1)
    hazeSum+=haze
    recovered+=haze*recover
    count++
  }
  assert(count>1500)
  assert(recovered/hazeSum>.75) // >75% of the artificial fallback removed on these rays
})

test('wrong reflecting planes fall back smoothly while matching lower or upper levels keep full mirror weight', () => {
  const coverage=(plane,y,inland=1)=>1-inland*smooth(.16,.58,Math.abs(plane-y))
  for(const h of [falls.y, falls.y+falls.drop]){
    for(let ripple=-.12;ripple<=.12;ripple+=.002) assert.equal(coverage(h,h+ripple),1)
  }
  assert.equal(coverage(falls.y, falls.y+falls.drop),0)
  assert.equal(coverage(falls.y+falls.drop, falls.y),0)
  assert.equal(coverage(falls.y+falls.drop, falls.y,0),1)
  assert(coverage(falls.y, falls.y+.3)>.5 && coverage(falls.y, falls.y+.3)<1)
  const r=readFileSync(new URL('../src/renderer.js',import.meta.url),'utf8')
  assert.equal([...r.matchAll(/u\.mirrorHeight\.value\s*=/g)].length,1)
  assert.match(r,/renderer\.render\(world, mirrorCam\)[\s\S]*?projection\.reflectionVP\.value\.multiplyMatrices\([\s\S]*?\)\s+u\.mirrorHeight\.value = plane\.height\s+plane\.drawn\(\)/)
  assert.match(waveFrag,/if\(mirrorDetail>0 && planeCoverage>0\.\)/)
  assert.match(waveFrag,/coast\.a\*=planeCoverage/)
})

test('the short optical waves travel outwards at gravity-capillary phase speeds', () => {
  const [, k1, k2] = waveFrag.match(/vec2 k=vec2\(([\d.]+),([\d.]+)\);/)
  const [, w1, w2] = waveFrag.match(/k\*radius-vec2\(([\d.]+),([\d.]+)\)\*t/)
  const speeds = []
  for (const [k, omega] of [[+k1, +w1], [+k2, +w2]]) {
    assert(Math.abs(omega - Math.sqrt(9.81*k + .0000728*k**3)) < .005)
    assert(omega / 30 < Math.PI)
    speeds.push(omega / k)
  }
  assert(speeds[0] > speeds[1] && speeds[1] > 0)
  assert.match(waveFrag, /drape\+=rippleFront\*reach\*/)
  assert.match(waveFrag, /reach=fallSpray\[2\]\.w\*/)
})

test('the two longer wave trains steer a guarded Snell ray only in the active pool', () => {
  const [, k1, k2] = waveFrag.match(/vec2 waveNumber=vec2\(([\d.]+),([\d.]+)\);/)
  for (const k of [+k1, +k2]) {
    const wavelength = 2 * Math.PI / k
    assert(wavelength > .16 && wavelength < .28)
  }
  assert.match(waveFrag, /packet=waveNumber\*path-omega\*t/)
  assert.match(waveFrag, /poolChop>\.001 && eyeDepth<=0\.[\s\S]*?poolLens\(view,underRay/)
  assert.match(waveFrag, /flatRay=refract\(-eye,vec3\(0\.,1\.,0\.\),1\.\/1\.333\)/)
  assert.match(waveFrag, /textureGather\(depth,st,0\)/)
  assert.match(waveFrag, /textureLod\(depth,uv\+\.5\*offset,0\.\)/)
  assert.match(waveFrag, /textureLod\(under,lens\.xy,0\.\)/)
  assert.match(waveFrag, /if\(lens\.a>0\.\)bottom=mix\(poolBedLight/)
})

test('the production sea shader still compiles on both WebGPU texture layouts',() => {
  for(const defines of [{},{SEPARATE_SEA:1}]){
    const shader=compile({defines,vert:waveVert,frag:waveFrag})
    assert(shader.uniforms.some(u=>u.name==='mirrorHeight'))
    assert(shader.uniforms.some(u=>u.name==='fallSpray' && u.count===3))
    assert.match(shader.fragment, /reflectedFall_/)
    const limits=textureRequirements([shader])
    assert(limits.maxSamplersPerShaderStage<=16)
    if(!defines.SEPARATE_SEA)assert(limits.maxSampledTexturesPerShaderStage<=16)
  }
})
