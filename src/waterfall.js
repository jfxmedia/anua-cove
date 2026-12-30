import * as T from 'three'
import { reflectionGLSL, waterShelterGLSL } from './reflection.js'
import { sprayLightGLSL } from './spray-light.js'
import { first } from './atmosphere.js'
import { sheetReliefGLSL } from './foam-relief.js'
import { fallsObstacles } from './cascade-contact.js'
import { cascadeWorker, copyCascade } from './cascade-worker.js'
import { showDrop } from './cascade-packet.js'
import { cascadeFlow, rate } from './cascade.js'
import { pool } from './jungle-creek.js'
import { sheetColumns } from './cascade-sheet.js'
import { columns, cascadeSkin } from './cascade-skin.js'
import { seaDefines, seaMapsGLSL } from './material-arrays.js'
import { cornerGLSL, meshGLSL } from './water-layers.js'

const { min } = Math

const vertex = cornerGLSL + waterShelterGLSL + `
attribute vec4 path;
attribute vec3 flux;
attribute vec3 surfaceAxis;
varying vec3 point,shelter;
varying vec4 sheet;
varying vec3 load;
varying vec3 radial;
void main(){
 int stride=path.y>=0. && path.y<2.?${sheetColumns}:${columns};
 // The sparse rock grid stores its original corner color in path.y.
 corner=path.y< -2.5?vec3(equal(ivec3(int(-path.y)-3),ivec3(0,1,2))):cornerLabel(gl_VertexIndex,stride);
 point=position;
 shelter=waterShelter(point);
 sheet=path;
 load=flux;
 radial=surfaceAxis;
 gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
}`

