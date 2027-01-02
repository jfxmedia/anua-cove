import assert from 'node:assert/strict'
import test from 'node:test'
import { Camera } from 'three'
import { exposure } from '../src/exposure.js'
import { compile } from '../tools/gpu-shaders.mjs'

// CPU oracle of the encoded RGBA8 grayscale radiance transfer. The same
// threshold and cap are intentionally maintained on each source sample.
const encode = l => Math.round(255 * Math.sqrt(Math.min(l,64)/(1+Math.min(l,64)))) / 255
const decode = s => s*s/Math.max(.015625,1-s*s)
const glint = s => {
  const l=decode(s), t=Math.max(0,Math.min(1,(l-.93)/(2.8-.93)))
  return l*t*t*(3-2*t)*Math.min(1,13/Math.max(l,.001))
}
const footprint = (cell, source, dest) => {
  const lo=cell*source, hi=(cell+1)*source, out=[]
  for(let p=Math.floor(lo/dest); p<Math.ceil(hi/dest); p++) {
    const weight=(Math.min(hi,(p+1)*dest)-Math.max(lo,p*dest))/source
    out.push([p,weight])
  }
  return out
}
function areaExtract(input,w,h,dw,dh) {
  const result=[]
  for(let y=0;y<dh;y++) for(let x=0;x<dw;x++) {
    let sum=0
    for(const [sy,wy] of footprint(y,h,dh)) for(const [sx,wx] of footprint(x,w,dw))
      sum+=wx*wy*glint(input[sx+sy*w])
    result.push(sum)
  }
  return result
}
function oldExtract(input,w,h,dw,dh,ratio) {
  function texel(x,y) {
    return input[Math.min(w-1,Math.max(0,x))+Math.min(h-1,Math.max(0,y))*w]
  }
  function bilinear(x,y) {
    const ix=Math.floor(x),iy=Math.floor(y),tx=x-ix,ty=y-iy
    return (1-ty)*((1-tx)*texel(ix,iy)+tx*texel(ix+1,iy))+
      ty*((1-tx)*texel(ix,iy+1)+tx*texel(ix+1,iy+1))
  }
  const result=[]
  for(let y=0;y<dh;y++) for(let x=0;x<dw;x++) {
    let sum=0
    for(let j=-1;j<=1;j++) for(let i=-1;i<=1;i++)
      sum+=(i===0?2:1)*(j===0?2:1)*glint(bilinear(
        (x+.5)*w/dw-.5+.56*ratio*i,(y+.5)*h/dh-.5+.56*ratio*j))
    result.push(sum/16)
  }
  return result
}
function energy(samples,w,h,dw,dh) {
  return samples.reduce((a,b)=>a+b,0)*w*h/(dw*dh)
}

test('every source texel is visited and total weight is conserved at odd edges and compact size', () => {
  for(const ratio of [2,3]) for(const source of [1,2,3,5,11,540,977,809,1465]) {
    const dest=Math.ceil(source/ratio), totals=new Float64Array(source)
    for(let p=0;p<dest;p++) {
      const overlaps=footprint(p,source,dest)
      assert(overlaps.length<=ratio+1)
      assert(Math.abs(overlaps.reduce((a,b)=>a+b[1],0)-1)<1e-12)
      for(const [s,v] of overlaps) {
        assert(s>=0&&s<source&&v>0)
        totals[s]+=v*source/dest
      }
    }
    assert(totals.every(v=>Math.abs(v-1)<1e-12))
  }
})

test('wet highlights stay in the seed when crossing even or odd downsampling cells, and dark surroundings do not emit', () => {
  for(const ratio of [2,3]) for(const [w,h] of [[8,8],[7,9],[11,6]]) {
    const dw=Math.ceil(w/ratio),dh=Math.ceil(h/ratio)
    for(const base of [.03,.4,.85]) {
      const dry=encode(base),bright=encode(8)
      assert.equal(glint(dry),0)
      const input=Array(w*h).fill(dry)
      assert(areaExtract(input,w,h,dw,dh).every(x=>x===0))
      let min=Infinity,max=0
      for(let i=0;i<input.length;i++) {
        input[i]=bright
        const next=energy(areaExtract(input,w,h,dw,dh),w,h,dw,dh)
        const old=energy(oldExtract(input,w,h,dw,dh,ratio),w,h,dw,dh)
        assert(Math.abs(next-glint(bright))<1e-9)
        min=Math.min(min,old);max=Math.max(max,old)
        input[i]=dry
      }
      assert(min<glint(bright)*.5,'old encoded-domain interpolation erased part of a glint')
      assert(max-min>1e-3||max===0,'old result varies with footprint phase or loses the glint entirely')
      const lit=Array(w*h).fill(bright)
      assert(areaExtract(lit,w,h,dw,dh).every(x=>Math.abs(x-glint(bright))<1e-9))
    }
  }
  assert(glint(encode(64))<=13+1e-10)
})

test('actual extraction pass compiles and retains the bounded render target and existing downstream chain', () => {
  for(const compact of [false,true]) {
    const eye=exposure(compact)
    const passes=[]
    try {
      eye.resize(809,1465,1079,1953)
      eye.render({
        setRenderTarget(target){ this.target=target },
        render(scene){passes.push({target:this.target,material:scene.children[0].material})},
      },1,new Camera())
      // Meter, four halos, final screen. No selective-mask or new bloom draw.
      assert.equal(passes.length,6)
      const extract=passes[1], {material,target}=extract
      assert.equal(material.uniforms.source.value,eye.composite.texture)
      assert.deepEqual(material.uniforms.destination.value.toArray(),[target.width,target.height])
      assert.deepEqual([target.width,target.height],[Math.ceil(809/(compact?3:2)),Math.ceil(1465/(compact?3:2))])
      const variant=compile({defines:material.defines,vert:material.vertexShader,frag:material.fragmentShader})
      assert.match(variant.fragment,/textureLoad\(img_source/)
      assert(!variant.fragment.includes('textureSample('),'extract must not interpolate encoded values')
      assert.match(variant.fragment,/textureDimensions/)
      for(let i=2;i<=4;i++) {
        assert.equal(passes[i].material.uniforms.source.value,passes[i-1].target.texture)
        assert.deepEqual([passes[i].target.width,passes[i].target.height],
          [Math.ceil(passes[i-1].target.width/2),Math.ceil(passes[i-1].target.height/2)])
      }
    }finally{eye.dispose()}
  }
})
