import test from 'node:test'
import assert from 'node:assert/strict'
import { solvedStencilRegion, waterGradientGLSL } from '../src/water-gradient.js'
import { sandBounds, shoreWindow } from '../src/wave-layout.js'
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
  if(channel>0) return 0
  const dx=x-ox,dz=z-oz
  const margin=Math.min(dx,dz,shoreWindow.width-dx,shoreWindow.span-dz)
  if(margin>0)return smooth(shoreWindow.outer,shoreWindow.feather,margin)===1?1:0
  if(x<sandBounds.left)return 0
  const a=x-sandBounds.left,b=z-sandBounds.south
  const sx=Math.min(a,sandBounds.width-a),sz=Math.min(b,sandBounds.span-b)
  const w=sandBounds.feather+sandBounds.taper*Math.max(0,z)**2
  return smooth(sandBounds.outer,w,sx)*smooth(sandBounds.outer,sandBounds.feather,sz)===1?2:0
}
test('certified fast liquid-gradient taps stay in one fully weighted atlas, including at roaming seams', () => {
  assert.match(waterGradientGLSL,/if\(region==0\)return surfaceGradient/)
  let checked=0, window=0, sand=0
  const starts=[[-9.75,-5.25],[-5.5,-3.25],[-2.5,-7.25],[6.25,5.75],[-18.5,-9.75]]
  for (const [ox,oz] of starts) {
    for(let x=-18;x<17;x+=.13)for(let z=-10;z<15;z+=.17){
      const code=solvedStencilRegion(x,z,ox,oz)
      if(!code)continue
      checked++
      if(code===1)window++;else sand++
      for(const [dx,dz] of [[.122,0],[-.122,0],[0,.122],[0,-.122]]){
        assert.equal(reference(x+dx,z+dz,ox,oz),code,'stencil must not blend with other water')
      }
    }
  }
  assert(checked>1000 && window>1000 && sand>100)
})
test('leave the moving window boundary and stream footprint to reference waves',()=>{
 const ox=-7,oz=-4
 for(const x of [ox,ox+.15,ox+1.15,ox+shoreWindow.width-.02])
   assert.equal(solvedStencilRegion(x,oz+3,ox,oz),0)
 for(const x of [channelBounds.left-.08,channelBounds.left,channelBounds.left+5])
   assert.equal(solvedStencilRegion(x,-.5,-1,-4),0)
})
