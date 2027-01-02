import * as T from 'three'
import { course, stationAt, upperDischarge } from './upper-course.js'
import { rapidHeaveGLSL, travelTimes, upperStageGLSL } from './upper-grade.js'
import { creekGLSL } from './creek-water.js'
import { land } from './coast.js'
import { creekAt } from './jungle-creek.js'
import { first } from './atmosphere.js'
import { climateGLSL } from './crown-cover.js'
import { rainFieldGLSL } from './shower-field.js'
import { cloudVertex } from './cloud-shadow.js'
import { waterShelterGLSL, reflectionGLSL } from './reflection.js'
import { resolveLight } from './light-field.js'
import { refractionGLSL } from './refraction.js'
import { seaDefines, seaMapsGLSL } from './material-arrays.js'
import { cornerGLSL, meshGLSL } from './water-layers.js'
import { waterMotionGLSL } from './surface-motion.js'
import { riverBedGLSL, streamLensGLSL } from './upper-optics.js'
import { wakeSample } from './wake-field.js'
import { streamRollers } from './stream-rollers.js'

// Separate narrow strips follow the survey in metres. The existing atlas
// encodes only the first eight vertical metres and ends just past the falls.
// Use ordinary vertex attributes, without another scene pass or sampler.
const columns = 33
const end = course.at(-1).s
const joinX = 17.1
// The falls grid divides [19,78] into 175 intervals, quartered at
// the shelf. Share its vertices exactly, then fan into the bend.
const seamStep = (78 - 19) / (175 * 4)
const start = course.find(p => p.x > joinX).s
const rows = Math.ceil((end - start) / .078)
const chunk = 160
const spacing = (end - start + .64) / rows
const travel = travelTimes(rows + 1, spacing, j => stationAt(start + spacing * j), upperDischarge)
export function upperGrid(firstRow, lastRow) {
  const count = (lastRow - firstRow + 1) * columns
  const xyz = new Float32Array(count * 3)
  const flow = new Float32Array(count * 4)
  const channel = new Float32Array(count * 4)
  const profile = new Float32Array(count * 4)
  const indices = new Uint16Array((lastRow - firstRow) * (columns - 1) * 6)
  let k = 0, index = 0
  for (let j = firstRow; j <= lastRow; j++) {
    const s = start + spacing * j
    const p = stationAt(s)
    // Open on the original chart's exact last X column. Continue under
    // the source cap until the rounded bank completely closes the bed.
    const tip = Math.max(0, s - end)
    for (let i = 0; i < columns; i++, k++) {
      const d = (2 * i / (columns - 1) - 1) * (p.width + .13)
      const x = j ? p.x + p.tx * tip - p.tz * d * Math.min(1, j / 5) : joinX
      const seamZ = 19 + (20 + i) * seamStep
      const z = seamZ + Math.min(1, j / 10) * (p.z + p.tz * tip + p.tx * d - seamZ)
      const c = creekAt(x, z)
      xyz.set([x, c.level, z], 3 * k)
      flow.set([c.vx, c.vz, j ? c.lift : land(Math.fround(x), Math.fround(z)), c.depth], 4 * k)
      channel.set([c.tx * c.slope, c.tz * c.slope, c.swirl ?? 0, -c.bank], 4 * k)
      // Integer part stores the triangle corner. The hydraulic depth
      // is bounded below 1 m and fits in the fraction, saving a buffer.
      const corner = (i + 3 - j % 3) % 3
      // Replace the reference-stage roller with the current jump.
      const roll = c.roller ?? 0
      profile.set([Math.max(0, c.foam - .66 * roll), Math.max(0, c.air - .52 * roll),
        travel[j], corner + c.hydraulicDepth], 4 * k)
      if (i && j > firstRow) {
        indices.set([k - columns - 1, k - columns, k - 1, k - 1, k - columns, k], index)
        index += 6
      }
    }
  }
  const grid = new T.BufferGeometry()
  grid.setAttribute('position', new T.BufferAttribute(xyz, 3))
  grid.setAttribute('channel', new T.BufferAttribute(channel, 4))
  grid.setAttribute('stream', new T.BufferAttribute(flow, 4))
  grid.setAttribute('section', new T.BufferAttribute(profile, 4))
  grid.setAttribute('turn', new T.BufferAttribute(new Float32Array(count * 4), 4))
  grid.setIndex(new T.BufferAttribute(indices, 1))
  grid.computeBoundingSphere()
  grid.boundingSphere.radius += .16
  return grid
}

