import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { filmBlendGLSL } from '../src/foam-relief.js'
import { smooth } from '../src/coast.js'

const wrap = x => x - Math.floor(x + .5)
function rankGain(phase, x, y) {
  const d2 = wrap(x) ** 2 + wrap(y) ** 2
  return 1 / Math.sqrt(1 - 2 * phase * (1 - phase) * d2 / (d2 + .00195))
}
function oldGain(phase, x, y) {
  return 1 / Math.sqrt(1 - 2 * phase * (1 - phase) * smooth(.000004, .0036, x*x+y*y))
}
test('drainage rank wraps periodic chart offsets and preserves endpoint contrast', () => {
  assert.match(filmBlendGLSL, /vec2 d=fract\(separation\+\.5\)-\.5/)
  assert.match(filmBlendGLSL, /float apart=d2\/\(d2\+\.00195\)/)
  assert.match(filmBlendGLSL, /5\.65\*rankGain\(weight,paths\.xy-paths\.zw\)/)
  for(let i=0;i<=20;i++){
    const phase=i/20
    assert.equal(rankGain(phase,0,0),1)
    assert.equal(rankGain(phase,1,-2),1)
    assert(Math.abs(rankGain(phase,.03125,0)-rankGain(phase,1.03125,-2))<1e-12)
    for (let d=0;d<.5;d+=.01) {
      const v=rankGain(phase,d,0)
      assert(v>=1&&v<=Math.SQRT2)
      assert(Math.abs(v-rankGain(1-phase,d,0))<1e-12)
    }
  }
  assert.equal(rankGain(0,.14,-.08),1)
  assert.equal(rankGain(1,.14,-.08),1)
  assert(Math.abs(rankGain(.5,.0625,0)-1.224933) < .002)
})

test('measured rank atlas keeps substantially steadier halfway contrast across drift charts', async () => {
  const {data,info}=await sharp('public/assets/foam.png').ensureAlpha().raw().toBuffer({resolveWithObject:true})
  let w=info.width, h=info.height
  assert.equal(w,h)
  let values=Float64Array.from({length:w*h},(_,i)=>data[i*4+3])
  for(let mip=0;mip<=4;mip++){
    const mean=values.reduce((a,b)=>a+b,0)/values.length
    const variance=values.reduce((a,b)=>a+(b-mean)**2,0)
    let oldError=0,newError=0,count=0
    for(const [dx0,dy0] of [[8,0],[16,0],[24,0],[32,0],[48,0],[64,0],[23,23],[0,32],[512,0]]){
      const dx=Math.round(dx0/2**mip),dy=Math.round(dy0/2**mip)
      let covariance=0
      for(let y=0;y<h;y++)for(let x=0;x<w;x++)covariance+=(values[y*w+x]-mean)*(values[((y+dy)%h)*w+(x+dx)%w]-mean)
      const rho=covariance/variance
      for(const phase of [.25,.5,.75]){
        const raw=Math.sqrt(1-2*phase*(1-phase)*(1-rho))
        oldError+=Math.abs(raw*oldGain(phase,dx/w,dy/h)-1)
        newError+=Math.abs(raw*rankGain(phase,dx/w,dy/h)-1)
        count++
      }
    }
    assert(newError/count < .55*oldError/count, JSON.stringify({mip,oldError:oldError/count,newError:newError/count}))
    if(mip===4)break
    const n=w/2,m=h/2,next=new Float64Array(n*m)
    for(let y=0;y<m;y++)for(let x=0;x<n;x++){const a=2*y*w+2*x;next[y*n+x]=(values[a]+values[a+1]+values[a+w]+values[a+w+1])*.25}
    values=next;w=n;h=m
  }
})

test('packed incoming lip softens fine relief but keeps solved crest tilt', async () => {
  const {readFile} = await import('node:fs/promises')
  const shader = await readFile(new URL('../src/water.js', import.meta.url), 'utf8')
  assert.match(shader,/float packedFront=smoothstep\(\.20,\.70,density\)\*smoothstep\(\.12,\.55,max\(inflow,layers\)\)/)
  assert(shader.indexOf('ridgeSlope*=mix(1.,.30,packedFront);')<shader.indexOf('vec2 tilt=ridgeSlope+webWeight*(localGradient+.5*toe.xy);'))
  const gate=(density,inflow,layers)=>smooth(.20,.70,density)*smooth(.12,.55,Math.max(inflow,layers))
  assert.equal(gate(1,0,0),0)
  assert.equal(gate(0,1,1),0)
  assert.equal(gate(1,1,1),1)
  assert(gate(.4,.4,0)>0&&gate(.4,.4,0)<1)
})
