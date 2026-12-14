// Local wave propagation over the scanned shore. The two most recent
// displacements are signed fixed point, so the solver works on WebGL 2
// without a float framebuffer or float blending on the phone.
import * as T from 'three'
import { uniform } from './atmosphere.js'

const hz = 60,
  dt = 1 / hz
const screen = `void main(){gl_Position=vec4(position.xy,0.,1.);}`
const common = `
uniform sampler2D state;
uniform float density;
const ivec2 X=ivec2(1,0),Z=ivec2(0,1);
const float precisionScale=320000.;
vec2 storeHeight(float h){
 float v=floor(clamp(h*precisionScale+32768.5,256.,65535.));
 return vec2(floor(v/256.),mod(v,256.))/255.;
}
float readHeight(vec2 bytes){
 return (dot(bytes,vec2(65280.,255.))-32768.)/precisionScale;
}
// Reserved first byte tells rock (blue) from shore (black).
float neighbour(vec4 pixel,float center){
 return pixel.r==0.?center:readHeight(pixel.rg);
}
float rock(vec4 pixel){
 return pixel.r==0. && pixel.b>.5?1.:0.;
}
`
const propagate =
  common +
  `
uniform sampler2D survey,sea,kicks;
uniform float t,dt;
uniform bool firstStep,emit;

void main(){
 ivec2 at=ivec2(gl_FragCoord.xy);
 vec2 p=gl_FragCoord.xy/density-vec2(16.,11.);
 vec2 margin=min(p+vec2(16.,11.),vec2(16.,3.)-p);
 float border=min(margin.x,margin.y);
 vec4 signal=texture2D(sea,(p+vec2(24.,12.))/vec2(48.,36.));
 float level=(signal.r*255.-128.)/312.;
 float column=level-(signal.b*1.12-.66);
 vec2 interval=(texelFetch(survey,at,0).rg*255.-128.)/254.;
 float hit=step(interval.x,level)*step(level,interval.y);
 if(border<1./density||column<.004||hit>.5){
  gl_FragColor=vec4(0.,0.,hit,0.);
  return;
 }
 if(firstStep){gl_FragColor=vec4(storeHeight(0.),storeHeight(0.));return;}
 vec4 local=texelFetch(state,at,0);
 vec4 E=texelFetch(state,at+X,0), W=texelFetch(state,at-X,0);
 vec4 N=texelFetch(state,at+Z,0), S=texelFetch(state,at-Z,0);
 float h=local.r==0.?0.:readHeight(local.rg);
 float previous=local.r==0.?0.:readHeight(local.ba);
 // Zero normal flux on the scanned wall. A neighboring wet cell
 // contributes to the Laplacian only if it is connected by water.
 float curvature=neighbour(E,h)+neighbour(W,h)+neighbour(N,h)+neighbour(S,h)-4.*h;
 float shallow=smoothstep(.008,.155,column);
 float c=mix(.54,1.12,shallow);
 float courant=c*density*dt;
 float sponge=smoothstep(.04,1.24,border);
 float drag=.984-(1.-shallow)*.084-(1.-sponge)*.39;
 float velocity=drag*(h-previous)+courant*courant*curvature;
 // A real, moving contact line sheds a short train of waves. Mix two
 // scales of roughness along the face. Only incoming flow and draining
 // rock faces can drive it. Unforced boundaries just reflect.
 float front=rock(N)-rock(S), side=rock(E)-rock(W);
 float area=abs(front)+abs(side);
 if(area>0.){
  float rise=(signal.a*255.-128.)/126.;
  float drive=sqrt(signal.g)*(.68+.32*smoothstep(-.32,.38,rise));
  float face=clamp(.6+front*.29+abs(side)*.11,.28,1.);
  float phase=sin(2.7*p.x+.82*p.y)+.52*sin(5.6*p.y-1.5*p.x);
  float packet=.81*sin(12.3*t+phase)+.56*sin(19.7*t-1.8*phase+2.3*p.x)
               +.28*cos(27.6*t+4.9*p.y+1.53*p.x);
  velocity+=(.0108*courant)*drive*face*packet*min(1.32,area);
 }
 if(emit){
  // A height impulse with a raised rim has nearly zero volume. Add it
  // to both states so it doesn't leave a spurious permanent current.
  h+=(texelFetch(kicks,at,0).r*255.-128.)*.00032;
 }
 float damping=(.9987-.034*(1.-shallow)-.13*(1.-sponge));
 float next=(h+velocity)*damping;
 next/=1.+4.6*max(0.,abs(next)-.031);
 gl_FragColor=vec4(storeHeight(next),storeHeight(h));
}
`
const gradient =
  common +
  `
uniform float blend;
float surface(vec4 v,float center){
 return v.r==0.?center:mix(readHeight(v.ba),readHeight(v.rg),blend);
}
void main(){
 ivec2 at=ivec2(gl_FragCoord.xy);
 vec4 here=texelFetch(state,at,0);
 if(here.r==0.){gl_FragColor=vec4(vec3(128./255.),0.);return;}
 float h=surface(here,0.);
 float e=surface(texelFetch(state,at+X,0),h),w=surface(texelFetch(state,at-X,0),h);
 float n=surface(texelFetch(state,at+Z,0),h),s=surface(texelFetch(state,at-Z,0),h);
 vec2 slope=.5*density*vec2(e-w,n-s);
 float focus=max(0.,4.*h-e-w-n-s)*density;
 gl_FragColor=vec4((128.+vec3(slope*142.,h*1770.))/255.,min(1.,focus*3.4));
}
`

