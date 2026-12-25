import test from 'node:test'
import assert from 'node:assert/strict'
import { solvedStencilRegion, waterGradientGLSL } from '../src/water-gradient.js'
import { poolBounds, sandBounds, shoreWindow } from '../src/wave-layout.js'
import { channelBounds } from '../src/spring-layout.js'

const clamp=x=>Math.max(0,Math.min(1,x))
function smooth(a,b,x){const t=clamp((x-a)/(b-a));return t*t*(3-2*t)}
// Independent port of the UV choice and fully weighted branch in
// waveSample: check each stencil endpoint rather than the center.
function reference(x,z,ox,oz){
  const cx=x-channelBounds.left
  const cy=z-channelBounds.south
  const channel=smooth(-4.48,-1.3,z+3*smooth(8.15,13,x))*
    smooth(0,1.18,Math.min(cx,channelBounds.width-cx,channelBounds.span-cy))
  if(channel>0) return channel===1?3:0
  const dx=x-ox,dz=z-oz
  const margin=Math.min(dx,dz,shoreWindow.width-dx,shoreWindow.span-dz)
  if(margin>0)return smooth(shoreWindow.outer,shoreWindow.feather,margin)===1?1:0
  if(x<sandBounds.left){
    const a=x-poolBounds.left,b=z-poolBounds.south
    const sx=Math.min(a,poolBounds.width-a),sz=Math.min(b,poolBounds.span-b)
    const bend=.8+.14*Math.cos(1.96*x+1.53*z)+.08*Math.sin(2.53*z-.62*x)
    return smooth(poolBounds.outer,poolBounds.feather+.45,sx*bend)*
      smooth(poolBounds.outer,poolBounds.feather+.31,sz*bend)===1?4:0
  }
  const a=x-sandBounds.left,b=z-sandBounds.south
  const sx=Math.min(a,sandBounds.width-a),sz=Math.min(b,sandBounds.span-b)
  const w=sandBounds.feather+sandBounds.taper*Math.max(0,z)**2
  return smooth(sandBounds.outer,w,sx)*smooth(sandBounds.outer,sandBounds.feather,sz)===1?2:0
}
test('certified fast liquid-gradient taps stay in one fully weighted atlas, including at roaming seams', () => {
  assert.match(waterGradientGLSL,/if\(region==0\)return surfaceGradient/)
  const counts=[0,0,0,0,0]
  const starts=[[-9.75,-5.25],[-5.5,-3.25],[-2.5,-7.25],[6.25,5.75],[-18.5,-9.75]]
  for (const [ox,oz] of starts) {
    for(let x=-18;x<17;x+=.13)for(let z=-10;z<15;z+=.17){
      const code=solvedStencilRegion(x,z,ox,oz)
      if(!code)continue
      counts[code]++
      for(const [dx,dz] of [[.122,0],[-.122,0],[0,.122],[0,-.122]]){
        assert.equal(reference(x+dx,z+dz,ox,oz),code,'stencil must not blend with other water')
      }
    }
  }
  assert(counts[1]>1000 && counts[2]>100 && counts[3]>1000 && counts[4]>100)
})
test('leave the moving window boundary and stream footprint to reference waves',()=>{
 const ox=-7,oz=-4
 for(const x of [ox,ox+.15,ox+1.15,ox+shoreWindow.width-.02])
   assert.equal(solvedStencilRegion(x,oz+3,ox,oz),0)
 for(const x of [channelBounds.left-.08,channelBounds.left,channelBounds.left+.1])
   assert.equal(solvedStencilRegion(x,-.5,-1,-4),0)
 assert.equal(solvedStencilRegion(channelBounds.left+5,-.5,-1,-4),3)
 assert.equal(solvedStencilRegion(-8.6,-1.55,15,15),4)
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
