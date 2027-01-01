import * as T from 'three'
import { course, stationAt } from './upper-course.js'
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
import { bubblePatchGLSL } from './foam-relief.js'
import { cornerGLSL, meshGLSL } from './water-layers.js'
import { waterMotionGLSL } from './surface-motion.js'
import { wakeSample } from './wake-field.js'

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
export function upperGrid(firstRow, lastRow) {
  const count = (lastRow - firstRow + 1) * columns
  const xyz = new Float32Array(count * 3)
  const flow = new Float32Array(count * 4)
  const profile = new Float32Array(count * 4)
  const indices = new Uint16Array((lastRow - firstRow) * (columns - 1) * 6)
  let k = 0, index = 0
  for (let j = firstRow; j <= lastRow; j++) {
    const s = start + (end - start + .64) * j / rows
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
      profile.set([c.foam, c.air, s, (i + 3 - j % 3) % 3], 4 * k)
      if (i && j > firstRow) {
        indices.set([k - columns - 1, k - columns, k - 1, k - 1, k - columns, k], index)
        index += 6
      }
    }
  }
  const grid = new T.BufferGeometry()
  grid.setAttribute('position', new T.BufferAttribute(xyz, 3))
  grid.setAttribute('stream', new T.BufferAttribute(flow, 4))
  grid.setAttribute('section', new T.BufferAttribute(profile, 4))
  grid.setIndex(new T.BufferAttribute(indices, 1))
  grid.computeBoundingSphere()
  grid.boundingSphere.radius += .16
  return grid
}

export const upperVertex = cornerGLSL + cloudVertex + rainFieldGLSL + climateGLSL + waterShelterGLSL + wakeSample + `
uniform sampler2D poolMap;
${creekGLSL}
uniform float t,creekScale;
attribute vec4 stream,section;
varying vec3 pos;
varying vec4 current,white,weather;
void main(){
 corner=vec3(equal(ivec3(int(section.w)),ivec3(0,1,2)));
 pos=position;
 vec4 wave=rippleAt(pos.xz);
 vec4 wake=wakeMotion(pos.xz);
 float wet=smoothstep(.004,.067,stream.w);
 float breaking=section.y*creekScale*creekScale;
 // The upstream bow retains a pressure head. Breaking water on the
 // shoulders heaves in shorter packets that run down the local slope.
 float phase=section.z*15.1+t*13.2;
 float chop=breaking*wet*(.009*sin(phase)+.006*sin(1.63*phase+pos.z*13.));
 if(pos.x<17.101){
   // The first row shares the animated shelf height and wet mask.
   // Its third stream component stores the sampled bed at that vertex.
   float level=creekHeight(creekCell(pos.xz),pos.xz);
   float lift=wave.w*smoothstep(.001,.013,wave.z);
   pos.y=level*(1.-smoothstep(107.,230.,length(pos.xz-cameraPosition.xz)))+
         wave.z*smoothstep(.006,mix(.084,.031,lift),level-stream.z);
 }else pos.y+=stream.z*creekScale+wave.z*wet+chop;
 current=vec4(stream.xy*creekScale+wake.xy*wet,stream.w,section.z);
 white=vec4(section.x*creekScale*creekScale,breaking,wave.xy*wet);
 float canopy=max(waterShelter(pos).x,forestClimate(pos.xz).r*.92);
 weather=vec4(canopy,siteWeather(pos.xz).x,max(wave.w,max(wake.z,wake.w))*wet,wet);
 cloudBeam=cloudLight(pos);
 gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
}`

