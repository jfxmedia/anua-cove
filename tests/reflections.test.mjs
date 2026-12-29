import { test } from 'node:test'
import assert from 'node:assert/strict'
import { falls, pool } from '../src/jungle-creek.js'
import { PerspectiveCamera } from 'three'
import { mirrorHeight, mirrorVisibility, reflectionGLSL } from '../src/reflection.js'
import { head, section } from '../src/spring-layout.js'

test('the mirror tracks the resting surface from the sea to the raised spring', () => {
  assert.equal(mirrorHeight(-2.6, -1), 0)
  assert.equal(mirrorHeight(6.85, -4), 0)
  assert.equal(mirrorHeight(-4, 14.48), 0)
  assert.equal(mirrorHeight(6.83, 14.72), 0.234)
  for (let z = 0; z < 16.4; z += 0.3) {
    assert.equal(mirrorHeight(section(z), z), head(z))
  }
})

test('moving across the curved banks never jumps the reflected camera to sea level', () => {
  for (const z of [1, 4, 7.5, 10.75, 14.7, 16.25]) {
    let last = 0
    for (let x = 0; x <= 18; x += 0.01) {
      const h = mirrorHeight(x, z)
      assert(h >= 0 && h <= head(z))
      assert(Math.abs(h - last) < 0.003)
      last = h
    }
    assert.equal(last, 0)
  }
})


test('the sea-level depth hint cannot hide reflections on the raised jungle pool', () => {
  const lens = new PerspectiveCamera()
  const visibility = mirrorVisibility(() => ({ sample() { assert.fail('sea probe in pool view') } }))
  lens.position.set(pool.x, 3.2, pool.z)
  lens.lookAt(falls.x, falls.y + falls.drop, falls.z)
  lens.updateMatrixWorld()
  visibility.sample(lens, 0)
  assert.equal(visibility.hidden(lens, .1, true), false)
  assert.equal(mirrorHeight(pool.x, pool.z), falls.y)
})

test('shallow mirror confidence reuses both existing reads and keeps the ground path and border intact', async () => {
  const { readFile } = await import('node:fs/promises')
  const shader=reflectionGLSL.slice(reflectionGLSL.indexOf('vec4 coastReflection('),reflectionGLSL.indexOf('float waterFresnel('))
  assert.equal([...shader.matchAll(/textureLod\(source,/g)].length,2)
  assert(shader.indexOf('if(valid<=0.)return vec4(0.);')<shader.indexOf('vec4 hitSample=textureLod(source,'))
  assert.match(shader,/float uncertain=smoothstep\(\.02,\.12,abs\(hitSample\.a-a\)\);/)
  assert.match(shader,/rgb=mix\(rgb,readLight\(originSample\.rgb\),guard\*uncertain\*originValid\)/)
  const water=await readFile(new URL('../src/water.js',import.meta.url),'utf8')
  const ground=await readFile(new URL('../src/surfaces.js',import.meta.url),'utf8')
  assert.match(water,/float guard=phoneEffects\?\(1\.-smoothstep\(\.06,\.23,column\)\):0\.;/)
  assert.match(ground,/coastReflection\(sandReflection,mirrorVP,pos,refl,blur,0\.\)/)
})

test('confidence is continuous, bounded and vanishes in deep or consistent reflection', () => {
  const smooth=(lo,hi,x)=>{const t=Math.max(0,Math.min(1,(x-lo)/(hi-lo)));return t*t*(3-2*t)}
  const alpha=z=>z/(z+8)
  const fallback=(column,origin,hit,valid=1,phone=true)=>
    (phone?1-smooth(.06,.23,column):0)*smooth(.02,.12,Math.abs(alpha(origin)-alpha(hit)))*valid
  assert.equal(fallback(.045,3,3),0)
  assert.equal(fallback(.045,3,100,0),0)
  assert.equal(fallback(.045,3,100,1,false),0)
  assert.equal(fallback(.23,3,100),0)
  assert.equal(fallback(.045,3,100),1)
  assert(fallback(.1,3,10)>0&&fallback(.1,3,10)<1)
  for(let depth=.001;depth<.35;depth+=.001){
    assert(fallback(depth,3,100)<=fallback(depth-.001,3,100)+1e-12)
    assert(Math.abs(fallback(depth,3,100)-fallback(depth-.001,3,100))<.01)
  }
})
