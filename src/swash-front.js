import { smooth } from './coast.js'

export const beadGLSL = `
vec3 bubbleSeed(vec2 cell){
 vec3 seed=fract(floor(cell).xyx*vec3(.1031,.103,.0973));
 seed+=dot(seed,seed.yzx+33.33);
 return fract((seed.xxy+seed.yzz)*seed.zyx);
}
// Only the larger bubbles resolve into rims and clear centres. Slowly
// drain each one on its own clock, fading before its age wraps.
vec2 swashBead(vec2 p,float time,float pixelWidth){
 vec2 cell=p*44.;
 cell.x+=.47*cell.y;
 vec3 seed=bubbleSeed(cell);
 float radius=.074+.243*seed.y*seed.y;
 vec2 d=fract(cell)-.5-(seed.xz-.5)*(.76-1.7*radius);
 d.x-=.47*d.y;
 float age=fract(time*(1.1+2.2*seed.x)+seed.z);
 float dist=length(d)-radius*smoothstep(.0,.21,age);
 float blur=max(.026,22.*pixelWidth);
 float rim=1.-smoothstep(.012,.048+blur,abs(dist));
 float core=1.-smoothstep(-blur,.0,dist);
 return vec2(rim,core)*smoothstep(.0,.14,age)*(1.-smoothstep(.79,.98,age));
}
`

// Water column at the toe. A stranded rim must fit inside even the
// narrow side of this roll as the grain pattern crosses it.
export const toeDepth = 0.012
export const narrowToe = 0.78

// Red and green hold the two signs of the crest correction. Blue is
// the moving stack of bubbles, alpha its stretched fraction.
export const faceAtlasGLSL = `
vec4 beachFace(vec2 p){
 vec2 dims=vec2(textureSize(poolMap,0));
 float ppm=basinScale(dims);
 vec2 at=dims-vec2(pathWidth,sandSize.y*ppm);
 at+=inWindow(p)?(p-surfOrigin-vec2(0.,windowSize.y))*8.:(p+sandOffset)*ppm;
 return textureLod(poolMap,at/dims,0.);
}
`

// The bubbles ride above the liquid. Use a quarter ellipse from the
// wet contact to the crown, a flat tangent there and a long shoulder.
// The seat of each resolved bubble follows the same section as the mesh.
export function lipLift(depth, air, rise, lip) {
  const nose = 1 - Math.min(1, Math.max(0, (depth - 0.0005) / 0.008))
  const arc = Math.sqrt(1 - nose * nose)
  const advancing = smooth(0.006, 0.068, rise) * smooth(0.025, 0.19, air)
  // A single crest with a horizontal tangent where the circular nose
  // meets the falling shoulder. The same roll seats bubbles and shadows.
  const crown = 1 - smooth(0.0085, 0.02, depth)
  const fresh = advancing * (0.018 + 0.010 * crown) * (1 - smooth(0.02, 0.052, depth))
  const stack = (0.028 + 0.004 * crown) * arc * (1 - smooth(0.02, 0.066, depth))
  return Math.max(arc * fresh, stack * smooth(0.045, 0.57, lip))
}

export const packedLiftGLSL = `
float lipArc(float depth){
 float nose=1.-clamp((depth-.0005)/.008,0.,1.);
 return sqrt(1.-nose*nose);
}
float lipCrown(float depth){
 return 1.-smoothstep(.0085,.02,depth);
}
float packedLift(float depth,float lip){
 float stack=(.028+.004*lipCrown(depth))*lipArc(depth)*(1.-smoothstep(.02,.066,depth));
 return stack*smoothstep(.045,.57,lip);
}
`

// A rising toe and the cluster it leaves behind are the same surface.
// Cap centres in breaking-front.js use the same optical lift in metres.
export const lipLiftGLSL = `
${packedLiftGLSL}
float lipLift(float depth,float air,float rise,float lip){
 float advancing=smoothstep(.006,.068,rise)*smoothstep(.025,.19,air);
 float shoulder=(.018+.010*lipCrown(depth))*(1.-smoothstep(.02,.052,depth));
 return max(lipArc(depth)*advancing*shoulder,packedLift(depth,lip));
}
`