export const upperVertex = cornerGLSL + cloudVertex + rainFieldGLSL + climateGLSL + waterShelterGLSL + wakeSample + `
uniform sampler2D poolMap;
${creekGLSL}
${upperStageGLSL}
${rapidHeaveGLSL}
uniform float t;
attribute vec4 stream,section,channel,turn;
varying vec3 pos;
varying vec4 current,white,weather,reach;
void main(){
 corner=vec3(equal(ivec3(int(section.w)),ivec3(0,1,2)));
 pos=position;
 vec4 wave=rippleAt(pos.xz);
 vec4 wake=wakeMotion(pos.xz);
 float drop=upperDrop(pos.y,creekScale);
 float column=max(0.,stream.w-drop);
 float wet=smoothstep(.004,.067,column);
 float speed=upperSpeed(fract(section.w),drop,creekScale);
 float supply=speed*mix(.32,1.,smoothstep(.16,.86,creekScale));
 float breaking=min(1.,section.y*supply+.69*turn.z);
 reach=vec4(channel.xy,channel.z*speed,channel.w);
 // The crest follows the cross-section travel time. In the lee the
 // pressure varies with the rotating wake instead of the incoming jet.
 float advance=smoothstep(-.01,.15,-dot(stream.xy,channel.xy)/max(.0001,length(channel.xy)));
 float heave=breaking*advance*rapidHeave(section.z,speed,t);
 // Convert the head lost where a returning eddy opposes the jet to
 // local run-up. An accelerating shoulder draws down. Jump rollers
 // already have their own curl, so avoid counting them twice.
 float opposed=-dot(stream.xy*speed,turn.xy)-.5*dot(turn.xy,turn.xy);
 float pulse=clamp(.041*opposed,-.013,.021)*(1.-turn.z)*smoothstep(0.,.08,column);
 // The existing grade supplies the rise. Roll the thin aerated crest
 // back toward the incoming shallow tongue and shade the moving face.
 float curl=turn.z*min(.037,.23*column)*(.73+.27*sin(17.4*section.z-8.7*t));
 float chop=wet*(heave+pulse+curl);
 if(pos.x<17.101){
   // The first row shares the animated shelf height and wet mask.
   // Its third stream component stores the sampled bed at that vertex.
   float level=creekHeight(creekCell(pos.xz),pos.xz);
   float lift=wave.w*smoothstep(.001,.013,wave.z);
   pos.y=level*(1.-smoothstep(107.,230.,length(pos.xz-cameraPosition.xz)))+
         wave.z*smoothstep(.006,mix(.084,.031,lift),level-stream.z);
 }else pos.y+=stream.z*creekScale+wave.z*wet+chop-drop;
 current=vec4(stream.xy*speed+(wake.xy+turn.xy)*wet,column,section.z);
 float foam=min(1.,section.x*supply+.56*turn.z+.82*turn.w);
 // The local solve entrains air with or without cosmetic spray.
 white=vec4(max(foam,.78*wake.z*wet),breaking,wave.xy*wet);
 float canopy=max(waterShelter(pos).x,forestClimate(pos.xz).r*.92);
 weather=vec4(canopy,siteWeather(pos.xz).x,max(wave.w,wake.w)*wet,wet);
 cloudBeam=cloudLight(pos);
 gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
}`

