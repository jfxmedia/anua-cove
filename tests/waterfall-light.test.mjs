import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene, PerspectiveCamera, Vector3 } from 'three'
import { waterfall } from '../src/waterfall.js'
import { sheetAirGLSL } from '../src/cascade-froth.js'
import { cascadeFlow, rate } from '../src/cascade.js'
import { cascadeSkin } from '../src/cascade-skin.js'
import { falls } from '../src/jungle-creek.js'
import { compile } from '../tools/gpu-shaders.mjs'
import { textureRequirements } from '../gpu/texture-limits.js'

const shader = waterfall(new Scene(), {}, cascadeFlow()).mesh.material.fragmentShader

test('converging streams keep a metric foam chart across the ledges and welded runoff', () => {
  const flow = cascadeFlow(721), skin = cascadeSkin()
  flow.enableFluid()
  const { index, drawRange, attributes: { position, path, flux } } = skin.geometry
  for (const time of [8.2, 8.3, 150]) {
    const tick = Math.round(time * rate)
    flow.advance(tick, () => falls.y, () => {})
    skin.update((tick + .37) / rate, flow, false)
    let white = 0, clear = 0
    for (let j = 0; j < drawRange.count; j++) {
      const i = index.getX(j)
      if (path.getY(i) < -2.5) continue
      const s = falls.x - position.getX(i) + falls.y + falls.drop - position.getY(i)
      assert(Math.abs(path.getW(i) - s) < 2e-6)
      assert(Math.abs(path.getZ(i) - (position.getZ(i) - falls.z)) < 2e-6)
      if (flux.getZ(i) > .27) white++
      if (!flux.getZ(i)) clear++
    }
    assert(white && clear)
  }
})