export const filmShapeGLSL = `
// The projected shadow ends with the local transported film.
float filmRange(vec2 delta){
 return 1.-smoothstep(10.,16.,length(delta));
}
// The visible foam and the shadow ray must agree on which side of
// the advancing face carries the old film.
float advancingFace(float depth,vec2 slope,vec2 pulse){
 return smoothstep(.014,.062,depth)*(1.-smoothstep(.84,1.38,depth))*
        smoothstep(.019,.081,length(slope))*
        max(smoothstep(.02,.16,pulse.y),smoothstep(.026,.092,pulse.x)*smoothstep(-.18,.0,pulse.y));
}
// Vertical speed following the film is d(eta)/dt + velocity · grad(eta).
// A wave lifting through returning foam buries its old pattern. A sheet
// travelling with the face, or draining away behind it, stays exposed.
float filmExposure(float face,float rise,vec2 slope,vec2 velocity){
 float lift=rise+dot(velocity,slope);
 return 1.-face*smoothstep(.012,.094,rise)*smoothstep(.01,.084,lift);
}

float floatingLip(float exposure,float rise){
 return max(exposure,1.-smoothstep(.16,.35,rise));
}
// A new roller can still bring air to the surface over a buried raft.
float rollerStrength(float impact){
 return smoothstep(.11,.54,impact);
}
float filmSurvival(float air,float fold,float stretched,float drain,float resolved,float beads){
 float release=drain*(1.-smoothstep(.08,.51,air));
 float spent=max(1.-smoothstep(.035,.21,air),max(stretched,release)*(1.-fold))*resolved;
 return 1.-spent*(1.-beads)*.92;
}
// Preserve the dense root of a stretched patch. Its thinner shoulders
// open first. The sand shadow follows the same order of breakup.
float lipLayers(float lip,float drawn){
 // Open the neck before the root. Interpolation across a single
 // stretched cell must not turn both banks into one solid white patch.
 float pull=smoothstep(.06,.58,drawn);
 float core=smoothstep(.026,.30+.36*pull,lip);
 return core*(1.-.91*pull*(1.-smoothstep(.23,.62,lip)));
}
// A loose tail thins towards its tip. Reserve the broad, continuous
// cover for a substantial amount of stretched foam.
float threadPacking(float lip,float drawn){
 float thread=lip*drawn;
 return .69*thread/(.007+thread);
}
// Convert the local air column to coverage before sampling the web.
// Use the same rule on an incoming sheet and in backwash. Only air in
// the top few cm can support surface froth. A fresh roller can pack it
// much more tightly than the same volume dispersed over draining sand.
float filmPacking(float air,float depth,float impact,float raft,float fresh,float layers,float threads){
 float wet=smoothstep(.0006,.005,depth);
 float supply=max(air,raft*.34)*(.38+.62*smoothstep(.0,.032,depth));
 // A stretched patch rides over the deeper return channel. Several
 // layers bridge its centre. Small openings part the thinner ends.
 float sheet=.87*supply/(.23+supply)*smoothstep(.004,.057,supply);
 float channel=smoothstep(.036,.085,depth);
 float carried=max(sheet,threads);
 float support=smoothstep(.16,.62,threads)*channel;
 carried+=support*(1.-carried)*(.53+.47*sheet);
 // The pressure pulse can precede the aerated water. It can pack a
 // real roller tightly, but cannot put a fringe on a clear wave.
 float breaking=max(rollerStrength(impact),.74*fresh)*smoothstep(.012,.095,supply);
 return wet*mix(mix(carried,.99,breaking),.995,layers);
}
// Alpha in the one-metre tile ranks the order in which the holes close.
// The distribution is approximately normal. Blur the threshold with
// pixel size, then approach area coverage as even large gaps disappear.
// Return optical coverage and rounded height across each remaining wall.
vec2 perforatedFilm(float load,float rank,float pixel){
 float edge=(load-.5)*(2.46+2.9*(load-.5)*(load-.5));
 float h=rank+edge;
 float blur=.20+min(1.15,34.*pixel);
 float wall=smoothstep(-blur,blur,h)*smoothstep(.0,.12,load);
 float crown=smoothstep(-blur,.98+blur,h);
 // Stacked bubbles scatter behind a top-layer opening. As the stack
 // drains the same ranked walls emerge in both the film and its shadow.
 float stack=smoothstep(.86,.98,load);
 wall=mix(wall,1.,stack);
 crown=mix(crown,.79+.21*crown,stack);
 float resolve=1.-smoothstep(.012,.062,pixel);
 // A single thinning layer transmits light even at the centre of a
 // surviving wall. Its shadow and relief fade with the same supply.
 float scatter=mix(.44,1.,smoothstep(.04,.45,load));
 return scatter*vec2(mix(load,wall,resolve),mix(load,crown,resolve)*wall);
}
`