export const upperFragment = first + resolveLight + reflectionGLSL + seaMapsGLSL +
  waterMotionGLSL + meshGLSL + `
uniform vec2 size,clip;
uniform vec3 clearSun;
uniform sampler2D mirror,under,depth;
uniform mat4 reflectionVP,projectionMatrix;
uniform float causticQuality;
uniform float mirrorHeight,foamAmount;
uniform int mirrorDetail;
uniform bool particleEffects;
varying vec3 pos;
varying float cloudBeam;
varying vec4 current,white,weather,reach;
` + refractionGLSL + streamLensGLSL + riverBedGLSL + `
void main(){
 ivec2 pixel=ivec2(gl_FragCoord.xy);
 float base=bedDepth(pixel);
 float here=1./gl_FragCoord.w;
 float gap=base-here;
 float ink=meshLine();
 vec3 dx=dFdx(pos),dy=dFdy(pos);
 vec2 gapSlope=vec2(dFdx(gap),dFdy(gap));
 // Estimate the submerged receiver plane before either side of a
 // silhouette can discard the neighbouring fragment.
 vec3 sight=(pos-cameraPosition)/here;
 vec3 original=cameraPosition+sight*base;
 vec3 bedX=dFdx(original),bedZ=dFdy(original);
 vec3 plane=cross(bedX,bedZ);
 plane*=sign(plane.y)/max(1.e-10,length(plane));
 if(gap<=0.)discard;
 if(!showSurface){gl_FragColor=wireOnly(ink);return;}
 vec3 view=normalize(cameraPosition-pos);
 vec3 face=normalize(cross(dx,dy));
 if(face.y<0.)face=-face;
 float footprint=max(length(dx),length(dy));
 vec3 grade=normalize(vec3(-reach.x,1.,-reach.y));
 // Suppress the normals of individual grid triangles on glides without
 // losing the face of a steep bow or the drop behind a sill.
 face=normalize(mix(grade,face,.22+.63*smoothstep(.018,.23,length(face-grade))));
 float canopy=weather.x;
 float rain=weather.y*(1.-.75*canopy);
 float column=current.z;
 vec2 velocity=current.xy;
 float speed=length(velocity);
 // A foot or submerged log can agitate clear water before it aerates.
 float turbulence=max(white.y,.68*weather.z);
 // Two staggered, locally back-traced samples. Rewind each only while
 // its weight is zero, limiting stretching where the jet turns sharply.
 float clock=t*1.87+.085*current.w;
 float a=fract(clock),b=fract(clock+.5);
 float blend=smoothstep(0.,1.,abs(2.*a-1.));
 float spin=4.65*reach.z;
 vec2 driftA=riverTrace(velocity,spin,(a-.5)/1.87);
 vec2 driftB=riverTrace(velocity,spin,(b-.5)/1.87);
 vec2 pa=pos.xz-driftA;
 vec2 pb=pos.xz-driftB+vec2(.41,.27);
 float lod=log2(max(1.,footprint*foamWidth()));
 // Reuse both packed slope fields. The original folds turn the ray; the
 // second slope field roughens the disturbed lanes only.
 vec4 slopeA=chopAt(pa*.93,lod)-.5;
 vec4 slopeB=chopAt(pb*.93,lod)-.5;
 float norm=inversesqrt(1.-2.*blend*(1.-blend));
 vec4 folds=mix(slopeA,slopeB,blend)*norm;
 // Short waves fade in shallow margins. The slower, rotating water
 // behind a stone can still hold a packet after the jet has passed.
 float energy=smoothstep(.003,.084,column)*(.21+.45*min(1.2,speed)+.47*turbulence+.19*abs(reach.z));
 vec2 ripple;
 vec3 curvature;
 riverLens(pos.xz,driftA,driftB,blend,t,footprint,energy,ripple,curvature);
 // Break up the coherent wave trains in aerated water, not in glides.
 vec2 tilt=folds.xy*(.019+.069*min(1.6,speed)+.21*turbulence)+white.zw
          +folds.zw*(.36*turbulence+.12*abs(reach.z))-ripple*(1.-.47*turbulence);
 if(rain>.005)tilt+=rainRipples(pos.xz,rain);
 tilt+=rockMeniscus(dx.xz,dy.xz,gapSlope,gap,column,column);
 vec3 n=normalize(face+vec3(tilt.x,0.,tilt.y));
 vec3 ray=reflect(-view,n);
 float ct;
 float fresnel=waterFresnel(sat(dot(n,view)),ct);
 float lit=visibility(pos,vec3(0.,1.,0.),1.-canopy)*cloudBeam;
 vec3 sky=ambient*(1.-.78*canopy);
 vec3 sunlit=clearSun*lit;
 // Follow Snell's ray to the tangent of the visible bed. Only carry
 // colour to the new point if its own depth supports the intersection.
 vec3 through=refract(-view,n,1./1.333);
 float travel=max(0.,dot(pos-original,plane))/max(.14,-dot(through,plane));
 vec2 st=gl_FragCoord.xy/size;
 vec4 surface=texelFetch(under,pixel,0);
 float confidence=0.;
 float path=min(gap*length(sight),column/max(.36,ct));
 vec3 hitPoint=original;
 float span=max(length(bedX),length(bedZ));
 if(travel>.006 && travel<.81 && gap>.005 && footprint<.075 && column>.006 && dot(n,view)>.06){
   vec2 hit;
   vec3 eye=(viewMatrix*vec4(pos,1.)).xyz;
   vec3 direction=(viewMatrix*vec4(through,0.)).xyz;
   confidence=riverHit(eye,direction,here,footprint,travel,hit);
   confidence*=1.-smoothstep(.022,.09,span);
   confidence*=1.-smoothstep(.032,.075,footprint);
   confidence*=smoothstep(.006,.038,column);
   if(confidence>0.){
     surface=mix(surface,textureLod(under,hit,0.),confidence);
     hitPoint=mix(original,pos+travel*through,confidence);
     st=mix(st,hit,confidence);
     base=mix(base,here-direction.z*travel,confidence);
     path=mix(path,travel,confidence);
   }
 }
 vec3 bed=localLight(surface,st,base,clearSun*(1.-smoothstep(9.,22.,here)));
 // Project back from the actual submerged receiver to the patch of
 // sunlit surface above it. This can lie on the other side of a shadow
 // boundary from the eye's entry point. No added light in diffuse shade.
 float focus=0.;
 float directShare=1.-sat(1.25*surface.a);
 float depthBelow=dot(pos-hitPoint,grade);
 float beam=riverBeam(solar.y,cloudBeam,directShare,depthBelow,reach.w,turbulence,footprint);
 if(causticQuality>.5 && beam>.002){
   float incidence=sat(dot(grade,sun));
   vec3 refracted=refract(-sun,grade,1./1.333);
   float cosine=max(.2,-dot(grade,refracted));
   float range=depthBelow/cosine;
   float arm=range*(cosine-incidence/1.333);
   vec3 entry=hitPoint-refracted*range;
   // Solve at the sun entry rather than using the eye's ripple as
   // a displacement. A larger footprint absorbs unresolved ridges.
   vec2 sampleAt=entry.xz;
   vec2 sunSlope;
   vec3 bend;
   riverLens(sampleAt,driftA,driftB,blend,t,footprint,energy,sunSlope,bend);
   // One inverse iteration locates the concentrating wave crest.
   // The reduced profile retains the first-order solution.
   if(!reducedEffects){
     sampleAt-=arm*sunSlope;
     riverLens(sampleAt,driftA,driftB,blend,t,footprint,energy,sunSlope,bend);
   }
   float sunAccess=visibility(entry,grade,1.-canopy);
   float facing=sat(dot(plane,-refracted));
   focus=riverFocus(bend,arm,footprint)*beam*sunAccess*sqrt(facing)*smoothstep(.05,.45,incidence);
   bed*=1.+focus;
 }
 vec3 transmission=exp(-path*vec3(.91,.36,.27));
 vec3 water=mix((sky+sunlit*.39)*vec3(.037,.32,.255),bed,transmission);
 vec4 reflectedWater=vec4(0.);
 float matchPlane=1.-smoothstep(.12,.52,abs(mirrorHeight-pos.y));
 float rough=clamp(.16*speed+.72*turbulence+.26*abs(reach.z)+.32*rain,0.,1.);
 if(mirrorDetail>0 && matchPlane>0.){
   reflectedWater=coastReflection(mirror,reflectionVP,pos,ray,.16+1.97*rough,.84);
   reflectedWater.a*=matchPlane;
 }
 // Outside the cached mirror, the reflected ray can still see the
 // horizon through a clearing. Low rays mostly see bank and leaf litter.
 vec3 opening=mix(horizon*.73,ambient*vec3(.81,1.03,1.26),smoothstep(.03,.67,ray.y));
 float skyGap=smoothstep(-.06,.52,ray.y)*(1.-.93*canopy);
 vec3 fallback=mix(sky*vec3(.29,.44,.22),opening,skyGap);
 vec3 reflection=mix(fallback,reflectedWater.rgb,reflectedWater.a);
 float gloss=mix(380.,61.,min(1.,turbulence+.2*speed));
 float highlight=pow(sat(dot(ray,sun)),gloss)*(.026*gloss);
 water=mix(water,reflection,fresnel)+sunlit*highlight;
 float airSupply=max(white.x,.54*white.y);
 if(particleEffects)airSupply=max(airSupply,.78*weather.z);
 float froth=0.;
 if(airSupply>.002 && foamAmount>0.){
   // The green and blue beach channels encode cell edges and pores.
   // Use only red (fractal density). Stretch fragments along the local
   // current, not a fixed world axis. Warp each trace independently so
   // a rewinding sample cannot tug the other one across the surface.
   vec2 axis=velocity/max(.38,speed);
   float shear=.51*smoothstep(.25,1.65,speed);
   vec2 ua=riverTuft(pa,axis,shear,slopeA.zw);
   vec2 ub=riverTuft(pb,axis,shear,slopeB.zw);
   float density=mix(foamAt(ua,lod+1.).r,foamAt(ub,lod+1.).r,blend);
   froth=riverFroth(airSupply,foamAmount,(density-.51)*norm,footprint);
   // Only the tips of dense, sunward clumps catch the light. No rim
   // overlay in clear windows, even with the camera at the waterline.
   float tip=froth*smoothstep(.03,.21,dot(folds.zw,sun.xz));
   vec3 foam=(sky*.83+sunlit*(.18+.68*sat(dot(n,sun))+.32*tip))*vec3(.91,.97,.94);
   water=mix(water,foam,min(.97,froth)*weather.w);
 }
 // Keep fast foam, glints and changing silhouettes reactive. Reproject
 // only the clear bed or a resolved slow ripple with the actual current.
 float tag=1.;
 if(confidence<.04 && abs(focus)<.025 && abs(reach.z)<.09 && trackFrame.x>0. && ink==0. && highlight<.018 && rain<.03 && froth<.02 &&
    turbulence<.08 && gap>.04 && column>.032 && fresnel<.39 && weather.z<.08)
   tag=waterByte(fresnel<.065,pos,velocity,0.,-face.xz/max(.25,face.y));
 gl_FragColor=vec4(meshTint(storeLight(water),ink),tag);
}`

export function upperWater(scene, params) {
  const material = new T.ShaderMaterial({
    uniforms: params, defines: seaDefines(params),
    vertexShader: upperVertex, fragmentShader: upperFragment,
  })
  const grids = []
  for (let i = 0; i < rows; i += chunk) {
    const mesh = new T.Mesh(upperGrid(i, Math.min(rows, i + chunk)), material)
    grids.push(mesh.geometry)
    mesh.name = 'Upper creek'
    mesh.userData.flowSurface = true
    scene.add(mesh)
  }
  material.userData.rollers = streamRollers(grids, start, spacing, columns, chunk)
  return material
}
