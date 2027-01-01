import test from 'node:test'
import assert from 'node:assert/strict'
import { wavesGLSL, seaFragmentWavesGLSL, projectorWavesGLSL, gradientStep } from '../src/surf.js'
import { creekGLSL, creekRows, creekTop, creekWater } from '../src/creek-water.js'
import { brinkLift } from '../src/brink.js'
import { flowFraction } from '../src/rain-cycle.js'
import { creekAt, falls } from '../src/jungle-creek.js'
import { readFile } from 'node:fs/promises'
import { poolWeight } from '../src/tide-pool.js'
import { sandBounds, poolBounds, shoreWindow } from '../src/wave-layout.js'
import { channelBounds, channelWeight } from '../src/spring-layout.js'

const clamp=x=>Math.max(0,Math.min(1,x))
function smooth(a,b,x){const t=clamp((x-a)/(b-a));return t*t*(3-2*t)}

test('sea vertex and fragment gradients share one height sampler across every basin boundary', async () => {
  const shader = await readFile(new URL('../src/water.js', import.meta.url), 'utf8')
  assert.match(shader, /gradient=surfaceGradient\(pos\.xz,t,wave\.x,forward\)/)
  assert.match(shader, /const waveFrag =[\s\S]*?seaFragmentWavesGLSL \+/)
  assert.match(shader, /localGradient=mix\(surfaceGradient\(p,t,interior\),gradient,reuse\)/)
  assert.doesNotMatch(shader, /solvedStencilRegion|solvedHeight|waterGradientGLSL/)
  // Both shaders must sample the same local height and evaluate the
  // same incident wave. The fragment delays the fully solved return.
  for (const source of [wavesGLSL, seaFragmentWavesGLSL]) {
    assert.ok(source.includes('channel>0.?channel:poolMix(p)'))
    assert.ok(source.includes('dot(cell.rg,vec2(65280.,255.))/32768.-1.'))
    assert.ok(source.includes('channel>0.?springAt(p):basin(p)'))
  }
  const basin = source => source.slice(source.indexOf('vec4 basin('), source.indexOf('vec2 beachUV('))
  assert.equal(basin(seaFragmentWavesGLSL), basin(wavesGLSL))
  const incident = s => s.match(/float edge=min\(24\.-abs\(p.x\)[\s\S]*?return mix\(raw,local,weight\);/)[0]
    .replace('islandPathAt(coords.zw)', 'islandPath(p)')
  assert.equal(incident(seaFragmentWavesGLSL), incident(wavesGLSL))
  assert.ok(seaFragmentWavesGLSL.includes('return vec4((p+vec2(24.,12.))/vec2(48.,18.),3.*(p+vec2(64.,44.)));'))
  // The common sampler still returns directly from a fully weighted
  // basin, so sharing the code does not add atlas reads in the interior.
  assert.match(wavesGLSL, /if\(weight==1\.\)return local;/)
  assert.match(wavesGLSL, /return waveSample\(p,tm,arrival,false,foam\)\.x;/)
  assert.match(wavesGLSL, /vec2 plus=vec2\(seaHeight\(p\+dx,tm\),seaHeight\(p\+dx\.yx,tm\)\);/)
  assert.match(wavesGLSL, /vec2 minus=vec2\(seaHeight\(p-dx,tm\),seaHeight\(p-dx\.yx,tm\)\);/)
})

test('the eye and sunlight differentiate the feeder and pool on their own sides of the drop', () => {
  for (const source of [wavesGLSL, projectorWavesGLSL, seaFragmentWavesGLSL]) {
    const [plus, minus] = source === seaFragmentWavesGLSL ? ['heights.x', 'heights.z'] : ['plus.x', 'minus.x']
    assert.ok(source.includes(creekGLSL))
    assert.ok(source.includes(`${plus}=brinkTap(p,p.x+dx.x,${plus})`))
    assert.ok(source.includes(`${minus}=brinkTap(p,p.x-dx.x,${minus})`))
  }
  assert.ok(wavesGLSL.indexOf('plus.x=brinkTap(') < wavesGLSL.indexOf('if(forward>=1.)return slope'))
  assert.match(creekGLSL, /upper!=\(x>=15\.5\)/)

  // Replay the resting survey at both f32 neighbours of the crossing
  // and where each stencil becomes entirely local again. A wave sent
  // down the pool must survive on the unmodified side of the stencil.
  const f = Math.fround, h = f(gradientStep)
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  const field = creekWater({ image, userData: { updateRects: new Map() } })
  for (const time of [8, 90, 150, 355]) {
    const stage = flowFraction(time)
    const continuation = x => falls.y + falls.drop + .058 * (x - falls.x) + brinkLift(x - falls.x, stage)
    for (const offset of [-h, 0, h]) for (const delta of [-1e-6, 0, 1e-6]) {
      const x = f(falls.x + offset + delta), upper = x >= falls.x
      const raw = u => f(field.level(u, falls.z, 0, time))
      const tap = (u, wave = 0) => upper === (u >= falls.x) ? raw(u) + wave :
        f(upper ? continuation(u) : falls.y)
      const a = f(x - h), b = f(x + h)
      const target = upper ? (continuation(b) - continuation(a)) / (2*h) : 0
      const forward = upper ? (continuation(b) - continuation(x)) / h : 0
      assert.ok(Math.abs((tap(b) - tap(a)) / (2*h) - target) < 3e-6)
      assert.ok(Math.abs((tap(b) - raw(x)) / h - forward) < 3e-6)
      assert.ok(target >= 0 && target < .22)
      if (offset === 0) assert.ok((raw(b) - raw(a)) / (2*h) > 7)
      if (!upper && b >= falls.x) {
        assert.equal(tap(b, .01), tap(b))
        assert.equal(tap(a, .01), tap(a) + .01)
      }
    }
    // The last few tenths steepen as the current leaves its support.
    // Both ends of the approach meet the unchanged survey continuously.
    for (let i = 0; i < 70; i++) {
      const x = falls.x + i / 100
      const y = field.level(x, falls.z, 0, time)
      assert.ok(Math.abs(y - continuation(x)) < .00001)
      assert.ok(Math.abs(field.level(x + .01, falls.z, 0, time) - y) < .003)
    }
  }
  const lip = t => field.level(falls.x, falls.z, 0, t)
  assert.ok(lip(8) - lip(150) > .04)
  assert.equal(lip(8), lip(355))
})

test('the last current texel of the pool cannot slow the launch over the brink', () => {
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  creekWater({ image, userData: { updateRects: new Map() } })
  // Read the actual two encoded current texels straddling the brink.
  const at = (falls.x - 3) * 5.625 + .25
  const left = Math.floor(at - .5), right = left + 1
  const velocity = i => {
    const row = Math.floor((falls.z - 16) * 5.625 - .25)
    const k = 4 * (192 + i + (creekTop + row) * image.width)
    return [(image.data[k] - 128) / 80, (image.data[k + 1] - 128) / 80]
  }
  const low = velocity(left), high = velocity(right)
  assert.ok(creekGLSL.includes(`if(p.x<${falls.x})at.x=${left + .5};`))
  assert.ok(creekGLSL.includes(`at.x=${right + .5};`))
  assert.ok(creekGLSL.includes(`float u=(at.x-${at})/${right + .5 - at};`))
  assert.match(creekGLSL, /release=1\.-u\*u;/)
  assert.ok(Math.abs(low[0] + (high[0] - low[0]) * (at - left - .5)) < .5)
  for (let i = 0; i <= 32; i++) {
    const u = i / 32
    const x = falls.x + u * (right + .5 - at) / 5.625
    const { vx, vz } = creekAt(x, falls.z)
    assert.ok(Math.abs(-falls.speed + (high[0] + falls.speed) * u*u - vx) < .007)
    assert.ok(Math.abs(high[1] * u*u - vz) < .007)
  }
})

test('the fragment stencil keeps the original tap order and skips only fully solved heights', () => {
  const stencil = seaFragmentWavesGLSL.slice(seaFragmentWavesGLSL.indexOf('vec2 surfaceGradient('))
  const offsets = ['+dx', '+dx.yx', '-dx', '-dx.yx']
  for (const [i, lane] of [...'xyzw'].entries()) {
    assert.ok(stencil.includes(`heights.${lane}=localHeight(p${offsets[i]},channels.${lane},weight.${lane});`))
  }
  assert.ok(stencil.includes('vec4 weight=vec4(1.),channels=vec4(0.);'))
  assert.ok(stencil.includes('if(!interior)'))
  assert.ok(stencil.includes('vec2[4](p+dx,p+dx.yx,p-dx,p-dx.yx)'))
  assert.equal(stencil.match(/shoreWeight\(/g).length, 1)
  assert.ok(stencil.includes('weight=vec4(weight.yzw,w);'))
  assert.ok(stencil.includes('channels=vec4(channels.yzw,c);'))
  const coords = offsets.map(offset => `coordsAt(p${offset})`).join(',')
  assert.ok(stencil.includes('if(any(notEqual(weight,vec4(1.))))'))
  assert.ok(stencil.includes(`vec4[4](${coords})`))
  assert.equal(stencil.match(/mixWave\(/g).length, 1)
  assert.ok(stencil.includes('if(weight.x!=1.)h=mixWave(p+offset,tm,h,weight.x,coords[i]).x;'))
  assert.ok(stencil.includes('heights=vec4(heights.yzw,h);'))
  assert.ok(stencil.includes('weight=weight.yzwx;'))
  assert.ok(stencil.includes('offset=vec2(-offset.y,offset.x);'))
  assert.ok(stencil.includes('return (heights.xy-heights.zw)/0.244;'))

  // Exercise all 81 combinations, including the float just below 1.
  // Distinct values per tap expose a misplaced height or weight.
  const f = Math.fround, step = f(0.122)
  const weights = [0, f(1 - 2 ** -24), 1]
  const x = f(18.8), z = f(-8.6)
  const points = [[f(x+step),z],[x,f(z+step)],[f(x-step),z],[x,f(z-step)]]
  const mix = ([x,z], local, weight) => f((x-2*z)*(1-weight) + local*weight)
  for (let mask = 0; mask < 3 ** 4; mask++) {
    const w = points.map((_, i) => weights[Math.floor(mask/3**i) % 3])
    const h = [0.25, 0.5, -0.25, -0.5]
    const expected = points.map((p, i) => mix(p, h[i], w[i]))
    let dx = step, dz = 0
    if (w.some(v => v !== 1)) {
      for (const point of points) {
        const tap = [f(x+dx), f(z+dz)]
        assert.deepEqual(tap, point)
        const local = h.shift(), weight = w.shift()
        h.push(weight === 1 ? local : mix(tap, local, weight))
        w.push(weight)
        ;[dx, dz] = [-dz, dx]
      }
    }
    assert.deepEqual(h, expected)
  }
})

test('interior slope taps all have full basin weight and zero channel weight', () => {
  const f = Math.fround, step = f(0.122), guard = 0.125
  const sand = sandBounds, pool = poolBounds, river = channelBounds
  const east = river.left + river.width, north = river.south + river.span
  const west = pool.left, south = river.south
  // The sand and spring share an edge. The taper changes more slowly
  // than an axial step everywhere on the sand.
  assert.equal(sand.left + sand.width, river.left)
  assert.ok(2 * sand.taper * (sand.south + sand.span) < 1)
  assert.ok(seaFragmentWavesGLSL.includes('interior=all(greaterThan(min(a,b),width+0.125))'))
  assert.ok(seaFragmentWavesGLSL.includes('interior=fade>1.15+0.125'))
  assert.ok(seaFragmentWavesGLSL.includes('interior=margin>0.84+0.125'))
  const margin = (x, z, b) => Math.min(x-b.left, b.left+b.width-x, z-b.south, b.south+b.span-z)
  let fixed = 0, moving = 0
  for (const [left, bottom] of [
    [west-shoreWindow.width, -4], [east, -4], [0, south-shoreWindow.span], [0, north],
    [east-shoreWindow.width, south-shoreWindow.span], [1552.5, -675], [10000, 10000],
  ]) {
    const window = { ...shoreWindow, left, south: bottom }
    function check(x, z) {
      const fade = margin(x,z,window)
      const shelf = sand.feather + guard
      const width = shelf + sand.taper * Math.max(0,z)**2
      const full = fade > 0 ? fade > window.feather+guard :
        Math.min(z-sand.south, sand.south+sand.span-z) > shelf &&
        Math.min(x-sand.left, river.left-x) > width
      if (!full) return
      if (fade > 0) moving++
      else fixed++
      for (const [u,v] of [[f(x+step),z],[x,f(z+step)],[f(x-step),z],[x,f(z-step)]]) {
        assert.equal(channelWeight(u,v), 0)
        const domain = margin(u,v,window)>0 ? window : u>=sand.left ? sand : pool
        assert.equal(poolWeight(u,v,domain), 1)
        assert.equal(domain, fade > 0 ? window : sand)
      }
    }
    // Straddle both sand margins and the window feather while the
    // window abuts each side of the fixed surveys.
    const edges = [west, sand.left, river.left, 13, east, left, left+window.width]
    const rows = [south, -7.48, pool.south, sand.south, -0.001, 0, 2, 3.53, 4.5, north,
      bottom, bottom+window.span/2, bottom+window.span]
    const offsets = [0, step, guard-0.0001, guard+0.0001, sand.feather+guard+0.0001,
      window.feather+guard-0.0001, window.feather+guard+0.0001, 2]
    const around = a => offsets.flatMap(d => [f(a-d), f(a+d)])
    for (const z of rows.flatMap(around)) {
      const edge = sand.feather + sand.taper * Math.max(0,z)**2
      for (const x of [...edges, sand.left+edge, river.left-edge].flatMap(around)) check(x,z)
    }
  }
  assert.ok(fixed > 0 && moving > 0)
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
  for(const [file, use] of [['water.js',/mix\(outside,refl,coast\.a\)/],['surfaces.js',/mix\(reflectedColor,coastColor\.rgb,\.85\*coastColor\.a\)/]]){
    const text=await readFile(new URL('../src/'+file,import.meta.url),'utf8')
    assert.match(text,use)
  }
  assert(reflectionGLSL.indexOf('if(valid<=0.)return vec4(0.);')<
    reflectionGLSL.indexOf('vec4 hitSample=textureLod(source'))
})

test('the water fallback follows openings in the island probes and leaves open sky alone', async () => {
  const { default: sharp } = await import('sharp')
  const { islandLayout: { nx, nz, origin: [x0, z0] } } = await import('../src/probe-layout.js')
  const { waterShelterGLSL } = await import('../src/reflection.js')
  const bytes = await sharp('public/assets/island-light.png').raw().toBuffer()
  // Sample the half-metre elevation slice. The second half of each
  // atlas row stores local occlusion, which is not sky direction.
  function shelter(x, z, rayZ) {
    const i = 3 * (x - x0 + 2 * nx * (z - z0 + 2 * nz))
    const sky = bytes[i] / 255
    const enclosed = 1 - smooth(.32, .68, sky)
    return clamp(enclosed * (.94 * (1 - sky) + rayZ * (128 - bytes[i + 2]) / 255))
  }
  assert.match(waterShelterGLSL, /vec2\(128\.\/255\.\)-sky\.gb/)
  for (const z of [-1, 0, 1]) {
    assert.equal(shelter(0, -4, z), 0)
    assert(shelter(7, 14, z) > shelter(6, 9, z))
  }
  // Looking out toward the sea should admit more sky than looking inland.
  assert(shelter(6, 9, -1) < shelter(6, 9, 1))
})