export const upperFragment = first + resolveLight + reflectionGLSL + seaMapsGLSL + bubblePatchGLSL +
  waterMotionGLSL + meshGLSL + `
uniform vec2 size,clip;
uniform vec3 clearSun;
uniform sampler2D mirror,under,depth;
uniform mat4 reflectionVP;
uniform float mirrorHeight,foamAmount;
uniform int mirrorDetail;
uniform bool particleEffects;
varying vec3 pos;
varying float cloudBeam;
varying vec4 current,white,weather;
` + refractionGLSL + `
void main(){
 ivec2 pixel=ivec2(gl_FragCoord.xy);
 float base=bedDepth(pixel);
 float here=1./gl_FragCoord.w;
 float gap=base-here;
 float ink=meshLine();
 vec3 dx=dFdx(pos),dy=dFdy(pos);
 vec2 gapSlope=vec2(dFdx(gap),dFdy(gap));
 if(gap<=0.)discard;
 if(!showSurface){gl_FragColor=wireOnly(ink);return;}
 vec3 view=normalize(cameraPosition-pos);
 vec3 face=normalize(cross(dx,dy));
 if(face.y<0.)face=-face;
 float footprint=max(length(dx),length(dy));
 float canopy=weather.x;
 float rain=weather.y*(1.-.75*canopy);
 float column=current.z;
 vec2 velocity=current.xy;
 float speed=length(velocity);
 float turbulence=white.y;
 // Two staggered, locally back-traced samples. Rewind each only while
 // its weight is zero, limiting stretching where the jet turns sharply.
 float clock=t*1.87+.085*current.w;
 float a=fract(clock),b=fract(clock+.5);
 float blend=smoothstep(0.,1.,abs(2.*a-1.));
 vec2 pa=pos.xz-velocity*((a-.5)/1.87);
 vec2 pb=pos.xz-velocity*((b-.5)/1.87)+vec2(.41,.27);
 float lod=log2(max(1.,footprint*foamWidth()));
 vec2 folds=mix(chopAt(pa*.93,lod).rg,chopAt(pb*.93,lod).rg,blend)-.5;
 vec2 tilt=folds*(.043+.13*min(1.6,speed)+.43*turbulence)+white.zw;
 if(rain>.005)tilt+=rainRipples(pos.xz,rain);
 tilt+=rockMeniscus(dx.xz,dy.xz,gapSlope,gap,column,column);
 vec3 n=normalize(face+vec3(tilt.x,0.,tilt.y));
 vec3 ray=reflect(-view,n);
 float ct;
 float fresnel=waterFresnel(sat(dot(n,view)),ct);
 float lit=visibility(pos,vec3(0.,1.,0.),1.-canopy)*cloudBeam;
 vec3 sky=ambient*(1.-.78*canopy);
 vec3 sunlit=clearSun*lit;
 // Preserve individual dark stones, wet foreground leaves and shallow
 // gravel at exactly the opaque pixel. Limit attenuation by the local bed.
 float path=min(gap*length(cameraPosition-pos)/here,column/max(.36,ct));
 vec3 transmission=exp(-path*vec3(.91,.36,.27));
 vec3 bed=bedLight(pixel,base,clearSun*(1.-smoothstep(9.,22.,here)));
 vec3 water=mix((sky+sunlit*.39)*vec3(.037,.32,.255),bed,transmission);
 vec4 reflectedWater=vec4(0.);
 float matchPlane=1.-smoothstep(.12,.52,abs(mirrorHeight-pos.y));
 if(mirrorDetail>0 && matchPlane>0.){
   reflectedWater=coastReflection(mirror,reflectionVP,pos,ray,.48+1.82*turbulence,.95);
   reflectedWater.a*=matchPlane;
 }
 vec3 reflection=mix(sky*mix(vec3(.32,.46,.23),vec3(.85,1.,1.15),smoothstep(.02,.8,ray.y)),
                     reflectedWater.rgb,reflectedWater.a);
 float gloss=mix(380.,61.,min(1.,turbulence+.2*speed));
 float highlight=pow(sat(dot(ray,sun)),gloss)*(.026*gloss);
 water=mix(water,reflection,fresnel)+sunlit*highlight;
 float airSupply=max(white.x,.54*turbulence);
 if(particleEffects)airSupply=max(airSupply,.78*weather.z);
 float froth=0.;
 if(airSupply>.002 && foamAmount>0.){
   vec3 film=mix(foamAt(pa*.87,lod).rgb,foamAt(pb*.87,lod).rgb,blend);
   float thread=smoothstep(.21,.63,.58*film.g+.42*film.r);
   float open=1.-smoothstep(.12,.52,film.b);
   froth=sat(airSupply*foamAmount*(.34+.96*thread+.29*open));
   float close=1.-smoothstep(.0018,.008,footprint);
   float rim=0.;
   if(close>.0){
     vec4 left=bubbleAt(bubbleUV(pa),bubbleLod(footprint));
     vec4 right=bubbleAt(bubbleUV(pb),bubbleLod(footprint));
     vec2 caps=mix(bubbleSection(left,footprint),bubbleSection(right,footprint),blend);
     rim=caps.y*close;
     froth=mix(froth*(1.-.63*close*caps.x),min(1.,airSupply*1.78),rim);
   }
   vec3 foam=(sky*(.74+.28*rim)+sunlit*(.18+.68*sat(dot(n,sun))+.24*rim))*vec3(.91,.97,.94);
   water=mix(water,foam,min(.97,froth)*weather.w);
 }
 // Keep fast foam, glints and changing silhouettes reactive. Reproject
 // only the clear bed or a resolved slow ripple with the actual current.
 float tag=1.;
 if(trackFrame.x>0. && ink==0. && highlight<.018 && rain<.03 && froth<.02 &&
    turbulence<.08 && gap>.04 && column>.032 && fresnel<.39 && weather.z<.08)
   tag=waterByte(fresnel<.065,pos,velocity,0.,-face.xz/max(.25,face.y));
 gl_FragColor=vec4(meshTint(storeLight(water),ink),tag);
}`

export function upperWater(scene, params) {
  const material = new T.ShaderMaterial({
    uniforms: params, defines: seaDefines(params),
    vertexShader: upperVertex, fragmentShader: upperFragment,
  })
  for (let i = 0; i < rows; i += chunk) {
    const mesh = new T.Mesh(upperGrid(i, Math.min(rows, i + chunk)), material)
    mesh.name = 'Upper creek'
    mesh.userData.flowSurface = true
    scene.add(mesh)
  }
  return material
}
