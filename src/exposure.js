import * as T from 'three'
import { uniform } from './atmosphere.js'
import { radianceGLSL } from './radiance.js'

// Meter the complete refracted scene. The 1x1 ping-pong targets keep the
// history on the GPU. Limit the effect of a single hot specular sample.
const meter = `
uniform sampler2D source,previous;
uniform float dt,darkness;
void main(){
 float sum=0., weights=0.;
 for(int j=0;j<12;j++) for(int i=0;i<16;i++){
  vec2 p=(vec2(float(i),float(j))+.5)/vec2(16.,12.);
  vec2 r=p-.5;
  float weight=1.-1.88*dot(r,r);
  vec3 color=readLight(texture2D(source,p).rgb);
  float luma=dot(color,vec3(.2126,.7152,.0722));
  sum+=weight*log2(mix(.012,.0008,darkness)+min(1.68,luma));
  weights+=weight;
 }
 // Weight the low end at scotopic levels. A dark canopy needs more
 // adaptation than open moonlit sand. Stay below the old cap in daylight.
 float avg=sum/weights;
 float target=clamp((log2(.213)-avg)*.34,-.31,.87);
 target+=darkness*(.24+2.19*smoothstep(6.99,9.37,-avg));
 float last=dot(texture2D(previous,vec2(.5)).rg,vec2(5.,5./255.))-1.;
 float value=dt<0.?target:mix(last,target,1.-exp(-dt*(last>target?3.1:mix(1.35,.67,darkness))));
 float e=51.*(value+1.);
 gl_FragColor=vec4(floor(e)/255.,fract(e),0.,1.);
}`

// An energy-limited lens scatter from very bright sources. A tent at each
// scale keeps isolated glints from becoming bright square blocks.
const spread = `
uniform sampler2D source;
uniform vec2 pixel;
varying vec2 coord;
vec3 tap(vec2 offset){
 vec3 c=readLight(texture2D(source,coord+offset*pixel).rgb);
 #ifdef THRESHOLD
  float l=dot(c,vec3(.2126,.7152,.0722));
  c*=smoothstep(.93,2.8,l)*min(1.,13./max(l,.001));
 #endif
 return c;
}
void main(){
 vec3 c=tap(vec2(0.))*4.;
 c+=2.*(tap(vec2(1.,0.))+tap(vec2(-1.,0.))+tap(vec2(0.,1.))+tap(vec2(0.,-1.)));
 c+=tap(vec2(1.,1.))+tap(vec2(-1.,-1.))+tap(vec2(-1.,1.))+tap(vec2(1.,-1.));
 gl_FragColor=vec4(storeLight(c*.0625),1.);
}`

const finish = `
uniform sampler2D source,exposureMap,smallHalo,wideHalo;
varying vec2 coord;
vec3 srgb(vec3 c){
 return mix(c*12.92,1.055*pow(max(vec3(0.),c),vec3(1./2.4))-.055,step(.0031308,c));
}
void main(){
 vec3 c=readLight(texture2D(source,coord).rgb);
 float stops=dot(texture2D(exposureMap,vec2(.5)).rg,vec2(5.,5./255.))-1.;
 vec3 tight=readLight(texture2D(smallHalo,coord).rgb);
 vec3 wide=readLight(texture2D(wideHalo,coord).rgb);
 c=(c*.985+tight*.036+wide*.017)*exp2(stops);
 // Soft toe, steeper middle grey and a long shoulder. The small
 // cross-channel component keeps bright highlights from going neon.
 float l=dot(c,vec3(.2126,.7152,.0722));
 c=mix(c,vec3(l),.14*smoothstep(1.35,5.5,l)+.20*smoothstep(.92,3.,stops)*(1.-smoothstep(.035,.18,l)));
 vec3 film=(c*(1.34*c+.161))/(c*(1.34*c+.622)+.22);
 vec3 encoded=srgb(film);
 float dither=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
 gl_FragColor=vec4(encoded+dither/255.,1.);
}`
export function exposure(compact, darkness = uniform(0)) {
  const make = (filter = T.LinearFilter) =>
    new T.WebGLRenderTarget(1, 1, { depthBuffer: false, minFilter: filter, magFilter: filter })
  const camera = new T.Camera(),
    quad = new T.PlaneGeometry(2, 2)
  const materials = [],
    targets = []
  function pass(shader, uniforms, defines = {}) {
    const mat = new T.ShaderMaterial({
      defines,
      uniforms,
      depthTest: false,
      depthWrite: false,
      vertexShader: 'varying vec2 coord; void main(){coord=uv; gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: radianceGLSL + shader,
    })
    materials.push(mat)
    const scene = new T.Scene(),
      mesh = new T.Mesh(quad, mat)
    mesh.frustumCulled = false
    scene.add(mesh)
    return (renderer, output) => {
      renderer.setRenderTarget(output)
      renderer.render(scene, camera)
    }
  }
  const composite = make()
  // Keep only the nearest water face when looking across a steep roller.
  composite.depthBuffer = true
  const source = uniform(composite.texture)
  let old = make(T.NearestFilter),
    next = make(T.NearestFilter),
    last = -1
  const eye = { source, darkness, previous: uniform(old.texture), dt: uniform(-1) }
  const measure = pass(meter, eye)
  let input = composite
  for (let i = 0; i < 4; i++) {
    const out = make()
    const pixel = uniform(new T.Vector2())
    const run = pass(spread, { source: uniform(input.texture), pixel }, i === 0 ? { THRESHOLD: 1 } : {})
    targets.push({ out, pixel, run })
    input = out
  }
  const screen = {
    source,
    exposureMap: uniform(old.texture),
    smallHalo: uniform(targets[1].out.texture),
    wideHalo: uniform(targets[3].out.texture),
  }
  const develop = pass(finish, screen)
  return {
    composite,
    resize(width, height) {
      composite.setSize(width, height)
      let w = width,
        h = height
      for (const [i, { out, pixel }] of targets.entries()) {
        const ratio = i === 0 ? (compact ? 3 : 2) : 2
        pixel.value.set((i === 0 ? 0.56 * ratio : 1.31) / w, (i === 0 ? 0.56 * ratio : 1.31) / h)
        w = Math.ceil(w / ratio)
        h = Math.ceil(h / ratio)
        out.setSize(w, h)
      }
    },
    render(renderer, t) {
      eye.dt.value = last < 0 || t < last ? -1 : Math.min(1, t - last)
      last = t
      eye.previous.value = old.texture
      measure(renderer, next)
      screen.exposureMap.value = next.texture
      const swap = old
      old = next
      next = swap
      for (const { out, run } of targets) run(renderer, out)
      develop(renderer, null)
    },
    reset() {
      last = -1
    },
    dispose() {
      quad.dispose()
      for (const m of materials) m.dispose()
      for (const item of targets) item.out.dispose()
      composite.dispose()
      old.dispose()
      next.dispose()
    },
  }
}