// RGB = resolved tangent slopes and vertical displacement, A = convex
// water curvature for foam compression. All three passes use the same map.
export const waveletGLSL = `
uniform sampler2D wavelets;
vec4 rippleAt(vec2 p){
 vec2 uv=(p+vec2(16.,11.))/vec2(32.,14.);
 vec2 edges=min(uv,1.-uv)*vec2(32.,14.);
 vec4 r=textureLod(wavelets,uv,0.);
 return vec4((r.rgb*255.-128.)/vec3(142.,142.,1770.),r.a)*
        smoothstep(.10,1.15,min(edges.x,edges.y));
}
`

export function waveletField(renderer, swash, u) {
  const { w, ppm } = swash.rocks,
    h = 14 * ppm
  const target = () =>
    new T.WebGLRenderTarget(w, h, {
      minFilter: T.NearestFilter,
      magFilter: T.NearestFilter,
      depthBuffer: false,
    })
  let src = target(),
    dst = target()
  const resolved = new T.WebGLRenderTarget(w, h, { depthBuffer: false })
  u.wavelets.value = resolved.texture
  const kicks = new Uint8Array(w * h).fill(128)
  const impulses = new T.DataTexture(kicks, w, h, T.RedFormat)
  const uniforms = {
    state: uniform(src.texture),
    survey: uniform(swash.rocks.texture),
    sea: uniform(swash.contact.forcing),
    kicks: uniform(impulses),
    density: uniform(ppm),
    t: uniform(0),
    dt: uniform(dt),
    firstStep: uniform(false),
    emit: uniform(false),
    blend: uniform(1),
  }
  const material = (fragmentShader) =>
    new T.ShaderMaterial({
      uniforms,
      vertexShader: screen,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
    })
  const solve = material(propagate),
    normals = material(gradient)
  const mesh = new T.Mesh(new T.PlaneGeometry(2, 2), solve),
    camera = new T.Camera(),
    scene = new T.Scene()
  mesh.frustumCulled = false
  scene.add(mesh)
  let clock = null,
    previous = -Infinity,
    dirty = false
  const stats = {}
  function reset() {
    clock = null
    previous = -Infinity
    kicks.fill(128)
    dirty = false
    Object.assign(stats, { steps: 0, drops: 0, impacts: 0 })
  }
  reset()
  function disturb(x, z, power, drop = false) {
    const cx = (x + 16) * ppm - 0.5,
      cy = (z + 11) * ppm - 0.5
    if (cx < 1 || cx >= w - 1 || cy < 1 || cy >= h - 1) return
    const radius = drop ? Math.max(1.18, ppm * 0.064) : ppm * (0.113 + 0.035 * power)
    const size = Math.ceil(radius * 2.2)
    const gain = (drop ? 0.01 : 0.029) * power
    for (let j = Math.max(1, Math.floor(cy) - size); j <= Math.min(h - 2, Math.ceil(cy) + size); j++) {
      for (let i = Math.max(1, Math.floor(cx) - size); i <= Math.min(w - 2, Math.ceil(cx) + size); i++) {
        const d = ((i - cx) ** 2 + (j - cy) ** 2) / (radius * radius)
        if (d > 4.84) continue
        const delta = (1.42 * d - 1) * Math.exp(-1.42 * d) * gain
        const pos = i + j * w
        kicks[pos] = Math.max(1, Math.min(255, kicks[pos] + Math.round(delta / 0.00032)))
      }
    }
    dirty = true
    if (drop) stats.drops++
    else stats.impacts++
  }
  function pass(time, first) {
    uniforms.state.value = src.texture
    uniforms.t.value = time
    uniforms.firstStep.value = first
    uniforms.emit.value = dirty && !first
    if (uniforms.emit.value) impulses.needsUpdate = true
    mesh.material = solve
    renderer.setRenderTarget(dst)
    renderer.render(scene, camera)
    const tmp = src
    src = dst
    dst = tmp
    if (uniforms.emit.value) {
      kicks.fill(128)
      dirty = false
    }
    if (!first) stats.steps++
  }
  function advance(time) {
    if (time === previous) return
    if (time < previous) reset()
    const restore = renderer.getRenderTarget()
    if (clock === null) {
      clock = time - dt
      pass(clock, true)
    }
    // Fixed steps with a bounded recovery after a stalled frame.
    clock = Math.max(clock, time - 10 * dt)
    while (clock + dt <= time + 1e-7) {
      clock += dt
      pass(clock, false)
    }
    previous = time
    uniforms.state.value = src.texture
    uniforms.blend.value = Math.max(0, Math.min(1, (time - clock) / dt))
    mesh.material = normals
    renderer.setRenderTarget(resolved)
    renderer.render(scene, camera)
    renderer.setRenderTarget(restore)
  }
  return {
    advance,
    reset,
    disturb,
    resolved,
    stats,
    get state() {
      return src
    },
    dispose() {
      for (const o of [src, dst, resolved, impulses, mesh.geometry, solve, normals]) o.dispose()
    },
  }
}