test('the folds and two filtered bubble sizes move on the continuous chart', () => {
  assert.match(shader, /sheet\.w-\(attached\?\.72:2\.42\)\*t/)
  assert.match(shader, /chopAt\(st\*\(curtain\?vec2\(1\.28,\.59\):attached\?vec2\(1\.36,\.67\)/)
  assert.match(shader, /mat2\(1\.42,\.86,-\.86,1\.42\)\*st/)
  assert.match(shader, /sheetRelief\(point,\.54\*st,airFill,visible && group>/)
  assert.match(shader, /caps=mix\(caps,broad,group\)/)
  // Aeration uses the interpolated physical tracer; the chart only
  // modulates real pockets, never invents an opaque white stripe.
  assert.match(shader, /sheetAir\(mass,load\.z,thread,foamAmount\)/)
  assert.match(shader, /sheetAir\(sat\(load\.x\),load\.z,thread,foamAmount\)\.y\*smoothstep\(\.02,\.27,load\.x\)/)
})

test('aerated impact scatters more than a clear thin sheet, without clipping the white core', () => {
  assert.match(sheetAirGLSL, /float core=froth\*\(\.28\+\.72\*mass\)/)
  assert.match(sheetAirGLSL, /float tau=max\(0\.,amount\*core\*\(\.65\+1\.15\*pockets\+1\.60\*core\)\)/)
  assert.match(sheetAirGLSL, /float scatter=1\.-1\.\/\(1\.\+tau\*\(1\.\+\.5\*tau\)\)/)
  function scatter(mass, froth, pockets, amount) {
    const core = froth * (.28 + .72 * mass)
    const tau = Math.max(0, amount * core * (.65 + 1.15 * pockets + 1.6 * core))
    return 1 - 1 / (1 + tau * (1 + .5 * tau))
  }
  for (let i = 0; i <= 20; i++) {
    for (let j = 0; j <= 20; j++) {
      const mass = i / 20, pocket = j / 20
      assert.equal(scatter(mass, 0, pocket, 1), 0)
      assert.equal(scatter(mass, 1, pocket, 0), 0)
      let prev = 0
      for (let k = 1; k <= 20; k++) {
        const val = scatter(mass, k / 20, pocket, 1)
        assert(val > prev && val < 1)
        prev = val
      }
    }
  }
  assert(scatter(.1, .2, .4, 1) < .09)
  assert(scatter(.95, .95, .7, 1) > .85)
})

test('thin films transmit the underlying scene while thicker folds increase extinction', () => {
  assert.match(shader, /float tau=\(\.002\+mass\*\(\.008\+\.011\*ridge\)\)\/ct/)
  assert.match(shader, /float tau=\(\.001\+\.008\*load\.x\)\/ct/)
  assert.equal([...shader.matchAll(/density=tau\/\(1\.\+tau\)/g)].length, 2)
  const ct = c => Math.sqrt(1 - (1-c*c)/(1.333*1.333))
  for (const angle of [0, .25, .5, .75, 1]) {
    for (const ridge of [0, .5, 1]) {
      const extinction = mass => {
        const tau = (.002+mass*(.008+.011*ridge))/ct(angle)
        return tau/(1+tau)
      }
      assert(extinction(.1) < .006)
      assert(extinction(1) > extinction(.1))
      assert(extinction(1) < .032)
    }
  }
})

test('bank reflections use directional shelter, retain Fresnel and re-use scene buffers in either layout', () => {
  assert.match(shader, /float reflectedOpening=skyAccess\(shelter,ray\.xz\);/)
  assert.match(shader, /float canopy=smoothstep\(-\.65,\.40,ray\.y\);/)
  assert.match(shader, /vec3 bank=fill\*mix\(.*canopy\)\*\(\.68\+\.32\*reflectedOpening\);/)
  assert.match(shader, /float window=reflectedOpening\*smoothstep\(\.0,\.46,ray\.y\);/)
  assert.match(shader, /float fres=waterFresnel\(cosine,ct\);/)
  assert.match(shader, /if\(!attached\)fres=2\.\*fres\/\(1\.\+fres\);/)
  for (const params of [{}, {foamMap: {}}]) for (const compact of [false,true]) {
    const { material: { defines, vertexShader:vert, fragmentShader:frag } } = waterfall(new Scene(), params, cascadeFlow()).mesh
    const program = compile({defines: {...defines,...(compact ? {MOBILE:1}: {})},vert,frag})
    const { textures, fragment, attributes } = program
    const budget = textureRequirements([program])
    assert(budget.maxSampledTexturesPerShaderStage <= 16)
    assert(budget.maxSamplersPerShaderStage <= 16)
    assert.match(fragment, /textureGather\(.*img_depth/)
    assert(program.uniforms.some(u => u.name === 'fallSpray' && u.count === 3))
    assert.match(fragment, /reflectedFall_/)
    assert(textures.some(t => t.name === 'under' && t.visibility === 2))
    assert(!textures.some(t => t.name === 'mirror'))
    const maps = params.foamMap ? ['foamMap','chopMap'] : ['seaMaps']
    assert.deepEqual(textures.map(t => t.name),
      ['islandSky','twilightMap','shadowTex','movingTex','skyMap','grit',...maps,'depth','under','lightField','extraLight'])
    assert(!attributes.includes('uv'))
    assert.match(fragment,/textureSampleLevel/)
  }
})


test('parallel interfaces shift only a local receiver and vanish at face-on incidence or distance', () => {
  assert.match(shader,/vec3 offset=thickness\*\(inside\/max\(\.5,ct\)\+eye\/max\(\.19,cosine\)\);/)
  assert.match(shader,/vec3 target=p\*\(bed\/here\)\+\(viewMatrix\*vec4\(offset,0\.\)\)\.xyz;/)
  assert.match(shader,/clear\*=max\(smoothstep\(\.36,1\.45,span\),smoothstep\(\.03,\.33,abs\(focus\)\)\);/)
  assert.match(shader,/pixels\*inversesqrt\(1\.\+span\*span\/\(limit\*limit\)\)\/size/)
  assert.match(shader,/if\(cameraPosition.y.*<=abovePool\)return vec4\(0\.\);/)
  for (const aspect of [809/1465,16/9]) {
    const camera = new PerspectiveCamera(65,aspect,.035,1100)
    camera.updateMatrixWorld()
    const project = v => v.clone().project(camera)
    for (const angle of [0,.5,.8,1]) {
      const eye = new Vector3(0,0,1), n = new Vector3(Math.sin(angle),0,Math.cos(angle))
      const c = eye.dot(n), ct = Math.sqrt(1-.75**2*(1-c*c))
      const inside = eye.clone().multiplyScalar(-.75).addScaledVector(n,.75*c-ct)
      const offset = inside.clone().multiplyScalar(1/ct).addScaledVector(eye,1/c).multiplyScalar(.033)
      assert(Math.abs(offset.dot(n))<1e-14,'entry and exit face separation')
      const p = new Vector3(0,0,-2)
      let displacement = Infinity
      for (const bed of [2.2,4,8,16,100]) {
        const target = p.clone().multiplyScalar(bed/2).add(offset)
        const uv = project(target), center = project(p)
        const shift = Math.hypot((uv.x-center.x)*809/2,(uv.y-center.y)*1465/2)
        assert(shift <= displacement)
        if (!angle) assert(shift < 1e-10)
        displacement=shift
      }
      assert(displacement < .36,'a far receiver is not shifted')
    }
  }
})

test('a tilted exit face refracts both ways, remains bounded and fades before distant scenery', () => {
  assert.match(shader, /refract\(inside,normalize\(n\+wedge\),1\.\/\.75\)/)
  assert.match(shader, /gap\*\(1\.-smoothstep\(\.28,1\.,gap\)\)\*smoothstep\(\.61,\.97,onward\)/)
  assert.match(shader, /if\(local && alpha<\.90\)/) // includes rounded jets
  // The bright return at the foot of a jet cannot paint an entire
  // stationary patch of rock film up to the waterline.
  assert.match(shader, /float foot=jet\?fallSpray\[2\]\.w.*:0\.;/)
  const bend = (tilt, gap, height) => {
    const theta = Math.asin(Math.sin(tilt)/.75) - tilt
    const u = Math.max(0,Math.min(1,(gap-.28)/.72))
    const slope = Math.tan(theta)*gap*(1-u*u*(3-2*u))
    const px = height*slope/(2*(1+gap)*Math.tan(65*Math.PI/360))
    return px/Math.hypot(1,px/(.017*height))
  }
  for (const height of [360, 768, 1440]) {
    assert.equal(bend(0,.24,height),0)
    assert(bend(.22,.24,height) > 0)
    assert.equal(bend(.22,.24,height),-bend(-.22,.24,height))
    assert(bend(.22,.24,height) > bend(.22,.02,height))
    assert(bend(.44,.40,height) < .017*height)
    assert.equal(bend(.22,1,height),0)
    assert.equal(bend(.22,.24,height)/height,bend(.22,.24,height*2)/(2*height))
  }
})

test('screen lookup rejects an occluder, depth edge, wrong lighting or offscreen sample', () => {
  assert.match(shader,/vec4 d=textureGather\(depth,st,0\.??\);/)
  assert.match(shader,/smoothstep\(\.016,\.055,lo-here\)/)
  assert.match(shader,/abs\(field\.b-fieldDepth\(\.5\*\(lo\+hi\)\)\)/)
  const sat = x => Math.min(1,Math.max(0,x))
  const smooth = (a,b,x) => {const k=sat((x-a)/(b-a));return k*k*(3-2*k)}
  const confidence = (expected, here, depths, edge=10, lightError=0) => {
    const lo=Math.min(...depths),hi=Math.max(...depths),tol=.023+.022*expected
    return smooth(1.5,4,edge)*(1-smooth(.38*tol,tol,Math.max(Math.abs(lo-expected),Math.abs(hi-expected))))*
      smooth(.016,.055,lo-here)*(1-smooth(.42*tol,tol,hi-lo))*(1-smooth(.0022,.010,Math.abs(lightError)))
  }
  const background=[2.3,2.301,2.302,2.301]
  assert.equal(confidence(2.3,2,background),1)
  assert.equal(confidence(2.3,2,[1.6,...background.slice(1)]),0)
  assert.equal(confidence(2.3,2,[2.1,...background.slice(1)]),0)
  assert.equal(confidence(2.3,2,background,1.4),0)
  assert.equal(confidence(2.3,2,background,10,.014),0)
  assert.equal(confidence(2.3,2.295,background),0)
  assert.match(shader,/if\(dir.z>=-\.035\)return vec4\(0\.\);/)
  assert.match(shader,/for\(int i=0;i<4;i\+\+\)/)
  assert.match(shader,/if\(next<=0\.\)/)
  assert.match(shader,/if\(point.y\+ray.y\*hit<=abovePool \|\| hit<\.045\)return vec4\(0\.\);/)
  assert.match(shader,/bool local=\(curtain \|\| attached\) && point.y>abovePool.*\n +airFill<\.5 && mass>\.055 && cover>\.13 && here<12\./)
  // A straight line moving away from the eye enters a receiver only
  // once successive samples bracket it; the refined point meets depth.
  const receiver=2.30, zDir=-.6
  let last=0, gap=receiver-2, hit=0
  for(const t of [.10,.25,.52,1.02]){
    const next=receiver-2+zDir*t
    if(next<=0){hit=last+(t-last)*gap/(gap-next);break}
    last=t;gap=next
  }
  assert(Math.abs(hit-.5)<1e-12)
  assert.equal(confidence(2-zDir*hit,2,background),1)
})

test('captured radiance only replaces a bounded part of transmitted light in the blend', () => {
  assert.match(shader,/result.a\*=\.84\*clear;/)
  assert.match(shader,/float w=\(1\.-alpha\)\*behind.a;/)
  assert.match(shader,/alpha\*encoded\+w\*storeLight\(behind.rgb\)/)
  assert.match(shader,/cover\*alpha\);/)
  for (const a of [0,.1,.5,.89,1]) for(const cover of [.031,.4,1]) for(const confidence of [0,.1,.84]){
    const w=(1-a)*confidence
    if(a+w<=0)continue
    const lit=.72, opaque=.28, dst=.15
    const composite=(a*lit+w*opaque)/(a+w)*cover*(a+w)+dst*(1-cover*(a+w))
    const expected=lit*cover*a+opaque*cover*w+dst*(1-cover*a-cover*w)
    assert(Math.abs(composite-expected)<1e-12)
    assert(a+w<=1)
  }
})

test('a stretched sheet opens between ribs, keeping its air-free and packed limits', () => {
  assert.match(shader, /vec2 ribs=vec2\(5\.6\*st\.x.*\.53\*st\.y/)
  assert.match(shader, /float neck=draw\*\(1\.-smoothstep\(\.19,\.86,mass\)\)/)
  assert.match(shader, /cover\*=1\.-neck\*\(\.83-\.62\*rib-\.18\*fleck\)/)
  assert.match(shader, /airFill\+=airFill\*\(1\.-airFill\)\*overlap/)
  for (const neck of [0, .25, .75, 1]) {
    for (const fleck of [0, .5, 1]) {
      const gap = 1 - neck * (.83 - .18 * fleck)
      const rib = gap + neck * .62
      assert(gap > 0 && rib <= 1)
      if (neck) assert(gap < rib)
      else assert.equal(gap, 1)
    }
  }
  // Scattering through the second fold can only intercept light
  // that survived the first. No tracer means no new whitewater.
  for (const overlap of [0, .54, .87]) {
    const scatter = air => air + air * (1 - air) * overlap
    assert.equal(scatter(0), 0)
    assert.equal(scatter(1), 1)
    for (let i = 1; i <= 100; i++) assert(scatter(i / 100) > scatter((i - 1) / 100))
  }
})

test('an unlit clear spray bead transmits a bright receiver through its centre and rim', () => {
  assert.match(shader, /cover\*=smoothstep\(\.01,\.32\+\.43\*footprint,chord\)/)
  assert.match(shader, /density=\.014\+\.47\*focus;/)
  assert.match(shader, /fres\*=\.23\+\.77\*flash;/)
  // With neither sky nor direct light in the lens, use the strongest
  // possible two-interface reflection (before masking) as an upper bound.
  for (let i = 0; i <= 100; i++) {
    const cosine = i / 100, ct = Math.sqrt(1 - .75 ** 2 * (1 - cosine ** 2))
    const rs = (.75 * cosine - ct) / (.75 * cosine + ct)
    const rp = (cosine - .75 * ct) / (cosine + .75 * ct)
    const f = .5 * (rs * rs + rp * rp)
    for (const footprint of [0, .5, 1]) {
      const u = Math.min(1, Math.max(0, (cosine - .01) / (.31 + .43 * footprint)))
      const coverage = u * u * (3 - 2 * u)
      const reflection = .23 * 2 * f / (1 + f)
      const transmitted = 1 - coverage * (reflection + .014 * (1 - reflection))
      assert(transmitted >= .85 && transmitted <= 1)
      if (!i) assert.equal(transmitted, 1)
    }
  }
})

test('only converging sun rays through clear folds brighten a nearby receiver', () => {
  assert.match(shader, /vec3 sunRay=refract\(-sun,dot\(n,sun\)>0\.\?n:-n,\.75\)/)
  assert.match(shader, /gain=area\/max\(1\.e-11,length\(cross\(landingX,landingY\)\)\)/)
  assert.match(shader, /clamp\(gain-1\.,-\.60,1\.65\)\*lit\*sat\(direct.g\)\*abs\(dot\(n,sun\)\)\*\(1\.-airFill\)/)
  assert.match(shader, /concentration\*nearRock/)
  const ratio = (delta, lit = 1, air = 0) => {
    const size = .01, width = size + .033 * delta
    const gain = size ** 2 / Math.max(1e-11, Math.abs(size * width))
    return 1 + Math.min(1.65, Math.max(-.6, gain - 1)) * lit * (1 - air)
  }
  assert.equal(ratio(0), 1)
  assert(ratio(-.1) > 1 && ratio(.1) < 1)
  assert.equal(ratio(-.1, 0), 1)
  assert.equal(ratio(-.1, 1, 1), 1)
  assert.equal(ratio(-.01 / .033), 2.65)
})
