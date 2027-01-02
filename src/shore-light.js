import { beachPathsGLSL, driftPeriod, tailDepth } from './foam-drift.js'
import { filmBlendGLSL } from './foam-relief.js'
import { faceAtlasGLSL, filmShapeGLSL, packedLiftGLSL } from './swash-front.js'
import { gradientStep } from './surf.js'
import { faceScale } from './swash-roller.js'

// Short-range extinction just below the surface. The slope points
// toward taller foam. Only the lee side gets the extra shelter. The
// projected beach shadow already handles most of the direct bed light.
export const filmShadeGLSL = `
// Keep hemispherical sky and directional light separate. A steep
// wall can hide the sun while still seeing much of the sky. Several
// layers of bubbles scatter light into the lee of a packed fold.
vec2 foamFacet(float shape,float facing,float slope2,float web,float backing){
 float occlusion=shape*slope2*(.21+.38*web);
 float beam=1.+shape*.92*facing-occlusion;
 return vec2(1.-.36*occlusion,mix(max(.24,beam),1.,.38*backing));
}
// The rounded lip and the resolved slope describe the same turn at
// different scales. Blend their lighting across the last few mm.
vec2 lipLight(vec2 facet,float foot,float face,float crown,float sunward){
 float beam=mix(.38,.94,smoothstep(-.55,.55,sunward));
 vec2 light=mix(facet,vec2(.94,beam),face);
 return light*vec2(1.-.08*foot,1.-.15*foot+.10*crown);
}
// A rock clips both layers. On sand the signed crossing seats the
// exposed web on both sides of reversal. Inflow packs the nose but
// cannot push the trailing walls back through the water's bed fade.
float seatedWall(float foam,float gap,float web,float sheet){
 float wet=smoothstep(.001,mix(.025,.008,web),gap);
 return foam*wet*mix(sheet,1.,web);
}
vec2 seatedFoam(float foam,float rim,float gap,float web,float sheet,float seat,float windowCover){
 float wall=seatedWall(foam,gap,web,sheet);
 return capOpacity(wall*seat,rim*seat,web,windowCover);
}
vec3 wallOverSheet(vec3 bed,vec3 water,vec3 white,float sheet,float wall){
 return mix(mix(bed,water,sheet),white,wall);
}
float filmShade(float cover,float height,vec2 slope,vec3 light,float visibility,float projected){
 float sunlit=visibility*smoothstep(.06,.24,light.y);
 float lee=max(0.,dot(slope,light.xz));
 float volume=smoothstep(.0,.006,height);
 // A steep neighbour cannot darken an open hole. Where the sand
 // already receives the shadow, only a raised stack adds shelter.
 float shade=cover*(.19+(.17+.26*lee)*volume);
 float shelter=volume*mix(.10,.25,smoothstep(.006,.020,height));
 return sunlit*mix(1.,shelter,projected)*min(.44,shade);
}
`

// From a point on the bed, trace the sunlight back through a locally
// horizontal interface. The water column shortens the horizontal offset
// by Snell's law. The portion above it follows the incident sun instead.
export const shoreRayGLSL = `
vec2 shoreRay(vec3 light,float column,float lift){
 float vertical=sqrt(1.333*1.333-dot(light.xz,light.xz));
 return light.xz*(max(column,0.)/vertical+lift/max(.16,light.y));
}
// A stretched thread can span a large area with very little air.
// Estimate its thickness from the top 32 mm used by filmPacking.
// A packed root or an aerated impact still supports the full shadow.
float shadowStack(float column,float air,float layers,float drawn,float fold){
 float bank=max(layers,fold*smoothstep(.012,.095,air));
 float bubbles=smoothstep(0.,.008,min(column,.032)*air);
 float stretch=smoothstep(.06,.58,drawn);
 return mix(bubbles*(1.-.92*stretch),1.,bank);
}
// Project only the air still exposed to sunlight. A fresh roller
// can renew the surface even when the old raft is fully submerged.
vec2 casterFilm(vec2 source,vec2 raft,vec2 stack,float layers,float column,float exposure,float fold){
 float air=source.x*max(exposure,rollerStrength(source.y));
 raft*=exposure;
 float packing=filmPacking(air,column,source.y,raft.x,raft.y,layers,threadPacking(stack.x,stack.y));
 float body=shadowStack(column,max(air,.34*raft.x),layers,stack.y,fold);
 return vec2(packing,body);
}
float shadowLift(float column,float lip,float packing,float fold,float body){
 // Trace the centre of extinction. The last single walls settle
 // close to the liquid even if the outline of the lip is still wide.
 float top=max(min(.58*column,.003+.013*packing+.013*fold),packedLift(column,lip));
 return .56*mix(min(top,.0012),top,body);
}
float filmTransmission(vec2 film,float body,float packing,float breaker,float wet,float lightY){
 // Both the wall and the rounded crown come from the moving film.
 // Fine edges admit more direct light than the high junctions.
 float wall=film.x*mix(.16+.24*film.y,1.,body);
 // Even one thin wall can fill a pixel. Keep most of its sunlight
 // until overlapping layers close the windows. The packed lip still
 // returns scattered light to the sand, even at maximum breaking.
 float screen=wall*mix(.08,.52,smoothstep(.42,.94,packing));
 float trapped=wall*breaker*(.08+.16*packing);
 float blocked=screen+(1.-screen)*trapped;
 return 1.-blocked*wet*smoothstep(.06,.24,lightY);
}
`

