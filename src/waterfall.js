import * as T from 'three'
import { waterShelterGLSL } from './reflection.js'
import { sprayLightGLSL } from './spray-light.js'
import { first } from './atmosphere.js'
import { sheetReliefGLSL } from './foam-relief.js'
import { fallsObstacles } from './cascade-contact.js'
import { cascadeFlow, rate } from './cascade.js'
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
varying vec3 load;
varying vec3 radial;
void main(){
 corner=cornerLabel(gl_VertexIndex,${columns});
 point=position;
 shelter=waterShelter(point);
 sheet=path;
 load=flux;
 radial=surfaceAxis;
 gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
}`

const fragment = meshGLSL + first + sprayLightGLSL + seaMapsGLSL + sheetReliefGLSL + `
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
 bool drop=sheet.y>3.5;
 bool splash=sheet.y>=2.;
 bool visible=(!splash || particleEffects) && gl_FragCoord.z<=textureLod(depth,gl_FragCoord.xy/size,0.).r;
 if(!showSurface){
   if(!visible)discard;
   gl_FragColor=wireOnly(ink);
   return;
 }
 // Material coordinates are attached to a parcel at birth. Stretching
 // lengthens the highlights and opens transparent gaps between threads.
 vec2 st=vec2(sheet.z,-sheet.w*1.35);
 vec2 fold=chopAt(st*vec2(1.87,.55)).rg-.5;
 vec3 pores=foamAt(st*vec2(2.74,.89)+fold*.069).rgb;
 float rim=smoothstep(.57,1.,abs(sheet.x));
 float stretch=smoothstep(.12,1.,sheet.y);
 float thread=smoothstep(.18,.84,pores.g+.28*pores.b+.24*fold.x);
 float mass=sat(load.x*(.83+.44*thread));
 float fray=smoothstep(.06,.45,mass+.36*thread-.31*rim);
 float cover=mix(1.,fray,stretch);
 if(splash)cover=fray*sat(load.x*2.8)*(1.-smoothstep(2.68,3.12,sheet.y));
 if(drop)cover=sat(load.x*5.);
 float entrain=sat((.12+.59*load.y+.32*rim)*(.22+.95*thread));
 // Clear, fast water near the lip breaks into intermittent ropes.
 float airFill=sat(foamAmount*(splash?.57+.24*thread:(.28*load.z+entrain*(.015+.69*stretch*stretch))));
 vec3 face=cross(dFdx(point),dFdy(point));
 vec3 n=face/max(length(face),1.e-10);
 // A smooth radial normal follows the changing section of each jet.
 // The thin, torn fans use the actual deformed triangle instead.
 if(!splash || drop){
   vec3 axis=radial/max(1.e-7,length(radial));
   n=normalize(mix(axis,dot(n,axis)<0.?-n:n,drop?.03:.12+.18*stretch));
 }
 if(drop)airFill=.22*sat(foamAmount);
 vec3 eye=normalize(cameraPosition-point);
 if(dot(n,eye)<0.)n=-n;
 // Calm water rolls over the lip as one surface. The anisotropic
 // capillary slopes pick up the light as the column thins and tears.
 vec3 ripple=vec3(fold.x,.36*fold.y,pores.g-.5);
 n=normalize(n+(ripple-n*dot(ripple,n))*(drop?.065:.15+.34*stretch+.22*load.y));
 visible=visible && cover>=.025;
 float openSky=skyAccess(shelter,vec2(0.));
 float lit=visible?visibility(point,n,openSky):0.;
 vec3 caps=sheetRelief(point,st,airFill,visible,lit);
 if(!visible)discard;
 vec3 ray=reflect(-eye,n);
 float fres=.0204+.9796*pow(1.-sat(dot(n,eye)),5.);
 float glint=lit*pow(sat(dot(ray,sun)),mix(228.,72.,airFill));
 vec3 beam=direct*lit;
 vec3 fill=ambient*sprayFill(shelter,vec3(0.,1.,0.));
 vec3 bank=fill*vec3(.14,.21,.105);
 float window=skyAccess(shelter,ray.xz)*smoothstep(.0,.46,ray.y);
 vec3 reflected=mix(bank,skyColor(ray,0.),window);
 float back=pow(sat(dot(-eye,sun)),4.);
 vec3 film=ambient*sprayFill(shelter,n)*vec3(.39,.58,.5);
 film+=beam*vec3(.32,.7,.61)*back*(1.-.64*mass)*.24;
 // Multiple scattering gives the frothy portions a softly lit core.
 // Distinguish the broad sky opening from a direct patch of sunlight.
 float incident=abs(dot(n,sun));
 float shadow=1.-.24*mass*stretch;
 vec3 white=(fill*.88+beam*(.065+.58*incident+.14*back))*caps.y*shadow+beam*caps.z;
 float bubbles=sat(airFill*caps.x);
 // Composite each contribution once. The uncovered fraction transmits
 // the actual lit rock or pool behind the sheet at this exact pixel.
 float specular=(1.-bubbles)*mix(fres,1.,glint);
 float body=(1.-bubbles-specular)*(.046+.14*mass);
 float alpha=bubbles+specular+body;
 vec3 color=(white*bubbles+film*body+reflected*specular+direct*glint*(1.-.8*bubbles))/max(.001,alpha);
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

  let last
  function reset() {
    last = undefined
    geometry.setDrawRange(0, 0)
  }
  function step(t, player, emit, haze, air) {
    if (flow.tick === undefined || (player.x - pool.x) ** 2 + (player.z - pool.z) ** 2 > 16 ** 2)
      return reset()
    update(t, flow, !!emit)
    // Simulation owns collision timing. Rendering may see several
    // arrivals in a frame or the same tick twice on a fast display.
    // On entry the simulation has already primed the landing. Include
    // the bounded tail at its original ages, once, on the first draw.
    if (last === undefined || last > flow.tick) last = -Infinity
    if (emit) for (const e of flow.events) {
      if (e.i <= last) continue
      const { x, y, z, t, vx, vy, vz, r } = e
      emit({ x, y, z, t, vx, vy, vz, r, fresh: true })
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
    if (geometry.drawRange.count || (lens.x - pool.x) ** 2 + (lens.z - pool.z) ** 2 > 16 ** 2) return
    const sample = cascadeFlow(flow.seed)
    const end = Math.floor(t * rate)
    const rest = (x, z, y) => y
    const ignore = () => {}
    const bodies = player ? fallsObstacles(player) : []
    for (let i = end - 8; i <= end; i++) sample.advance(i, rest, ignore, bodies)
    update(t, sample, enabled)
    foam.step(t, lens, enabled, sample)
  }
  return { mesh, step, reset, inspect }
}
