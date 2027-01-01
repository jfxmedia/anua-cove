import * as T from 'three'
import { rng } from './coast.js'
import { cloudReceiver } from './cloud-shadow.js'
import { shaftVisibility } from './sun-shafts.js'
import { climateGLSL } from './crown-cover.js'
import { radianceGLSL } from './radiance.js'
import { showerAt } from './rain-cycle.js'

// One static set of wind-driven trails in the existing spray pass. Camera
// motion selects the nearest copy of each drop, never moves its trajectory.
// Fade inside the six-metre wrap radius, including when looking straight up.
const capacity = 2048
const vertex = climateGLSL + `
attribute vec4 drop;
uniform float t,eyeDepth;
uniform vec2 mistTravel,size;
uniform vec4 seaWind;
uniform vec3 ambient,clearSun,sun;
uniform highp sampler2DShadow shadowTex,movingTex;
uniform mat4 lightVP,fixedVP;
${cloudReceiver}
${shaftVisibility}
varying vec2 q;
varying vec4 light;
void main(){
  // Diameter is fixed per trail in millimetres. Activating larger
  // drops must not accelerate or teleport ones already in the air.
  float speed=max(.85,9.65-10.3*exp(-.6*drop.w));
  float drift=mix(6.7,3.8,smoothstep(.35,3.,drop.w));
  // mistTravel is already the integral of the island breeze. Its derivative
  // controls the direction of the streak during a short exposure.
  vec2 travel=mistTravel*drift;
  vec3 offset=mod(drop.xyz+vec3(travel.x,-t*speed,travel.y)-cameraPosition+6.,12.)-6.;
  vec3 p=mat3(viewMatrix)*offset;
  float eye=-p.z;
  float distance2=dot(offset,offset);
  if(eye<.35 || distance2>=36.){
    gl_Position=vec4(2.,2.,2.,1.);
    return;
  }
  vec3 point=cameraPosition+offset;
  vec2 crown=forestClimate(point.xz).rg;
  float shelter=crown.r*smoothstep(0.,1.5,crown.g-point.y);
  vec2 breeze=(.21*seaWind.xy+.075*vec2(seaWind.y,-seaWind.x))*drift;
  vec3 trail=mat3(viewMatrix)*vec3(-breeze.x,speed,-breeze.y);
  vec2 along=trail.xy+p.xy*(trail.z/eye);
  vec2 side=vec2(along.y,-along.x)/max(.001,length(along));
  float pixel=2.*eye/(size.y*projectionMatrix[1][1]);
  float diameter=drop.w*.001;
  float width=max(diameter,1.6*pixel);
  q=position.xy;
  p+=trail*((.006+.003*smoothstep(.5,2.5,drop.w))*q.y);
  p.xy+=side*(.5*width*q.x);
  gl_Position=projectionMatrix*vec4(p,1.);
  float fade=smoothstep(.35,.95,eye)*(1.-smoothstep(15.,36.,distance2));
  // Gaps in the canopy pass more direct rain. Leave some throughfall in
  // cover; water collected and released at leaf tips is handled by dew.
  float strength=.64*smoothstep(.028,.145,-eyeDepth)*fade*(1.-.84*shelter)*diameter/width;
  // A drop in a shaft can catch the sun even with the eye in shade.
  // The visible trails all lie within the overlapping shadow maps.
  float beam=cloudLight(point);
  if(beam>0.)beam*=shaftVisibility((fixedVP*vec4(point,1.)).xyz*.5+.5,
                                  (lightVP*vec4(point,1.)).xyz*.5+.5);
  light=vec4(storeLight(ambient*1.24+clearSun*(.38*beam)),strength);
}`

const fragment = `
uniform sampler2D depth;
varying vec2 q;
varying vec4 light;
void main(){
  float alpha=light.a*(1.-q.x*q.x)*(1.-q.y*q.y);
  // Composite depth stops rain at water. Scenery has its own depth;
  // discard hidden and negligible taps before marking a pixel reactive.
  if(alpha<.004 || gl_FragCoord.z>texelFetch(depth,ivec2(gl_FragCoord.xy),0).r)discard;
  gl_FragColor=vec4(light.rgb,alpha);
}`

export function rainShower(scene, params) {
  const corners = new T.PlaneGeometry(2, 2)
  const geometry = new T.InstancedBufferGeometry()
  geometry.index = corners.index
  geometry.setAttribute('position', corners.attributes.position)
  const random = rng(24367)
  const drops = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
  // Draw a nested population. Drizzle is fine and slow, while the
  // strongest showers contain fast millimetre drops as well as fine mist.
  for (let i = 0; i < capacity; i++) {
    const rank = i / capacity
    const diameter = .32 + .21 * random() + 2.84 * rank ** 1.8 * (.37 + .63 * random())
    drops.setXYZW(i, random() * 12, random() * 12, random() * 12, diameter)
  }
  geometry.setAttribute('drop', drops)
  const mesh = new T.Mesh(geometry, new T.ShaderMaterial({
    uniforms: params,
    vertexShader: radianceGLSL + vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
  }))
  mesh.name = 'Passing shower'
  mesh.frustumCulled = false
  mesh.renderOrder = 4
  scene.add(mesh)
  function reset() {
    mesh.visible = false
    geometry.instanceCount = 0
  }
  function step(t) {
    const count = params.eyeDepth.value >= -.028 ? 0 : Math.round(capacity * Math.sqrt(showerAt(t)))
    geometry.instanceCount = count
    mesh.visible = count > 0
  }
  function dispose() {
    scene.remove(mesh)
    geometry.dispose()
    mesh.material.dispose()
  }
  reset()
  return { mesh, step, reset, dispose }
}