const fragment = meshGLSL + first + reflectionGLSL + sprayLightGLSL + seaMapsGLSL + sheetReliefGLSL + `
uniform sampler2D depth;
uniform vec2 size;
uniform float foamAmount;
uniform bool particleEffects;
varying vec3 point,shelter;
varying vec4 sheet;
varying vec3 load;
varying vec3 radial;
void main(){
 float ink=meshLine();
 bool rivulet=sheet.y<0.;
 bool attached=sheet.y< -2.5;
 bool drop=sheet.y>3.5;
 bool splash=sheet.y>=2.;
 bool visible=(!splash || particleEffects) && gl_FragCoord.z<=textureLod(depth,gl_FragCoord.xy/size,0.).r;
 if(!showSurface){
   if(!visible)discard;
   gl_FragColor=wireOnly(ink);
   return;
 }
 // Lateral distance spans the curtain. Launch time carries detail with
 // the water and stretches it along the fall as the sheet accelerates.
 vec2 st=vec2(sheet.z,-sheet.w*1.35);
 if(rivulet && !attached)st.x+=.009*sheet.x;
 bool curtain=!splash && !rivulet;
 vec4 slopes=chopAt(st*(curtain?vec2(1.62,.32):vec2(1.87,.55)))-.5;
 vec2 fold=slopes.rg;
 vec3 pores=foamAt(st*vec2(2.74,curtain?.39:.89)+fold*.069).rgb;
 float rim=smoothstep(.57,1.,abs(sheet.x));
 float stretch=smoothstep(.12,1.,sheet.y);
 float thread=smoothstep(.18,.84,pores.g+.28*pores.b+.24*fold.x);
 float ridge=smoothstep(-.14,.14,slopes.b+.68*(pores.r-.5));
 float mass=sat(load.x*(.63+.54*ridge+.19*thread));
 float fray=smoothstep(.06,.45,mass+.36*thread-.31*rim);
 float cover=1.;
 float airFill=0.;
 vec3 dx=dFdx(point),dy=dFdy(point);
 vec3 face=cross(dx,dy);
 vec3 normal=face/max(length(face),1.e-10);
 vec3 axis=radial/max(1.e-7,length(radial));
 vec3 eye=normalize(cameraPosition-point);
 vec2 side=vec2(dFdx(sheet.x),dFdy(sheet.x));
 vec3 ax=dFdx(axis),ay=dFdy(axis);
 vec3 n=normal;
 if(!splash){
   // Only a detached thread needs its own bank direction. The film
   // and curtain share a transverse coordinate even across a joint.
   n=dot(axis,axis)>.5?axis:normal;
   vec3 across=rivulet && !attached?cross(dy*side.x-dx*side.y,normal):vec3(0.,0.,1.);
   across-=n*dot(across,n);
   across/=max(1.e-10,length(across));
   vec3 along=cross(n,across);
   if(attached){
     // The shared normal already contains the film's broad crest.
     // Soften the last wet sample without lighting each groove's rim.
     n=normalize(n+across*(.22*fold.x)+along*(.18*fold.y+.08*(pores.r-.5)));
     airFill=sat(foamAmount*load.z*(.24+.48*thread)*smoothstep(.02,.27,load.x));
     cover=smoothstep(0.,.30,load.x)*(.94-.81*rim);
   }else if(rivulet){
     float speed=sat(-sheet.y-1.);
     float curl=sheet.x*(.10+.46*rim)*(.86+.28*mass);
     float roll=.76*fold.y+.26*(pores.r-.5);
     n=normalize(n+across*(curl+.57*fold.x)+along*roll*(.71+.72*speed));
     airFill=sat(foamAmount*load.z*(.32+.45*thread+.08*rim));
     cover=smoothstep(0.,.12,load.x)*sat(.32+1.26*load.x)*(1.-.48*rim);
   }else{
     // Fold the margins only at a real tear. The packed BA slopes
     // add narrow ripples across the flow and gentler ones along it.
     float shear=sat(.36*load.y+stretch*(.36+.32*load.y)+.28*rim);
     float curl=sheet.x*rim*(.08+.39*ridge);
     vec2 slope=(slopes.ba+.66*fold)*vec2(1.63,.81)*(.63+shear);
     n=normalize(n+across*(slope.x+curl)+along*slope.y);
     // A strike traps air throughout the fold. As the sheet clears, the
     // last bubbles trace fine threads. A torn clear edge still reflects
     // the sky, but texture breakup alone cannot make whitewater.
     float churn=load.z;
     float core=churn*(.36+.27*mass);
     airFill=sat(foamAmount*churn*mix(.18+.67*thread,.72+.21*thread,core));
     cover=mix(1.,fray,max(stretch*(1.-mass),rim)*(1.-core));
   }
 }else if(drop){
   // One front surface represents both interfaces of a clear bead.
   // Reject its far side so a small drop never blends over itself.
   visible=visible && dot(axis,eye)>0.;
   n=axis;
   cover=sat(load.x*5.);
 }else{
   // A spreading fan thins toward its free edge. Leave clear openings
   // between the pockets of air lifted at the foot of the splash.
   float height=sheet.y-2.;
   vec3 ripple=vec3(fold.x,.36*fold.y,pores.g-.5);
   n=normalize(n+(ripple-n*dot(ripple,n))*(.49+.22*load.y));
   airFill=sat(foamAmount*(.14+.52*thread)*(1.-.74*height));
   cover=fray*sat(load.x*2.8)*(1.-smoothstep(.48,1.,height+.23*(1.-thread)));
 }
 if(dot(n,eye)<0.)n=-n;
 visible=visible && cover>=.025 && dot(face,face)>1.e-20;
 float openSky=skyAccess(shelter,vec2(0.));
 float lit=visible?visibility(point,n,openSky):0.;
 vec3 caps=sheetRelief(point,st,airFill,visible,lit);
 if(!visible)discard;
 vec3 ray=reflect(-eye,n);
 // Both sides of a free sheet reflect. The thin film against stone
 // has only one air interface. Use the transmitted angle for path length.
 float ct,cosine=sat(dot(n,eye));
 float fres=waterFresnel(cosine,ct);
 if(!rivulet)fres=2.*fres/(1.+fres);
 // Integrate narrow glints across a pixel as the neck turns or a bead
 // shrinks. A wider lobe returns less light at its centre.
 float power=mix(drop?390.:rivulet?310.:228.,72.,airFill);
 float spread=dot(ax,ax)+dot(ay,ay)+(rivulet && !attached?.43*dot(side,side):0.);
 float sharp=1./(1.+power*.14*min(.24,spread));
 // At grazing angles waves conceal each other's crests. Account for
 // this loss before the sky or sunlight can trace a solid silhouette.
 float rough=.048+.11*load.y+.16*airFill+.34*min(.5,sqrt(spread));
 float masking=2.*cosine/(cosine+sqrt(mix(rough*rough,1.,cosine*cosine)));
 fres*=masking;
 float glint=lit*masking*(drop?sharp:sqrt(sharp))*pow(sat(dot(ray,sun)),power*sharp);
 vec3 beam=direct*lit;
 vec3 fill=ambient*sprayFill(shelter,vec3(0.,1.,0.));
 vec3 bank=fill*vec3(.19,.22,.135);
 float window=skyAccess(shelter,ray.xz)*smoothstep(.0,.46,ray.y);
 vec3 reflected=mix(bank,skyColor(ray,0.),window);
 float back=pow(sat(dot(-eye,sun)),4.);
 // Centimetres of clear water have little intrinsic colour. A thick
 // fold gathers diffuse light from both sides and catches backlighting.
 vec3 film=mix(ambient*sprayFill(shelter,n),fill,.33)*vec3(.68,.76,.69);
 film+=beam*back*(1.-.64*mass)*.19;
 float density=(.026+mass*(.046+.098*ridge))/ct;
 if(curtain)density+=.029*mass*(1.-ridge)/ct;
 if(attached){
   density=(.023+.09*load.x)/ct;
 }else if(rivulet){
   float edge=rim*sat(.47+1.6*fold.y+.54*thread);
   film=mix(film,fill,.23+.47*edge);
   density=.054+.084*mass+.06*edge;
 }else if(drop){
   // Approximate the path through the curved bead with its local sphere.
   // A low, inverted sliver of canopy light comes through the far side.
   vec3 inside=refract(-eye,n,.75);
   vec3 exitAxis=n-2.*dot(n,inside)*inside;
   vec3 through=refract(inside,-exitAxis,1./.75);
   float gap=skyAccess(shelter,through.xz)*smoothstep(.0,.39,through.y);
   film=mix(bank,fill*1.18,.2+.8*gap);
   film+=beam*pow(sat(dot(through,sun)),30.);
   density=.068+.27*gap+.11*abs(through.y);
 }
 // Multiple scattering gives the frothy portions a softly lit core.
 // Distinguish the broad sky opening from a direct patch of sunlight.
 float incident=abs(dot(n,sun));
 float shadow=1.-.24*mass*stretch;
 vec3 white=(fill*.88+beam*(.065+.58*incident+.14*back))*caps.y*shadow+beam*caps.z;
 float bubbles=sat(airFill*caps.x);
 // Composite each contribution once. The uncovered fraction transmits
 // the actual lit rock or pool behind the sheet at this exact pixel.
 float sunCover=(1.-bubbles)*glint;
 float specular=(1.-bubbles-sunCover)*fres;
 float body=(1.-bubbles-sunCover-specular)*density;
 float alpha=bubbles+sunCover+specular+body;
 vec3 color=(white*bubbles+film*body+reflected*specular+direct*sunCover)/max(.001,alpha);
 gl_FragColor=vec4(meshTint(storeLight(mist(color,point)),ink),cover*alpha);
}`