// The advancing toe of a thin sheet on sand, below the scale of the
// breaking crest mesh. Return the extra surface slope, roll and contact.
export const swashFrontGLSL = `
// For a curved shore, interpolate the depth and half the displacement
// along each vertex's slope. This reproduces a quadratic bed exactly
// with exact slopes. Limit the correction where the solver changes grade.
// Use the real scene gap separately so a rock face still cuts the water.
float bankDepth(vec2 profile,vec2 offset,vec2 slope){
 float curve=.5*(dot(offset,slope)-profile.y);
 return profile.x+clamp(curve,-.006,.006);
}
float bankCoverage(vec2 profile,vec2 offset,vec2 slope,float gap,float submerged,float threads){
 if(profile.x>=.04 && gap>=.008)return 1.;
 float depth=bankDepth(profile,offset,slope);
 // Spread the join over about five centimetres of sloping ground.
 // Cap both flat sand and steep banks, in metres of vertical depth.
 float width=max(.007+.016*(1.-threads),min(.032,.05*length(slope)));
 // The sand and water grids have different diagonals. Taper the last
 // reflected highlight over both estimates of the crossing. Where deep
 // water meets a vertical face, keep the narrow contact instead.
 float contactWidth=mix(width,.008,smoothstep(.02,.04,profile.x));
 // Some outer tiles span an entire inlet. A much deeper visible bed
 // takes precedence over a dry interpolated vertex. Keep the near-bank
 // correction in the first two centimetres and the solid cut everywhere.
 float wet=max(smoothstep(.0005,width,depth),smoothstep(.02,.06,submerged));
 return wet*smoothstep(.0,contactWidth,gap);
}

vec4 swashFront(vec3 dx,vec3 dy,float depth,float column,vec2 velocity,float rise,float sand,float grain,float held,float lip,out float inflow){
 inflow=0.;
 if(depth>=.036 || column<=.0005 || sand<=.0)return vec4(0.);
 // Invert the screen-space derivatives of (world X,Z,bed depth). Point
 // toward thinner water regardless of camera yaw or framebuffer Y sign.
 vec3 axis=cross(dx,dy);
 vec2 outward=axis.xy*sign(axis.z);
 float magnitude=length(outward);
 vec2 dir=outward/max(magnitude,max(.025*abs(axis.z),1.e-12));
 float forward=dot(velocity,dir);
 float rush=smoothstep(.10,.41,forward);
 // The coarser outer shore attenuates current at the wet/dry boundary.
 // Estimate the contour speed from dh/dt divided by the depth gradient.
 // The sandy beach solver supplies its measured rise alongside the current.
 float speed=rise*abs(axis.z)/max(magnitude,max(.07*abs(axis.z),1.e-12));
 float arriving=smoothstep(.012,.036,rise)*smoothstep(.11,.48,speed);
 rush=max(rush,arriving*dot(dir,dir)*smoothstep(-.11,.0,forward));
 // Depth goes to zero at the tip. Estimate the feeding column 6 cm
 // into the sheet and its discharge per metre of advancing front.
 float feed=min(.05,column+.06*magnitude/max(abs(axis.z),1.e-12));
 float advance=max(forward,clamp(speed,0.,1.1)*smoothstep(-.08,.0,forward));
 inflow=smoothstep(.0003,.008,feed*advance)*smoothstep(.025,.12,advance);
 // The foam at the furthest reach survives zero forward speed.
 float stack=smoothstep(.05,.45,lip);
 rush=max(rush,max(held,stack)*dot(dir,dir));
 // The contact footprint stays narrow at rest. Discharge broadens
 // the approaching shoulder, leaving room for a rounded outer face.
 float support=max(stack,inflow);
 float span=${toeDepth}*(${narrowToe}+.44*grain)*(1.+1.12*support);
 float scale=sand*rush*smoothstep(.0005,.0018,column)*
             (1.-smoothstep(.012,.025+.011*support,depth))*
             (1.-smoothstep(.21,.94,(abs(dx.z)+abs(dy.z))/span));
 // A circular nose meets the crown tangentially, then eases into
 // the sheet. Bound the slope near the sand for stable reflections.
 float run=column/span;
 float nose=max(0.,1.-3.*run);
 float arc=sqrt(max(.0,1.-nose*nose));
 float back=clamp(1.5*run-.5,0.,1.);
 float roll=arc*(1.-back*back*(3.-2.*back));
 float tilt=-.58*nose/max(.54,arc)+1.3*back*(1.-back);
 return scale*vec4(dir*tilt,roll,nose);
}

// A falling level alone could be infiltration. Require flow towards
// deeper water and a surviving air tracer before releasing the wet lip.
// Work in the local depth frame so this also follows a curved beach.
float returnPull(vec2 velocity,vec2 depthSlope,float rise,float column,float air){
 float seaward=dot(velocity,depthSlope);
 float pull=smoothstep(.00045,.005,seaward)*smoothstep(.0007,.009,-rise);
 float sheet=smoothstep(.0008,.004,column)*(1.-smoothstep(.011,.024,column));
 return pull*sheet*smoothstep(.004,.027,air);
}

// Pile air up against the contact point. At the back of the roll only
// the denser, aerated lobes carry any of the new foam with them.
float swashFoam(vec2 front,float patchiness,float lace,float air){
 float tuft=smoothstep(.36,.62,patchiness+.054*air);
 float breadth=.10+.18*tuft+.15*air+.11*lace;
 float ridge=min(1.,(2.38+.62*lace)*front.y+breadth*front.x);
 return ridge*(.25+.59*tuft+.16*air)*(.52+.48*lace);
}

${beadGLSL}

${filmShapeGLSL}

// Keep one copy of the procedural bead calculation for both backtraces.
// Only a partial beach weight needs the transported pair and the drifting
// pair. Each keeps its own clock and the original order of interpolation.
vec2 filmBeads(vec2 p,vec2 travel,float rate,float clock,float pixel,vec4 paths,float phase,float beach){
 vec2 result=vec2(0.);
 for(int tap=0;tap<2;tap++){
   vec2 a,b;
   float ratio=phase;
   if(beach<=0. || tap>0){
     // Stagger the drifts so each trace resets while hidden.
     float u=fract(rate),v=fract(u+.5);
     a=p-travel*(u-.5);
     b=p-travel*(v-.5)+vec2(.34,.7);
     ratio=abs(2.*u-1.);
   }else{
     a=p-paths.xy;
     b=p-paths.zw;
   }
   vec2 first=vec2(0.),pair=vec2(0.);
   for(int side=0;side<2;side++){
     vec2 r=swashBead(side==0?a:b,clock,pixel);
     if(side==0)first=r;
     else pair=mix(first,r,ratio);
   }
   if(tap==1)return mix(pair,result,beach);
   result=pair;
   if(beach<=0. || beach>=1.)break;
 }
 return result;
}

// Estimate distance to the bank from the local bed slope, or use the
// intersecting solid at a scanned wall. Shallow flat water alone cannot
// seed bubbles. A passing surge strips air a little farther from the edge.
float poolMargin(float depth,float grade,float thickness,float obstacle,float stir){
 float width=.046+.063*stir;
 float bank=(1.-smoothstep(.012,width,depth/max(.025,grade)))*
            smoothstep(.012,.062,grade)*(1.-smoothstep(.009,.026,depth));
 float wall=obstacle*(1.-smoothstep(.009,width,thickness));
 return max(bank,wall)*smoothstep(.0006,.0029,thickness);
}
`
