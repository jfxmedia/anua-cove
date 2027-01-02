import * as T from 'three'
import { first } from './atmosphere.js'
import { creekGLSL } from './creek-water.js'
import { wakeSample } from './wake-field.js'
import { changedItems } from './dynamic-attributes.js'

import { waterShelterGLSL } from './reflection.js'
import { sprayLightGLSL } from './spray-light.js'
import { pool } from './jungle-creek.js'
import { raftCapacity, rockRafts } from './rock-rafts.js'

// Real cap silhouettes rather than a film painted on a rotating quad.
// Read the same creek height and wake as the water below each bubble.
const vertex =
  'uniform sampler2D poolMap;\n' +
  creekGLSL +
  wakeSample +
  waterShelterGLSL +
  `
attribute vec4 anchor,film;
uniform vec2 size;
varying vec3 point,shelter;
varying vec4 cap;
varying vec4 state;
void main(){
 vec2 p=anchor.xz+position.xz*anchor.w;
 vec4 cell=creekCell(p);
 float y=anchor.y+clamp(creekHeight(cell,p)-anchor.y,-.016,.016);
 vec4 wave=rippleAt(p);
 float depth=cell.b*3.2-.52;
 float lift=wave.w*smoothstep(.001,.013,wave.z);
 y+=wave.z*smoothstep(.006,mix(.084,.031,lift),depth);
 float bulge=(.48+.28*film.y+.16*film.z)*(1.-.78*film.w);
 point=vec3(p.x,y+.0005+position.y*anchor.w*bulge,p.y);
 shelter=waterShelter(anchor.xyz);
 cap=vec4(position,film.w);
 gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
 float pixels=abs(size.y*projectionMatrix[1][1])*anchor.w/max(.01,gl_Position.w);
 state=vec4(film.x*smoothstep(.003,.032,depth),film.y,bulge,pixels);
}`

const fragment =
  first +
  sprayLightGLSL +
  `
uniform sampler2D depth;
uniform float foamAmount;
varying vec3 point,shelter;
varying vec4 cap;
varying vec4 state;
void main(){
 float amount=state.x*sat(foamAmount);
 // The top tears open first. Leave a wet rim as the dome collapses.
 if(cap.w>0.)amount*=1.-smoothstep(.96,1.08,cap.y+1.08*cap.w);
 if(amount<.006 || gl_FragCoord.z>texelFetch(depth,ivec2(gl_FragCoord.xy),0).r)discard;
 vec3 eye=normalize(cameraPosition-point);
 vec3 n=normalize(vec3(cap.x,cap.y/state.z,cap.z));
 float packedAir=state.y;
 float rim=1.-smoothstep(.08,.8,sat(dot(eye,n)));
 float contact=1.-smoothstep(.02,.44,cap.y);
 float resolved=smoothstep(1.,4.,state.w);
 vec3 ray=reflect(-eye,n);
 float lit=visibility(point,vec3(0.,1.,0.),skyAccess(shelter,vec2(0.)));
 float sky=skyAccess(shelter,ray.xz)*smoothstep(.04,.88,ray.y);
 // Keep the centre clear on isolated domes. Tiny unresolved bubbles
 // and shared walls scatter more; broaden the sun below pixel scale.
 float band=mix(.31,max(rim,contact),resolved);
 float scatter=.13+.47*packedAir+.28*band;
 float power=mix(4.,86.,resolved);
 float flash=lit*pow(sat(dot(ray,sun)),power)*(power+1.)/87.;
 vec3 fill=ambient*sprayFill(shelter,mix(n,vec3(0.,1.,0.),.45));
 vec3 color=fill*(.66+.34*scatter)+ambient*sky*.61+
    direct*(lit*(.11+.43*sat(dot(n,sun)))*scatter+flash);
 float alpha=amount*sat(.065+.43*band+.19*sky+.39*packedAir+.46*flash);
 gl_FragColor=vec4(storeLight(mist(color,point)),alpha);
}`

export function raftSurface(scene, params, creek, field = rockRafts(creek)) {
  const plane = new T.SphereGeometry(1, 7, 2, 0, Math.PI * 2, 0, Math.PI / 2)
  const geometry = new T.InstancedBufferGeometry()
  geometry.setIndex(plane.index)
  geometry.setAttribute('position', plane.attributes.position)
  geometry.setAttribute('uv', plane.attributes.uv)
  function buffer(name, width = 4) {
    const a = new T.InstancedBufferAttribute(new Float32Array(width * raftCapacity), width)
    geometry.setAttribute(name, a.setUsage(T.DynamicDrawUsage))
    return a
  }
  const anchor = buffer('anchor'),
    film = buffer('film')
  const mesh = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      uniforms: params,
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
    }),
  )
  mesh.name = 'Plunge rock rafts'
  mesh.renderOrder = 1
  geometry.boundingSphere = new T.Sphere(new T.Vector3(pool.x, 0.5, pool.z), pool.rx + 0.6)
  scene.add(mesh)
  function reset() {
    mesh.visible = false
    geometry.instanceCount = 0
    field.reset()
  }
  function step(t, player) {
    const active = field.step(t, player)
    let count = 0
    for (const p of active) {
      anchor.setXYZW(count, p.x, p.y, p.z, p.radius)
      film.setXYZW(count++, p.alpha, p.pack, p.seed, p.pop ?? 0)
    }
    mesh.visible = count > 0
    geometry.instanceCount = count
    changedItems(anchor, count)
    changedItems(film, count)
  }
  reset()
  return { mesh, reset, step, prepare: field.prepare, splash: field.splash, stats: field.stats }
}
