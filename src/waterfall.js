import * as T from 'three'
import { reflectionGLSL, waterShelterGLSL } from './reflection.js'
import { sprayLightGLSL } from './spray-light.js'
import { first } from './atmosphere.js'
import { sheetReliefGLSL } from './foam-relief.js'
import { sheetAirGLSL } from './cascade-froth.js'
import { fallsObstacles } from './cascade-contact.js'
import { cascadeWorker, copyCascade } from './cascade-worker.js'
import { showDrop } from './cascade-packet.js'
import { activeCascade, cascadeFlow, rate, rimLaunch, startRange } from './cascade.js'
import { pool } from './jungle-creek.js'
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
varying vec4 load;
varying vec3 radial;
void main(){
 // Packed curtain indices retain the chart's three corner labels.
 int label=path.y< -2.5?int(-path.y)-3:int(-2.*path.y)-2;
 if(path.y>=0.)label=gl_VertexIndex%3;
 corner=path.y<2.?vec3(equal(ivec3(label),ivec3(0,1,2))):cornerLabel(gl_VertexIndex,${columns});
 point=position;
 shelter=waterShelter(point);
 sheet=path;
 // Decode before interpolation. Thin runoff can now share vertices
 // directly with the curtain, including both ends of a tear.
 bool thin=path.y<0. && path.y>= -2.5;
 if(thin)sheet.y=1.-.78*flux.x;
 load=vec4(flux,thin?1.:0.);
 radial=surfaceAxis;
 // At fixed chart distance X + Y is constant. The cross-stream
 // tangent (dX/dZ, -dX/dZ, 1) must be perpendicular to the normal
 // even halfway around the bend where the X and Y slopes cancel.
 if(thin || (path.y>=0. && path.y<2.))radial.z*=radial.y-radial.x;
 gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
}`

const fragment = meshGLSL + first + reflectionGLSL + sprayLightGLSL + seaMapsGLSL + sheetReliefGLSL + sheetAirGLSL + `
uniform sampler2D depth;
uniform vec2 size;
uniform float foamAmount;
uniform bool particleEffects;
varying vec3 point,shelter;
varying vec4 sheet;
varying vec4 load;
varying vec3 radial;
void main(){
 float ink=meshLine();
 bool attached=sheet.y< -2.5;
 bool drop=sheet.y>3.5;
 bool splash=sheet.y>=2.;
 bool visible=(!splash || particleEffects) && gl_FragCoord.z<=textureLod(depth,gl_FragCoord.xy/size,0.).r;
 if(!showSurface){
   if(!visible)discard;
   gl_FragColor=wireOnly(ink);
   return;
 }
 bool curtain=!splash && !attached;
 // Launch time already stretches the pattern as a jet accelerates.
 // Vary the broad folds faster across the current than along it.
 // Keep fine bubbles on their rotated moving chart; no
 // texture or procedural stripe is locked to the waterfall in space.
 vec2 st=vec2(sheet.z,-sheet.w*(curtain?2.55:1.35));
 vec4 slopes=chopAt(st*(curtain?vec2(1.28,.59):attached?vec2(1.36,.67):vec2(1.87,.55)))-.5;
 vec2 fold=slopes.rg;
 vec2 poresUV=splash?st*vec2(2.74,.89):mat2(1.42,.86,-.86,1.42)*st;
 vec3 pores=foamAt(poresUV+fold*(splash?.069:.024)).rgb;
 float rim=smoothstep(.57,1.,abs(sheet.x));
 float stretch=smoothstep(.12,1.,sheet.y);
 float thread=smoothstep(.18,.84,pores.g+.28*pores.b+.24*fold.x);
 float ridge=splash?smoothstep(-.14,.14,slopes.b+.68*(pores.r-.5)):smoothstep(-.27,.27,slopes.b+.34*fold.x);
 // The interpolated volume controls transmission across the sheet.
 // Keep strong texture breakup only on the tips of a splash fan.
 float mass=sat(load.x*(splash?.63+.54*ridge+.19*thread:1.));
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
   // Keep one continuous reflection across the sheet. The lateral
   // coordinate and launch time are shared through every confluence.
   n=dot(axis,axis)>.5?axis:normal;
   vec3 across=vec3(0.,0.,1.);
   across-=n*dot(across,n);
   across/=max(1.e-10,length(across));
   vec3 along=cross(n,across);
   if(attached){
     // The shared normal already contains the film's broad crest.
     // Soften the last wet sample without lighting each groove's rim.
     n=normalize(n+across*(.19*fold.x)+along*(.16*fold.y));
     airFill=sheetAir(sat(load.x),load.z,thread,foamAmount).y*smoothstep(.02,.27,load.x);
     cover=smoothstep(0.,.30,load.x)*(.94-.81*rim);
   }else{
     // Bend the margins only at a real tear. Dampen the fine normal
     // perturbation where aerated water obscures the interface.
     float shear=sat(.36*load.y+stretch*(.36+.32*load.y)+.28*rim);
     float curl=sheet.x*rim*(.04+.11*ridge)*stretch;
     vec2 slope=(slopes.ba+.48*fold)*vec2(.68,.54)*(.6+.7*shear)*(1.-.45*load.z);
     n=normalize(n+across*(slope.x+curl)+along*slope.y);
     // Several layers of entrained air scatter together at an impact.
     // The last, isolated bubbles drain with the parcel's own tracer.
     vec2 air=sheetAir(mass,load.z,thread,foamAmount);
     airFill=air.y;
     // A continuous core survives texture variation. Taper only the
     // sparse necks and open banks as their volume falls away.
     cover=mix(1.,fray,max(stretch*(1.-mass),rim)*(1.-air.x));
     // Coverage also attenuates reflections and trapped air. A receding
     // tip should transmit the background before its last quad disappears.
     cover*=mix(smoothstep(.035,.58,mass),smoothstep(.01,.32,load.x)*(1.-.53*rim),load.w);
   }
 }else if(drop){
   // One front surface represents both interfaces of a clear bead.
   // Reject its far side so a small drop never blends over itself.
   visible=visible && dot(axis,eye)>0.;
   n=axis;
   cover=sat(load.x*5.);
   // A large rounded bead from aerated water scatters; a fine clear
   // droplet stays refractive. The passed tracer already includes size.
   airFill=sheetAir(mass,load.z,.5,foamAmount).y;
 }else{
   // A spreading fan thins toward its free edge. Leave clear openings
   // between the pockets of air lifted at the foot of the splash.
   float height=sheet.y-2.;
   vec3 ripple=vec3(fold.x,.36*fold.y,pores.g-.5);
   n=normalize(n+(ripple-n*dot(ripple,n))*(.49+.22*load.y));
   airFill=sheetAir(mass,load.z,thread,foamAmount).y;
   cover=fray*sat(load.x*2.8)*(1.-smoothstep(.48,1.,height+.23*(1.-thread)));
 }
 if(dot(n,eye)<0.)n=-n;
 visible=visible && cover>=.025 && dot(face,face)>1.e-20;
 float openSky=skyAccess(shelter,vec2(0.));
 float lit=visible?visibility(point,n,openSky):0.;
 // Resolve the wider pockets on a churning sheet. The atlas mip and
 // screen footprint still integrate small bubbles into the white core.
 vec3 caps=sheetRelief(point,curtain?.78*st:st,airFill,visible,lit);
 if(!visible)discard;
 vec3 ray=reflect(-eye,n);
 // Both sides of a free sheet reflect. The thin film against stone
 // has only one air interface. Use the transmitted angle for path length.
 float ct,cosine=sat(dot(n,eye));
 float fres=waterFresnel(cosine,ct);
 if(!attached)fres=2.*fres/(1.+fres);
 // Integrate narrow glints across a pixel as the neck turns or a bead
 // shrinks. A wider lobe returns less light at its centre.
 float spread=dot(ax,ax)+dot(ay,ay)+(curtain?.12*dot(side,side):0.);
 // At grazing angles waves conceal each other's crests. Account for
 // this loss before the sky or sunlight can trace a solid silhouette.
 float rough=.048+.11*load.y+.16*airFill+.34*min(.5,sqrt(spread));
 float masking=2.*cosine/(cosine+sqrt(mix(rough*rough,1.,cosine*cosine)));
 fres*=masking;
 // A completely occluded direct beam carries no glint. Preserve
 // the same lobe for every partially lit sample.
 float glint=0.;
 if(lit>0.){
   float power=mix(drop?390.:attached?310.:228.,72.,airFill);
   float sharp=1./(1.+power*.14*min(.24,spread));
   glint=lit*masking*(drop?sharp:sqrt(sharp))*pow(sat(dot(ray,sun)),power*sharp);
 }
 vec3 beam=direct*lit;
 vec3 fill=ambient*sprayFill(shelter,vec3(0.,1.,0.));
 // The same directional sky probe bounds diffuse light reflected
 // from the surroundings. Look down to subdued wet rock, up to the
 // foliage; neither horizon nor canopy is a constant bright colour.
 float reflectedOpening=skyAccess(shelter,ray.xz);
 float canopy=smoothstep(-.65,.40,ray.y);
 vec3 bank=fill*mix(vec3(.22,.23,.205),vec3(.17,.23,.145),canopy)*(.68+.32*reflectedOpening);
 float window=reflectedOpening*smoothstep(.0,.46,ray.y);
 // A downward ray or closed canopy has exactly zero sky weight.
 // skyColor samples explicit LODs, so the conditional needs no
 // implicit screen-space derivatives across the reflection boundary.
 vec3 reflected=bank;
 if(window>0.)reflected=mix(bank,skyColor(ray,0.),window);
 float back=pow(sat(dot(-eye,sun)),4.);
 // Centimetres of clear water have little intrinsic colour. A thick
 // fold gathers diffuse light from both sides and catches backlighting.
 vec3 film=mix(ambient*sprayFill(shelter,n),fill,.33)*vec3(.68,.76,.69);
 film+=beam*back*(1.-.64*mass)*.19;
 float density=(.026+mass*(.046+.098*ridge))/ct;
 // The clear, thin sheets have weak extinction. Concentrate the
 // body scattering in the thicker folds, not in low-volume tails.
 // Rational Beer-Lambert approximation retains the far-side rock.
 if(curtain){
   float tau=(.012+mass*(.067+.047*ridge))/ct;
   density=tau/(1.+tau);
 }
 if(attached){
   float tau=(.008+.076*load.x)/ct;
   density=tau/(1.+tau);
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
 vec2 backing=sheetBacking(airFill,caps.x,mass);
 vec3 skylight=mix(fill,vec3(dot(fill,vec3(.21,.72,.07))),.26*backing.x);
 vec3 white=(skylight*(.88+.18*backing.x)+beam*(.065+.58*incident+.14*back))*caps.y*shadow+beam*caps.z;
 float bubbles=backing.y;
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
  // Most frames fit the original curtain. Only extend the draw bound
  // when a rim knot flies clear. Keep the per-view cull tight on the
  // other side, where one distant knot must not wake the entire fall.
  const bounds = geometry.boundingSphere.clone()
  const { center, radius } = bounds
  const jitter = .15, bead = .02 // full rim radius at maximum stretch
  bounds.radius += jitter
  const rim = {}, extra = []
  let count = 0
  function fit(t, sample, enabled) {
    count = 0
    let far = 0
    // The fixed tick's mask includes every possible fractional draw.
    // No second collision pass or scan of the generated mesh is needed.
    if (enabled) for (const c of sample.crowns) {
      const age = t - c.t
      if (!c.knots || age <= 0 || age * 4.905 >= c.lift) continue
      for (let bit = 1; bit <= c.knots; bit *= 2) if (c.knots & bit) {
        rimLaunch(c, bit, rim)
        const x = c.x + age * rim.vx, y = c.y + age * (rim.vy - 4.905 * age), z = c.z + age * rim.vz
        if (y <= c.y) continue
        const d2 = (x - center.x) ** 2 + (y - center.y) ** 2 + (z - center.z) ** 2
        if (d2 <= (radius - bead) ** 2) continue
        const tip = extra[count++] ??= new T.Sphere(new T.Vector3(), bead + jitter)
        tip.center.set(x, y, z)
        far = Math.max(far, d2)
      }
    }
    geometry.boundingSphere.radius = count ? Math.sqrt(far) + bead : radius
  }
  function visible(view) {
    if (view.intersectsSphere(bounds)) return true
    for (let i = 0; i < count; i++) if (view.intersectsSphere(extra[i])) return true
    return false
  }
  let last, pendingTime, spray, builder
  function enableWorker(factory) {
    builder = cascadeWorker(factory)
    return (t, player) => {
      // Prior visibility is only a scheduling hint. Newly exposed water
      // is reconstructed locally in prepare() using the exact current view.
      if (!spray || !material.visible || !geometry.drawRange.count || !player ||
          !activeCascade(flow, player)) return
      return builder.start(t, flow, spray)
    }
  }
  function stopWorker() {
    builder?.stop()
  }
  function prepare(view, job) {
    if (pendingTime === undefined || (view && !visible(view))) return
    if (job?.result && job.t === pendingTime && job.spray === spray) copyCascade(geometry, job.result)
    else update(pendingTime, flow, spray)
    pendingTime = undefined
  }
  function hide() {
    pendingTime = undefined
    geometry.setDrawRange(0, 0)
  }
  function reset() {
    last = undefined
    hide()
  }
  function step(t, player, emit, haze, air, defer = false) {
    // Returning right after the creek parks can seed several ticks that
    // already emitted spray. Keep the cursor until a reset or time rewind.
    if (!activeCascade(flow, player)) return hide()
    pendingTime = t
    spray = !!emit
    fit(t, flow, spray)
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
      if (e.plume) air?.waterfallBurst(x, y - .014, z, t, .26 + .12 * vy, vx, vz)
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
    if (pendingTime !== undefined || geometry.drawRange.count ||
        (lens.x - pool.x) ** 2 + (lens.z - pool.z) ** 2 > startRange ** 2) return
    const sample = cascadeFlow(flow.seed)
    const end = Math.floor(t * rate)
    const rest = (x, z, y) => y
    const ignore = () => {}
    const bodies = player ? fallsObstacles(player) : []
    for (let i = end - 8; i <= end; i++) sample.advance(i, rest, ignore, bodies)
    fit(t, sample, enabled)
    update(t, sample, enabled)
    foam.step(t, lens, enabled, sample)
  }
  return { mesh, step, prepare, reset, inspect, enableWorker, stopWorker }
}
