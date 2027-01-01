import { shorePagesGLSL } from './shore-pages.js'
import { planktonVisibility } from './bioluminescence.js'
import * as T from 'three'
import { radianceGLSL } from './radiance.js'
import { smooth } from './coast.js'
import { fixedBias, movingBias } from './shadows.js'
import { cloudNoise } from './cloud-noise.js'
import { cloudField, cloudsGLSL, cloudTransmission } from './clouds.js'
import { showerAt, leafLoad, groundLoad, stormCloud } from './rain-cycle.js'
import { rainRipplesGLSL } from './rain-ripples.js'
import { forestWeather } from './forest-weather.js'
import { wrapHour, isNight } from './day.js'
import { data, shape } from './twilight-data.js'
export const uniform = (value) => ({ value })
export function atmosphere(seed) {
  const clouds = cloudField(seed)
  const twilightMap = new T.Data3DTexture(
    Uint8Array.from(atob(data), (c) => c.charCodeAt(0)),
    ...shape,
  )
  twilightMap.minFilter = twilightMap.magFilter = T.LinearFilter
  twilightMap.needsUpdate = true
  const u = {
    twilightMap: uniform(twilightMap),
    twilightSlice: uniform(0),
    skyGrid: uniform(new T.Vector3(...shape)),
    t: uniform(0),
    sun: uniform(new T.Vector3()),
    cloudOrigin: uniform(new T.Vector3()),
    clearSun: uniform(new T.Color()),
    direct: uniform(new T.Color()),
    ambient: uniform(new T.Color()),
    horizon: uniform(new T.Color()),
    skyMap: uniform(cloudNoise()),
    cloudBody: uniform(clouds.body),
    cloudEdge: uniform(clouds.edge),
    cloudLift: uniform(clouds.lift),
    cloudDeck: uniform(clouds.deck),
    air: uniform(0),
    humidity: uniform(0),
    forestWeather: uniform(new T.Vector4()),
    rainState: uniform(new T.Vector4()),
    mistTravel: uniform(new T.Vector2()),
    warm: uniform(0),
    reflected: uniform(false),
    detailFootprint: uniform(1),
    reducedEffects: uniform(false),
    shadowTex: uniform(null),
    movingTex: uniform(null),
    lightVP: uniform(new T.Matrix4()),
    fixedVP: uniform(new T.Matrix4()),
    solar: uniform(new T.Vector3()),
    darkness: uniform(0),
    plankton: uniform(0),
    flashShift: uniform(new T.Vector2()),
    flashUV: uniform(new T.Vector4()),
    flashBlend: uniform(1),
    sidereal: uniform(new T.Vector2()),
    texel: uniform(0),
    shoreMap: uniform(null),
    grit: uniform(null),
  }
  const twilight = new T.Color()
  function clock(hour, observer) {
    const time = wrapHour(hour)
    const a = ((time - 6) * Math.PI) / 12
    const night = isNight(time)
    // Preserve the surveyed day arc. Continue below the horizon on a
    // complementary arc, with a full moon opposite the setting sun.
    const fac = Math.abs(Math.sin(a))
    const altitude = fac * 1.08 + 0.018 * smooth(0, 0.075, fac)
    const sinceSet = wrapHour(time - 18)
    const bearing = night
      ? Math.PI + 6 * 0.256 + sinceSet * (Math.PI / 6 - 0.256)
      : (time - 12) * 0.256 + Math.PI
    u.twilightSlice.value = (((night ? -1 : 1) * altitude * 180) / Math.PI + 12) / 28
    const y = Math.sin(altitude)
    const signed = night ? -y : y
    u.solar.value.set(
      Math.sin(bearing) * Math.cos(altitude),
      signed,
      Math.cos(bearing) * Math.cos(altitude),
    )
    // All incident lighting, including caustics, comes from one source.
    // Both direct terms fall to zero at the light handover.
    u.sun.value.copy(u.solar.value).multiplyScalar(night ? -1 : 1)
    u.sidereal.value.set(Math.cos(a), Math.sin(a))
    const dark = 1 - smooth(-0.195, 0.018, signed)
    const moon = smooth(0, 0.32, -signed)
    u.darkness.value = dark
    u.plankton.value = planktonVisibility(signed)
    const heat = 1 - smooth(0.02, 0.65, Math.max(0, Math.sin(a)))
    u.warm.value = heat * (1 - dark)
    u.humidity.value = forestWeather(time, u.t.value, u.forestWeather.value, u.mistTravel.value)
    const t = u.t.value
    const front = stormCloud(t), rain = showerAt(t)
    u.rainState.value.set(rain, leafLoad(t), groundLoad(t), front)
    // The cloud footprint extends beyond individual bursts of rain.
    // Smooth across the short lull without keeping a per-frame history.
    const storm = (showerAt(t - 9) + rain + showerAt(t + 9)) / 3
    // Reconstruct the preceding convective supply even on a late
    // arrival. Broken outflow can outlive the short rain pulse.
    const remnants = .34 * stormCloud(t - 32) + .46 * stormCloud(t - 70) + .20 * stormCloud(t - 112)
    const origin = u.cloudOrigin.value
    const distance = (observer?.y ?? 0) / Math.sqrt(y * y + .012)
    origin.set(observer?.x ?? 0, 0, observer?.z ?? 0).addScaledVector(u.sun.value, -distance)
    clouds.update(t, u.mistTravel.value, u.forestWeather.value.w, storm, origin, time, remnants)
    const transmission = cloudTransmission(clouds, u.sun.value) * (1 - .22 * front)
    const bank = clouds.edge.w
    const path = 1 / (y + 0.025) - 1
    if (night) {
      u.direct.value.setRGB(0.076, 0.097, 0.129).multiplyScalar(moon * (0.53 + 0.47 * y))
    } else {
      u.direct.value
        .setRGB(1, 0.952 * Math.exp(-0.09 * path), 0.868 * Math.exp(-0.246 * path))
        .multiplyScalar(2.74 * Math.exp(-0.082 * path) * smooth(0, 0.025, y))
    }
    // A passing bank softens the direct source and broadens the diffuse fill.
    // The disc sees the observer's column. Surface receivers apply their
    // own column once, retaining the same broad rain-front attenuation.
    u.clearSun.value.copy(u.direct.value).multiplyScalar(1 - .22 * front)
    u.direct.value.multiplyScalar(transmission)
    const solar = Math.max(0, Math.sin(a))
    const horizonDay = 0.29 + 0.71 * smooth(0, 0.153, signed)
    const skyTint = smooth(-0.18, 0, signed)
    u.ambient.value
      .setRGB(0.351 + 0.062 * heat, 0.466 - 0.055 * heat, 0.635 - 0.119 * heat)
      .multiplyScalar(
        (0.32 + 0.68 * smooth(0.01, 0.54, solar)) * (0.57 + 0.43 * smooth(0, 0.13, signed)),
      )
      .lerp(twilight.setRGB(0.016, 0.026, 0.046).multiplyScalar(0.69 + 0.31 * moon), dark)
    // Fade the directional response before the sun hands over to the
    // opposite moon. The two horizon rays can see very different clouds.
    // Diffuse light arrives from the whole vault. Crossing one narrow
    // shadow must not brighten every other surface or the horizon.
    const haze = (.78 * front + .22 * bank) * (1 - dark) * smooth(0, .08, y)
    u.ambient.value.multiplyScalar((1 + .23 * haze) * (1 - .32 * bank))
    u.horizon.value
      .setRGB(0.58 + 0.47 * heat, 0.86 - 0.15 * heat, 1.15 - 0.76 * heat)
      .multiplyScalar(horizonDay)
      .lerp(twilight.setRGB(0.122, 0.171, 0.26), 1 - smooth(-0.066, 0.086, signed))
      .lerp(twilight.setRGB(0.023, 0.042, 0.074), dark)
    const veil = .74 * bank + .12 * haze + .14 * front
    u.horizon.value.lerp(twilight.copy(u.ambient.value).multiplyScalar(1.52), veil)
    u.air.value =
      (0.36 + 0.64 * smooth(0, 0.49, solar)) * (0.59 + 0.41 * smooth(0, 0.13, signed)) * skyTint +
      0.027 * (1 - skyTint)
  }
  return { u, clock }
}
export const first =
  shorePagesGLSL +
  radianceGLSL +
  `
uniform float t,air,warm,texel,humidity;
uniform vec3 sun,direct,ambient,horizon;
uniform mat4 lightVP,fixedVP;
uniform vec3 solar;
uniform vec4 rainState;
// Leaves take sky fill from canopy probes. Keep the unused sky lookup
// out of their per-draw block to leave room for the plant finish.
#ifndef FOLIAGE
 uniform float darkness;
 uniform vec2 sidereal;
 uniform float twilightSlice;
 uniform highp sampler3D twilightMap;
 uniform vec3 skyGrid;
#endif
uniform highp sampler2DShadow shadowTex,movingTex;
uniform highp sampler3D skyMap;
uniform sampler2D grit;
uniform highp sampler2DArray shoreMap;
uniform bool reflected,reducedEffects;
float sat(float k){return clamp(k,0.,1.);}
float square(float k){return k*k;}
vec3 linearize(vec3 v){return v*v;}
uniform vec4 forestWeather;
#ifdef CELESTIAL_DOME
// Rotate the faint star layer about a tilted polar axis. Generate only
// on the sky dome, including its reflection, never on each water fragment.
float starField(vec3 v){
 vec3 axis=vec3(0.,.35837,.93358);
 vec3 q=v*sidereal.x+cross(axis,v)*sidereal.y+axis*dot(axis,v)*(1.-sidereal.x);
 vec3 cell=q*72.;
 vec3 key=floor(cell);
 vec3 a=fract(key*vec3(.1031,.1030,.0973));
 a+=dot(a,a.yzx+33.33);
 vec3 hash=fract((a.xxy+a.yzz)*a.zyx);
 vec3 d=fract(cell)-(.23+.54*hash);
 float flux=fract(dot(hash,vec3(21.2,64.81,18.7)));
 float size=clamp(length(dFdx(cell))*.34,.044,.155);
 float point=exp(-dot(d,d)/(size*size));
 return point*pow(flux,16.)*min(.7,.0026/(size*size));
}
#endif
#ifndef FOLIAGE
${rainRipplesGLSL}
${cloudsGLSL}
// The sea integrates the solar disc on its shadowed facets. Keep the
// surrounding sky and aureole in the reflection.
vec3 skyColor(vec3 v,float sunDisc){
 float y=max(0.,v.y);
 vec4 layer=cloudRay(v);
 float d=clamp(dot(solar,v),-1.,1.);
 float facing=max(0.,d);
 float low=exp(-y*3.85);
 float disk=sunDisc*(1.-smoothstep(.00364,.00584,length(solar-v)))*smoothstep(.001,.03,layer.a);
 vec3 day=vec3(.0);
 if(
 #ifdef SEA_DAYLIGHT
   daylightSea ||
 #endif
   solar.y>.078){
 float amber=warm*low;
 // Clear-air gradient in linear radiance, from marine haze to deep blue.
 vec3 c=mix(vec3(.095,.225,.545),vec3(.35,.59,.92),exp(-3.15*y))*air;
 c=mix(c,vec3(.82,.37,.16)*air,amber*.76);
 vec3 glow=direct*(.088*pow(facing,8.)+.42*pow(facing,90.)+
                    1.26*pow(facing,890.)+3.1*pow(facing,9400.));
 glow+=vec3(1.3,.36,.079)*amber*(.27+2.1*pow(facing,9.));
 vec3 rim=horizon*(.60+.23*facing);
 c=mix(rim,c,smoothstep(-.023,.155,y));
 c=mix(c,horizon*.84,.37*rainState.w);
 // The beam already includes the integrated optical depth toward the disc.
 day=layer.rgb+layer.a*(c+glow)+direct*(24.*disk);
 if(
 #ifdef SEA_DAYLIGHT
   daylightSea ||
 #endif
   solar.y>.27564)return day;
 }

 // Twilight scatter, moon and stars sit behind the same moving layer.
 vec3 sky=vec3(0.);
 if(solar.y>-.21){
 float u=atan(v.x,v.z)-atan(solar.x,solar.z);
 vec3 grad=vec3(sqrt(max(0.,.5-.5*cos(u))),sqrt(y),twilightSlice);
 vec3 coordinate=(grad*(skyGrid-1.)+.5)/skyGrid;
 vec3 scatter=readLight(textureLod(twilightMap,coordinate,0.).rgb);
 float belt=exp(-9.*abs(y+.45*solar.y-.039));
 float west=pow(facing,3.);
 vec3 fill=mix(vec3(.09,.174,.33),vec3(.024,.042,.086),smoothstep(.03,.76,y));
 fill+=vec3(.49,.111,.061)*belt*(.13+west*.87);
 vec3 dusk=scatter*1.24+fill*(1.-darkness);
 dusk+=vec3(1.,.39,.102)*west*low*.158*(1.-darkness);
 if(solar.y>0.)dusk+=direct*(.23*pow(facing,110.)+1.8*pow(facing,1500.));
 sky=dusk*smoothstep(-.21,-.18,solar.y);
 }
 if(solar.y<.018){
   // The moon uses the same direction as the specular light on the sea.
   float r=length(v+solar);
   float rise=smoothstep(.0,.062,-solar.y);
   float moon=1.-smoothstep(.0037,.00525,r);
   float halo=.17*exp(-8.*r)+.36*exp(-64.*r);
   vec3 nocturne=mix(vec3(.038,.062,.101),vec3(.005,.013,.034),smoothstep(.0,.61,y));
   nocturne+=vec3(.081,.109,.158)*halo*rise;
   sky+=nocturne*darkness;
   sky+=vec3(4.32,4.58,4.84)*moon*rise;
   #ifdef CELESTIAL_DOME
    float visible=starField(v)*smoothstep(.048,.38,y);
    sky+=vec3(.86,.905,1.)*visible*smoothstep(.085,.24,-solar.y);
   #endif
 }
 sky=layer.rgb+layer.a*sky;
 if(solar.y>0.)sky+=direct*(24.*disk);
 return mix(sky,day,smoothstep(.078,.27564,solar.y));
}
vec3 skyColor(vec3 v){return skyColor(v,1.);}
#endif
float rainExtinction(float dist){
 return rainState.x*(.006+.013*rainState.x)*max(0.,dist-1.);
}
vec3 mist(vec3 c,vec3 p){
 float dist=length(p-cameraPosition);
 float density=.00102+.0029*smoothstep(77.,235.,dist)+.0012*warm;
 // Optical depth grows along the sight line. The short near field
 // stays clear enough to see individual streaks across a dark leaf.
 float fog=1.-exp(-max(.0,dist-5.)*density-rainExtinction(dist));
 float humid=smoothstep(22.,100.,dist)*(1.-smoothstep(.0,16.,p.y));
 vec3 tint=mix(horizon*vec3(.59,.74,.83),horizon*.81,warm);
 if(solar.y<.22 && solar.y>-.195){
   float toward=sat(dot((p-cameraPosition)/max(dist,.02),solar));
   float glow=square(square(toward))*(1.-smoothstep(.0,.22,solar.y))*
              smoothstep(-.195,.018,solar.y)*(1.-rainState.w);
   tint+=vec3(.34,.082,.02)*glow;
 }
 // A moving shelf of humid air drifts between the offshore ridges.
 float low=smoothstep(17.,69.,dist)*(1.-smoothstep(3.,25.,p.y));
 float bank=texture2D(grit,p.xz*.0043+vec2(.0029,-.0012)*t+p.y*vec2(.002,.008)).r;
 float coastal=low*humidity*(.012+.15*smoothstep(.23,.82,bank));
 tint=mix(tint,.84*horizon,rainState.w);
 return mix(c,tint,sat(fog+humid*.028+coastal));
}
vec4 beach(vec2 p){
 vec3 uv=shoreUV(p);
 return shoreRead(shoreMap,p,0.)*shoreMask(uv);
}
vec4 tidalFront(vec2 p){
 vec3 uv=shoreUV(p);
 vec4 front=shoreRead(shoreMap,p,2.)*shoreMask(uv);
 front.gb-=.34;
 return front;
}
// A shared, stationary grain pattern cuts narrow fingers in the last
// centimetre of swash and holds streaks of liquid on the exposed sand.
float sandRill(vec2 p){
 // Follow the same permeability bands as the porous sand solver.
 float track=p.x+.16*p.y+.057*sin(4.3*p.y+2.7*p.x);
 float slit=sin(11.7*track)+.51*sin(18.3*track-1.7*p.y);
 return 1.-smoothstep(-.77,.9,slit);
}
// Sum adjacent weights before sampling. The hardware bilinear depth
// comparator supplies their weighted average, including the *fractional*
// position of the receiver in a texel. No moving noise or radius switches.
// Castaño-style separable PCF, see docs/WATER-LIGHT.md.
float contactFilter(highp sampler2DShadow map,vec3 point){
 vec2 x=point.xy/texel+.5;
 vec2 f=fract(x),corner=floor(x)-.5;
 // [1 2 1] on both axes. Four filtered reads, 16 depth comparisons.
 vec2 a=3.-2.*f,b=1.+2.*f;
 vec2 u=(corner-1.+(2.-f)/a)*texel,v=(corner+1.+f/b)*texel;
 return (a.y*(a.x*texture(map,vec3(u,point.z))+b.x*texture(map,vec3(v.x,u.y,point.z)))+
         b.y*(a.x*texture(map,vec3(u.x,v.y,point.z))+b.x*texture(map,vec3(v,point.z))))*(1./16.);
}
float canopyRow(vec3 u,float v,float z,float a,float b){
 return a*texture(movingTex,vec3(u.x,v,z))+7.*texture(movingTex,vec3(u.y,v,z))+
        b*texture(movingTex,vec3(u.z,v,z));
}
float canopyFilter(vec3 point){
 // [1 3 4 3 1], a broader penumbra for overhead fronds. The short
 // screen-space contact ray still resolves details against the ground.
 vec2 x=point.xy/texel+.5;
 vec2 f=fract(x),corner=floor(x)-.5;
 vec2 a=4.-3.*f,b=1.+3.*f;
 vec2 low=(corner-2.+(3.-2.*f)/a)*texel;
 vec2 mid=(corner+(3.+f)*(1./7.))*texel;
 vec2 high=(corner+2.+f/b)*texel;
 vec3 u=vec3(low.x,mid.x,high.x);
 return (a.y*canopyRow(u,low.y,point.z,a.x,b.x)+7.*canopyRow(u,mid.y,point.z,a.x,b.x)
          +b.y*canopyRow(u,high.y,point.z,a.x,b.x))*(1./144.);
}
float visibility(vec3 p,vec3 n,float outside){
 float cosine=dot(n,sun);
 vec3 offsetN=cosine<0.?-n:n;
 // Reduce the gap at normal incidence. Widen the normal bias on
 // slopes where a single texel covers a larger span of surface depth.
 float bias=mix(.026,.008,abs(cosine));
 vec4 receiver=vec4(p+offsetN*bias,1.);
 vec3 sp=(lightVP*receiver).xyz*.5+.5;
 float edge=max(abs(sp.x-.5),abs(sp.y-.5));
 if(edge>=.45||sp.z>1.)return outside;
 vec3 rockP=(fixedVP*receiver).xyz*.5+.5;
 // Each depth offset represents the same distance along the light ray.
 sp.z-=${movingBias};
 rockP.z-=${fixedBias};
 #ifdef FOLIAGE
  // Both maps cost four filtered reads here. Under the canopy the moving
  // map more often reaches zero, which already fixes the minimum. Keep
  // the edge blend even in full shadow and the wider Full filter below.
  if(reducedEffects){
   float moving=contactFilter(movingTex,sp);
   if(moving>0.)moving=min(contactFilter(shadowTex,rockP),moving);
   return mix(moving,outside,smoothstep(.36,.45,edge));
  }
 #endif
 float fixedVis=contactFilter(shadowTex,rockP);
 float vis=0.;
 if(fixedVis>0.){
   #ifdef MOBILE
    vis=contactFilter(movingTex,sp);
   #else
    // Use the same four bilinear comparisons as the fixed shadow map
    // on smaller effect budgets. The light matrix and texel size stay put.
    if(reducedEffects)vis=contactFilter(movingTex,sp);
    else vis=canopyFilter(sp);
   #endif
 }
 return mix(min(fixedVis,vis),outside,smoothstep(.36,.45,edge));
}
float visibility(vec3 p,vec3 n){
 return visibility(p,n,1.);
}
float ggx(vec3 n,vec3 view, float rough,float f0){
 vec3 H=normalize(sun+view);
 float nv=max(.035,dot(n,view)),nl=max(.001,dot(n,sun)),nh=sat(dot(n,H));
 float a=max(.003,square(square(rough)));
 float d=a/square(1.+(a-1.)*nh*nh);
 float fresnel=mix(f0,1.,pow(1.-sat(dot(H,view)),5.));
 float k=square(rough+1.)*.125;
 return min(12.,fresnel*d*.25*nl/(mix(nv,1.,k)*mix(nl,1.,k)));
}
`
export function skyDome(u) {
  const mesh = new T.Mesh(
    new T.SphereGeometry(350, 32, 18),
    new T.ShaderMaterial({
      defines: { CELESTIAL_DOME: 1 },
      side: T.BackSide,
      depthWrite: false,
      uniforms: u,
      vertexShader: `varying vec3 ray;void main(){ray=position;vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);gl_Position=p.xyww;}`,
      fragmentShader:
        first +
        `varying vec3 ray;void main(){gl_FragColor=vec4(storeLight(skyColor(normalize(ray),reflected?0.:1.)),1.);}`,
    }),
  )
  mesh.frustumCulled = false
  mesh.renderOrder = 2000
  mesh.name = 'Trade wind sky'
  return mesh
}
