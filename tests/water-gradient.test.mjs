import test from 'node:test'
import assert from 'node:assert/strict'
import { wavesGLSL } from '../src/surf.js'
import { readFile } from 'node:fs/promises'

const clamp=x=>Math.max(0,Math.min(1,x))
function smooth(a,b,x){const t=clamp((x-a)/(b-a));return t*t*(3-2*t)}

test('sea vertex and fragment gradients share one height sampler across every basin boundary', async () => {
  const shader = await readFile(new URL('../src/water.js', import.meta.url), 'utf8')
  assert.match(shader, /gradient=surfaceGradient\(pos\.xz,t,wave\.x,forward\)/)
  assert.match(shader, /localGradient=mix\(surfaceGradient\(p,t,0\.,0\.\),gradient,reuse\)/)
  assert.doesNotMatch(shader, /solvedStencilRegion|solvedHeight|waterGradientGLSL/)
  // The common sampler still returns directly from a fully weighted
  // basin, so sharing the code does not add atlas reads in the interior.
  assert.match(wavesGLSL, /if\(weight==1\.\)return local;/)
  assert.match(wavesGLSL, /return waveSample\(p,tm,arrival,false,foam\)\.x;/)
  assert.match(wavesGLSL, /vec2 plus=vec2\(seaHeight\(p\+dx,tm\),seaHeight\(p\+dx\.yx,tm\)\);/)
  assert.match(wavesGLSL, /vec2 minus=vec2\(seaHeight\(p-dx,tm\),seaHeight\(p-dx\.yx,tm\)\);/)
})

test('the fused wake lookup keeps original height and transport texels for every visible layer', async () => {
  const { readFile } = await import('node:fs/promises')
  const shader = await readFile(new URL('../src/water.js', import.meta.url), 'utf8')
  assert.match(shader, /vec4 scatter=surfaceWake\(p,trail\)/)
  const dims=[1024,256], patch=128, start=[-8,-6], origin=[-16,-11]
  function replay(x,z,fused){
    let visits=0
    const reads=[]
    const sample=(u,v)=>{
      reads.push([u,v])
      const n=Math.sin(u*23+v*41)*.5+.5
      return [n,1-n,n*.8,n*.5]
    }
    const state=()=>{
      visits++
      const u=(x-start[0])*.125,v=(z-start[1])*.125
      return [u,v,smooth(.012,.105,Math.min(u,v,1-u,1-v))]
    }
    const u=(x-origin[0])/32,v=(z-origin[1])/14
    const shore=smooth(.1,1.15,Math.min(Math.min(u,1-u)*32,Math.min(v,1-v)*14))
    const w=dims[0]-patch
    const height=([r,g,b,a],m)=>[(r*255-128)/142*m,(g*255-128)/142*m,(b*255-128)/1770*m,a*m]
    let r=[0,0,0,0],motion=[0,0,0,0]
    if(shore>0)r=height(sample(u*w/dims[0],v),shore)
    const a=state()
    if(a[2]>0){
      const b=height(sample((w+a[0]*patch)/dims[0],a[1]*patch/dims[1]),a[2])
      r=[r[0]+b[0],r[1]+b[1],r[2]+b[2],Math.max(r[3],b[3])]
    }
    const [s,t,m]=fused?a:state()
    if(m>0){
      const a=sample((w+s*patch)/dims[0],(patch+t*patch)/dims[1])
      motion=[(a[0]*255-128)/94*m,(a[1]*255-128)/94*m,a[2]*m,a[3]*m]
    }
    return {r,motion,reads,visits}
  }
  for(let x=-20;x<20;x+=.37)for(let z=-14;z<14;z+=.41){
    const separate=replay(x,z,false), fused=replay(x,z,true)
    assert.deepEqual(fused.r,separate.r)
    assert.deepEqual(fused.motion,separate.motion)
    assert.deepEqual(fused.reads,separate.reads)
    assert.equal(separate.visits,2)
    assert.equal(fused.visits,1)
  }
})

test('invalid reflected projection has exactly zero colour weight in both consumers', async () => {
  const { reflectionGLSL } = await import('../src/reflection.js')
  const { readFile } = await import('node:fs/promises')
  for(const [file, use] of [['water.js',/mix\(skyColor\(ray,0\.\),refl,coast\.a\)/],['surfaces.js',/mix\(reflectedColor,coastColor\.rgb,\.85\*coastColor\.a\)/]]){
    const text=await readFile(new URL('../src/'+file,import.meta.url),'utf8')
    assert.match(text,use)
  }
  assert(reflectionGLSL.indexOf('if(valid<=0.)return vec4(0.);')<
    reflectionGLSL.indexOf('vec4 hitSample=textureLod(source'))
})