export function waterfall(scene, params, flow) {
  const { geometry, update } = cascadeSkin()
  const material = new T.ShaderMaterial({
    defines: seaDefines(params),
    uniforms: params,
    vertexShader: vertex,
    fragmentShader: fragment,
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
  })
  material.forceSinglePass = true
  const mesh = new T.Mesh(geometry, material)
  mesh.name = 'Spring waterfall'
  mesh.renderOrder = 1
  scene.add(mesh)

  // Delay only the draw mesh until the current shoulder camera is known.
  // The GPU culls against the same sphere. Keep a guard for temporal jitter.
  const bounds = geometry.boundingSphere.clone()
  bounds.radius += .15
  let last, pendingTime, spray, builder
  function enableWorker(factory) {
    builder = cascadeWorker(factory)
    return (t, player) => {
      // Prior visibility is only a scheduling hint. Newly exposed water
      // is reconstructed locally in prepare() using the exact current view.
      if (!spray || !material.visible || !geometry.drawRange.count || !player ||
          (player.x - pool.x) ** 2 + (player.z - pool.z) ** 2 > 16 ** 2) return
      return builder.start(t, flow, spray)
    }
  }
  function stopWorker() {
    builder?.stop()
  }
  function prepare(view, job) {
    if (pendingTime === undefined || (view && !view.intersectsSphere(bounds))) return
    if (job?.result && job.t === pendingTime && job.spray === spray) copyCascade(geometry, job.result)
    else update(pendingTime, flow, spray)
    pendingTime = undefined
  }
  function reset() {
    last = pendingTime = undefined
    geometry.setDrawRange(0, 0)
  }
  function step(t, player, emit, haze, air, defer = false) {
    if (flow.tick === undefined || (player.x - pool.x) ** 2 + (player.z - pool.z) ** 2 > 16 ** 2)
      return reset()
    pendingTime = t
    spray = !!emit
    geometry.setDrawRange(0, 0)
    if (!defer) prepare()
    // Simulation owns collision timing. Rendering may see several
    // arrivals in a frame or the same tick twice on a fast display.
    // On entry the simulation has already primed the landing. Include
    // the bounded tail at its original ages, once, on the first draw.
    if (last === undefined || last > flow.tick) last = -Infinity
    if (emit) for (const e of flow.events) {
      if (e.i <= last) continue
      const { x, y, z, t, vx, vy, vz, r } = e
      emit({ x, y, z, t, vx, vy, vz, r, fresh: true, hidden: !showDrop(t, r) })
      if (e.plume) air?.burst(x, y - .014, z, t, .26 + .12 * vy, vx, vz)
      // Only a rough impact that ejected fast beads qualified in the
      // solver. Pass its momentum to the mist without a second surf gate.
      if (e.mist) haze.burst(x, y, z, t, min(1, vy / 3.1), e)
    }
    last = flow.tick
  }
  // The paused camera can reach a dormant creek while the player stays
  // on the beach. Build one frozen sample without advancing the live flow
  // or injecting any impacts into the player's water, spray or audio.
  function inspect(t, lens, enabled, foam, player) {
    if (pendingTime !== undefined || geometry.drawRange.count || (lens.x - pool.x) ** 2 + (lens.z - pool.z) ** 2 > 16 ** 2) return
    const sample = cascadeFlow(flow.seed)
    const end = Math.floor(t * rate)
    const rest = (x, z, y) => y
    const ignore = () => {}
    const bodies = player ? fallsObstacles(player) : []
    for (let i = end - 8; i <= end; i++) sample.advance(i, rest, ignore, bodies)
    update(t, sample, enabled)
    foam.step(t, lens, enabled, sample)
  }
  return { mesh, step, prepare, reset, inspect, enableWorker, stopWorker }
}