// A projected caustic texel can span an entire strand. Resolve its
// shadow at sand resolution, using the same atlas and drift as the skin.
export const shoreLightGLSL = `
uniform float foamAmount;
${beachPathsGLSL}
${filmBlendGLSL}
${filmShapeGLSL}
${faceAtlasGLSL}
${packedLiftGLSL}
${shoreRayGLSL}
// Read the local solver heights only where an advancing face can
// bury the film. Use the water mesh stencil without the offshore train.
vec2 casterSlope(vec2 p){
 const vec2 dx=vec2(${gradientStep},0.);
 const vec2 scale=vec2(65280.,255.)/(32768.*${2 * gradientStep});
 return vec2(dot(basin(p+dx).rg-basin(p-dx).rg,scale),
             dot(basin(p+dx.yx).rg-basin(p-dx.yx).rg,scale));
}
float shoreTransmission(vec3 bed,vec3 normal,float depth,float pixel,float tm){
 if(foamAmount<=0. || sun.y<=.06 || depth<-.025 || depth>=.42)return 1.;
 vec2 at=bed.xz+shoreRay(sun,depth,.006);
 float weight=poolMix(at)*(1.-channelMix(at));
 if(weight<=.0 || !sandy(at))return 1.;
 vec2 delta=at-cameraPosition.xz;
 float live=filmRange(delta);
 if(live<=0.)return 1.;
 vec4 cell=basin(at);
 // A down-sun grain may be just above water. Only a raised, wet
 // source can shade it. Approximate the caster bed by its tangent.
 float level=dot(cell.rg,vec2(65280.,255.))/32768.-1.;
 float rise=level-bed.y;
 float column=rise+dot(normal.xz,at-bed.xz)/max(.35,normal.y);
 if(column<=.0006)return 1.;
 vec2 raft=raftField(at).rg;
 // Filtering can still see a stretched neighbour at the last wet
 // cell. Release its shadow as the caustic projection takes over.
 vec4 face=column<${tailDepth}?beachFace(at)*(1.-smoothstep(.14,${tailDepth},column)):vec4(0.);
 face*=1.-smoothstep(25.,100.,dot(delta,delta));
 vec2 stack=face.ba;
 if(max(max(cell.b,raft.x),stack.x)<=0.)return 1.;
 float exposure=1.,drain=0.;
 // At the atlas edge the wave blends into the offshore solution.
 // Fade the local correction before a slope tap can cross into another tile.
 float local=smoothstep(.06,.5,weight);
 if(column>.014 && local>0.){
   vec2 pulse=surfMotion(at).xy;
   vec2 velocity=flowPair(beachUV(at,2.))/12800.;
   if(pulse.y>.012){
     vec2 slope=casterSlope(at);
     float front=local*advancingFace(column,slope,pulse);
     exposure=filmExposure(front,pulse.y,slope,velocity);
     stack.x*=floatingLip(exposure,pulse.y);
   }
   // At the very front inflow feeds the film. Farther back the
   // water shader releases the weak links with the local current.
   drain=local*smoothstep(.024,.036,column)*smoothstep(.09,.95,length(velocity));
 }
 float layers=lipLayers(stack.x,stack.y);
 float fold=smoothstep(.018,.84,cell.a);
 vec2 caster=casterFilm(cell.ba,raft,stack,layers,column,exposure,fold);
 float packing=caster.x,body=caster.y;
 if(packing<.003)return 1.;
 float lift=shadowLift(column,stack.x,packing,fold,body);
 lift+=.56*max(0.,face.g-face.r)*${255 * faceScale}*smoothstep(.001,.008,column);
 float wet=live*weight*min(1.,foamAmount)*smoothstep(0.,.006,rise+lift)
           *(1.-smoothstep(.14,.42,column))*(1.-smoothstep(.24,.42,depth));
 if(wet<=.0)return 1.;
 // Account for the measured water height before looking up fine detail.
 // The projected footprint broadens with travel through the water.
 vec2 p=bed.xz+shoreRay(sun,rise,lift);
 float rayWeight=sandy(p)?poolMix(p):0.;
 if(rayWeight<=.0)return 1.;
 // The projected ray can leave a saved foam patch while its bed point
 // is still inside. Fade the last strand rather than dropping its shadow.
 wet*=min(1.,rayWeight/max(.00001,weight));
 float spread=max(.0035+.065*column,pixel);
 vec2 film=vec2(packing);
 if(spread<.062){
   vec4 paths=beachPaths(p);
   float phase=abs(2.*fract(tm/${driftPeriod})-1.);
   float lod=log2(max(1.,spread*float(textureSize(grit,0).x)));
   float a=textureLod(grit,p-paths.xy,lod).a;
   float b=textureLod(grit,p-paths.zw,lod).a;
   float rank=drainageRank(a,b,phase,paths);
   // The projected footprint averages many tiny beads. Keep their
   // mean contribution on a spent thread, never the full old wall.
   float stretch=smoothstep(.06,.58,stack.y)*(1.-layers);
   float resolved=1.-smoothstep(.012,.062,spread);
   float survival=filmSurvival(packing,max(rollerStrength(cell.a),layers),stretch,drain,resolved,.5);
   // Converge to the same area average when the last gaps disappear.
   film=survival*mix(perforatedFilm(packing,rank,spread),film,smoothstep(.045,.062,spread));
 }
 return filmTransmission(film,body,packing,fold,wet,sun.y);
}
`
