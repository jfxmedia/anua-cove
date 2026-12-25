import { beachPathsGLSL, driftPeriod, tailDepth } from './foam-drift.js'
import { filmBlendGLSL } from './foam-relief.js'
import { faceAtlasGLSL, filmShapeGLSL, packedLiftGLSL } from './swash-front.js'
import { faceScale } from './swash-roller.js'

// Short-range extinction just below the surface. The slope points
// toward taller foam. Only the lee side gets the extra shelter. The
// projected beach shadow already handles most of the direct bed light.
export const filmShadeGLSL = `
float filmShade(float cover,float height,vec2 slope,vec3 light,float visibility,float projected){
 float sunlit=visibility*smoothstep(.06,.24,light.y);
 float lee=max(0.,dot(slope,light.xz));
 float volume=smoothstep(.0,.006,height);
 float shade=cover*(.19+.17*volume)+.26*lee*volume;
 return sunlit*mix(1.,.60,projected)*min(.44,shade);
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
float filmTransmission(float wall,float packing,float breaker,float wet,float lightY){
 // The wall intercepts direct light. A little scattered light still
 // gets through a packed roller. The sky term is handled independently.
 float screen=wall*(.54+.18*packing);
 float trapped=breaker*(.12+.22*packing);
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
float shoreTransmission(vec3 bed,vec3 normal,float depth,float pixel,float tm){
 if(foamAmount<=0. || sun.y<=.06 || depth<-.025 || depth>=.42)return 1.;
 vec2 at=bed.xz+shoreRay(sun,depth,.006);
 float weight=poolMix(at)*(1.-channelMix(at));
 if(weight<=.0 || !sandy(at))return 1.;
 vec4 cell=basin(at);
 // A down-sun grain may be just above water. Only a raised, wet
 // source can shade it. Approximate the caster bed by its tangent.
 float level=dot(cell.rg,vec2(65280.,255.))/32768.-1.;
 float rise=level-bed.y;
 float column=rise+dot(normal.xz,at-bed.xz)/max(.35,normal.y);
 if(column<=.0006)return 1.;
 vec2 raft=raftField(at).rg;
 vec4 face=column<${tailDepth}?beachFace(at):vec4(0.);
 vec2 stack=face.ba;
 float packing=filmPacking(cell.b,column,cell.a,raft.x,raft.y,
                           lipLayers(stack.x,stack.y),threadPacking(stack.x,stack.y));
 if(packing<.003)return 1.;
 float fold=smoothstep(.018,.84,cell.a);
 // The caster spans the whole column of froth. Trace its centre of
 // extinction rather than projecting every wall from the very top.
 float lift=.56*max(min(.58*column,.003+.013*packing+.013*fold),packedLift(column,stack.x));
 lift+=.56*max(0.,face.g-face.r)*${255 * faceScale}*smoothstep(.001,.008,column);
 float wet=weight*min(1.,foamAmount)*smoothstep(0.,.006,rise+lift)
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
 float wall=packing;
 if(spread<.062){
   vec4 paths=beachPaths(p);
   float phase=abs(2.*fract(tm/${driftPeriod})-1.);
   float lod=log2(max(1.,spread*float(textureSize(grit,0).x)));
   float a=textureLod(grit,p-paths.xy,lod).a;
   float b=textureLod(grit,p-paths.zw,lod).a;
   float rank=drainageRank(a,b,phase,paths);
   wall=perforatedFilm(packing,rank,spread).x;
 }
 return filmTransmission(wall,packing,fold,wet,sun.y);
}
`
