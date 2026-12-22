// Light carried by airborne salt droplets, separate from the forest fog.
// Emit small expanding wind-blown volumes only at a source of churn.
import * as T from 'three'
import { changedItems } from './dynamic-attributes.js'
import { rng, clamp } from './coast.js'
import { first } from './atmosphere.js'

const vertex = `
attribute vec4 center;
attribute vec3 state;
varying vec2 q;
varying vec3 airPoint,info;
varying float eye;
void main(){
 vec4 pos=viewMatrix*vec4(center.xyz,1.);
 eye=-pos.z;
 q=position.xy;
 vec2 offset=q*center.w*vec2(1.32,.81);
 offset.x+=offset.y*.21;
 pos.xy+=offset;
 airPoint=center.xyz+transpose(mat3(viewMatrix))*vec3(offset,0.);
 info=state;
 gl_Position=projectionMatrix*pos;
}`
const fragment =
  first +
  `
uniform sampler2D depth;
uniform vec2 size,clip;
varying vec3 airPoint,info;
varying vec2 q;
varying float eye;
void main(){
 float rr=dot(q,q);
 if(rr>=1.||eye<.08)discard;
 float z=texture2D(depth,gl_FragCoord.xy/size).r;
 float path=clip.x*clip.y/((clip.x-clip.y)*z+clip.y);
 float soft=smoothstep(.0,.24,path-eye)*smoothstep(.09,.82,eye);
 float curtain=exp(-3.35*rr)*(1.-smoothstep(.56,1.,rr))*soft;
 vec2 uv=q*.35+vec2(.71,.139)*info.y;
 float cloud=texture2D(grit,uv+info.z*vec2(-.09,.13)).r;
 float fine=texture2D(grit,uv*2.5-info.z*vec2(.25,.13)).r;
 float opacity=info.x*curtain*smoothstep(.14,.82,cloud*.76+fine*.29);
 if(opacity<.002)discard;
 vec3 eyeDir=normalize(airPoint-cameraPosition);
 float phase=pow(max(.0,dot(eyeDir,sun)),5.);
 vec3 light=ambient*.88+direct*(.43+1.67*phase)*visibility(airPoint,vec3(0.,1.,0.));
 gl_FragColor=vec4(storeLight(light),min(.36,opacity*(1.+.52*phase)));
}`
export function seaHaze(scene, params, compact) {
  const max = compact ? 16 : 28,
    cloud = []
  const base = new T.PlaneGeometry(2, 2),
    geometry = new T.InstancedBufferGeometry()
  geometry.index = base.index
  geometry.setAttribute('position', base.attributes.position)
  const position = new T.InstancedBufferAttribute(new Float32Array(max * 4), 4)
  const state = new T.InstancedBufferAttribute(new Float32Array(max * 3), 3)
  geometry.setAttribute('center', position)
  geometry.setAttribute('state', state)
  const haze = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      uniforms: params,
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      // The sampled depth only contains scenery. The sea and breaking
      // lips write to the composite depth before this transparent pass.
      depthTest: true,
      depthWrite: false,
    }),
  )
  haze.frustumCulled = false
  haze.renderOrder = 3
  scene.add(haze)
  let random = rng(425),
    last = -1,
    total = 0
  function burst(x, y, z, t, strength) {
    if (!params.seaMist.value || params.eyeDepth.value > 0 || strength < 0.74 || cloud.length >= max) return
    // Only fresh, energetic impacts atomize. A sheet crossing several
    // neighbouring samples is still just one brief puff.
    for (const d of cloud) {
      if (t - d.t < 0.21 && (x - d.x) ** 2 + (z - d.z) ** 2 < 0.49) return
    }
    cloud.push({
      x,
      y,
      z,
      t,
      strength: clamp(strength),
      life: 0.24 + 0.25 * random(),
      seed: random() * 13,
      wind: 0.36 + 0.57 * random(),
      lift: 0.12 + 0.26 * random(),
      size: 0.09 + 0.09 * random(),
    })
    total++
  }
  function reset() {
    last = -1
    haze.visible = false
    cloud.length = 0
    total = 0
    random = rng(425)
  }
  function step(t) {
    if (t < last) reset()
    last = t
    if (!params.seaMist.value || params.eyeDepth.value > 0.0) {
      cloud.length = 0
      haze.visible = false
      return
    }
    let count = 0
    for (let i = cloud.length - 1; i >= 0; i--) {
      const d = cloud[i],
        age = t - d.t,
        u = age / d.life
      if (u >= 1 || u < 0) {
        cloud.splice(i, 1)
        continue
      }
      const x = d.x + d.wind * age,
        z = d.z + age * (0.36 + 0.14 * d.wind)
      const r = d.size * (0.52 + 1.22 * u) * (0.86 + 0.78 * d.strength)
      const y = d.y + 0.054 + d.lift * age * (1 - 0.46 * u)
      const fade = Math.min(1, u * 7) * (1 - u) ** 1.32
      position.setXYZW(count, x, y, z, r)
      state.setXYZ(count, 0.15 * d.strength * fade, d.seed, age)
      count++
    }
    haze.visible = count > 0
    geometry.instanceCount = count
    changedItems(position, count)
    changedItems(state, count)
  }
  return {
    mesh: haze,
    step,
    reset,
    burst,
    get total() {
      return total
    },
    get count() {
      return cloud.length
    },
  }
}
