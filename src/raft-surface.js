import * as T from 'three'
import { first } from './atmosphere.js'
import { creekGLSL } from './creek-water.js'
import { wakeSample } from './wake-field.js'
import { changedItems } from './dynamic-attributes.js'
import { sheetReliefGLSL } from './foam-relief.js'
import { rippleLookups } from './material-arrays.js'
import { waterShelterGLSL } from './reflection.js'
import { sprayLightGLSL } from './spray-light.js'
import { pool } from './jungle-creek.js'
import { raftCapacity, rockRafts } from './rock-rafts.js'

// Attached to the moving water, not to the stone or the camera. Carry
// metres in the packet's rotating frame so a split doesn't magnify the
// surviving bubbles. The other two coordinates describe its outline.
const vertex = 'uniform sampler2D poolMap;\n' + creekGLSL + wakeSample + waterShelterGLSL + `
attribute vec4 anchor,axis;
attribute vec2 film;
varying vec4 patchUV;
varying vec3 point,shelter;
varying vec2 load;
void main(){
 vec2 q=position.xy;
 vec2 local=q*axis.zw;
 float bow=(film.y-.5)*.48*q.x*q.x;
 local.y+=bow*axis.w*(1.-q.y*q.y);
 vec2 p=anchor.xz+mat2(axis.x,axis.y,axis.y,-axis.x)*local;
 vec4 cell=creekCell(p);
 float y=creekHeight(cell,p);
 // Never stretch the footprint up the other side of the lip.
 y=anchor.y+clamp(y-anchor.y,-.09,.09);
 vec4 wave=rippleAt(p);
 float depth=cell.b*3.2-.52;
 float lift=wave.w*smoothstep(.001,.013,wave.z);
 y+=wave.z*smoothstep(.006,mix(.084,.031,lift),depth);
 float mound=max(0.,1.-dot(q,q));
 point=vec3(p.x,y+.002+.004*film.x*mound,p.y);
 shelter=waterShelter(anchor.xyz);
 patchUV=vec4(q,local+vec2(.63,1.27)*film.y);
 load=vec2(film.x,anchor.w*smoothstep(.003,.032,depth));
 gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
}`

const fragment = first + sprayLightGLSL +
  'uniform highp sampler2DArray shoreBubbles;\n' + rippleLookups('shoreBubbles') +
  sheetReliefGLSL + `
uniform sampler2D depth;
uniform float foamAmount;
varying vec4 patchUV;
varying vec3 point,shelter;
varying vec2 load;
void main(){
 // The drainage map eats irregular holes through the foam. Retain
 // bright thin walls between them instead of fading a white oval.
 vec4 cells=texture2D(grit,patchUV.zw*1.93);
 float air=load.x;
 float rank=cells.a+.21*(cells.b-.5);
 float edge=dot(patchUV.xy,patchUV.xy)+.71*(.5-cells.r)+.36*(.5-rank);
 float width=min(.25,fwidth(edge));
 float shape=1.-smoothstep(.50-width,1.+width,edge);
 float backing=smoothstep(.38,.86,rank+.41*air);
 float walls=smoothstep(.24,.70,cells.g+.22*air);
 float film=air*shape*mix(.065+.44*walls,.77+.23*walls,backing);
 float coverage=load.y*sat(foamAmount);
 bool visible=film*coverage>.012 && gl_FragCoord.z<=texelFetch(depth,ivec2(gl_FragCoord.xy),0).r;
 vec3 normal=cross(dFdx(point),dFdy(point));
 normal*=sign(normal.y)/max(.00000001,length(normal));
 float lit=visible?visibility(point,normal,skyAccess(shelter,vec2(0.))):0.;
 vec3 caps=sheetRelief(point,patchUV.zw,film,visible,lit);
 if(!visible)discard;
 // A deeper stack remains white behind the upper caps. Sparse rims
 // reveal clear water, and older pockets take a very slight leaf tint.
 float scatter=mix(caps.x,1.,.56*backing*air);
 float alpha=film*coverage*(.12+.88*scatter);
 vec3 tint=mix(vec3(1.,.932,.806),vec3(.977,.995,1.),air);
 vec3 fill=ambient*sprayFill(shelter,normal);
 vec3 beam=direct*lit;
 vec3 color=tint*(fill*.86+beam*(.09+.50*sat(dot(normal,sun))))*caps.y+.32*beam*caps.z;
 gl_FragColor=vec4(storeLight(mist(color,point)),alpha);
}`

export function raftSurface(scene, params, creek, field = rockRafts(creek)) {
  const plane = new T.PlaneGeometry(2, 2, 4, 4)
  const geometry = new T.InstancedBufferGeometry()
  geometry.setIndex(plane.index)
  geometry.setAttribute('position', plane.attributes.position)
  geometry.setAttribute('uv', plane.attributes.uv)
  function buffer(name, width = 4) {
    const a = new T.InstancedBufferAttribute(new Float32Array(width * raftCapacity), width)
    geometry.setAttribute(name, a.setUsage(T.DynamicDrawUsage))
    return a
  }
  const anchor = buffer('anchor'), axis = buffer('axis'), film = buffer('film', 2)
  const mesh = new T.Mesh(geometry, new T.ShaderMaterial({
    uniforms: params, vertexShader: vertex, fragmentShader: fragment,
    transparent: true, depthWrite: false,
  }))
  mesh.name = 'Plunge rock rafts'
  mesh.renderOrder = 1
  geometry.boundingSphere = new T.Sphere(new T.Vector3(pool.x, .5, pool.z), pool.rx + .6)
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
      const span = Math.sqrt(p.aspect)
      anchor.setXYZW(count, p.x, p.y, p.z, p.alpha)
      axis.setXYZW(count, Math.cos(p.angle), Math.sin(p.angle), p.radius * span, p.radius / span)
      film.setXY(count++, p.air, p.seed)
    }
    mesh.visible = count > 0
    geometry.instanceCount = count
    changedItems(anchor, count)
    changedItems(axis, count)
    changedItems(film, count)
  }
  reset()
  return { mesh, reset, step, prepare: field.prepare, splash: field.splash, stats: field.stats }
}
