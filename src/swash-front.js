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

// The advancing toe of a thin sheet on sand, below the scale of the
// breaking crest mesh. Return the extra surface slope, roll and contact.
export const swashFrontGLSL = `
vec4 swashFront(vec3 dx,vec3 dy,float depth,float column,vec2 velocity,float rise,float sand,float grain,float held,out float inflow){
 inflow=0.;
 if(depth>=.025 || column<=.0005 || sand<=.0)return vec4(0.);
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
 rush=max(rush,held*dot(dir,dir));
 // About 8 cm at a 15% depth gradient. Keep the width continuous
 // across mesh edges and fade when a pixel spans most of the roll.
 float span=${toeDepth}*(${narrowToe}+.44*grain);
 // Locate the tip at the visible sand. A near occluder in deeper
 // water cannot create a new edge from the view ray alone.
 float scale=sand*rush*smoothstep(.0005,.0018,column)*(1.-smoothstep(.012,.025,depth))
             *(1.-smoothstep(.21,.94,(abs(dx.z)+abs(dy.z))/span));
 // h = 6.75 H u²(1-u), H up to 4.5 mm. The steep face turns back
 // into the sheet at one third of the run. Its derivative tilts the
 // existing reflections and sun lobe without moving the wet boundary.
 float u=max(0.,1.-column/span);
 float roll=6.75*u*u*(1.-u);
 return scale*vec4(-dir*(.38*u*(3.*u-2.)),roll,u*u*u);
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

// Vertical speed following the film is d(eta)/dt + velocity · grad(eta).
// A wave lifting through returning foam buries its old pattern. A sheet
// travelling with the face, or draining away behind it, stays exposed.
float filmExposure(float face,float rise,vec2 slope,vec2 velocity){
 float lift=rise+dot(velocity,slope);
 return 1.-face*smoothstep(.012,.094,rise)*smoothstep(.01,.084,lift);
}

// A spent sheet keeps its air on thin walls. Let the walls narrow as
// the transported mass falls, instead of fading the whole surface grey.
// Return the share of the old film to redistribute and the strand mask.
vec2 backwashWeb(float air,float downhill,float rise,float depth,vec3 lace){
 float retreat=max(smoothstep(.001,.026,downhill),smoothstep(.003,.057,-rise));
 float supply=smoothstep(.012,.092,air);
 float shallow=smoothstep(.003,.013,depth)*(1.-smoothstep(.11,.26,depth));
 // Behind the lip a thin sheet can climb a sloping beach even while
 // the surface is rising. Resolve the web now, before flow reversal.
 float runup=smoothstep(.002,.031,-downhill)*(1.-smoothstep(.05,.125,depth));
 float swept=supply*shallow*max((.42+.58*retreat)*(1.-smoothstep(.012,.094,rise)),
                               .87*runup*(1.-smoothstep(.045,.115,rise)));
 // The broad network sets the open spans. Let smaller branches fork
 // from its shoulders, leaving the centres clear through both drifts.
 // The same concentration in half as much water leaves less air per
 // square metre. As it drains, open the large windows first and retain
 // the small forks at their junctions.
 float load=smoothstep(.0007,.012,air*min(depth,.047));
 float drain=max(retreat,runup)*(1.-load);
 float trunk=.8*lace.x+.14*lace.y+.06*lace.z;
 float branch=lace.y*(.50+.50*lace.z)*smoothstep(.12,.42,lace.x);
 float thinning=.09*drain*(1.-smoothstep(.30,.72,trunk));
 float walls=smoothstep(.52,.71,max(trunk-thinning,.94*branch)+.09*load);
 return vec2(swept,walls);
}

// Two staggered drifts keep the cells moving through a reset.
vec2 driftingBeads(vec2 p,vec2 travel,float phase,float clock,float pixelWidth){
 float u=fract(phase),v=fract(u+.5);
 return mix(swashBead(p-travel*(u-.5),clock,pixelWidth),
            swashBead(p-travel*(v-.5)+vec2(.34,.7),clock,pixelWidth),abs(2.*u-1.));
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

// At the top the rate of rise is near zero. Isolate that short interval
// on the incoming side, before a crest is steep enough to pitch forward.
// Elevation relative to water depth lets taller waves spill farther out.
float crestAir(vec2 pulse,float depth,float clump,float beads){
 float build=smoothstep(.035,.09,pulse.x)*smoothstep(.19,.35,pulse.x/max(.05,depth));
 build*=smoothstep(.04,.11,depth)*(1.-smoothstep(.8,1.38,depth));
 // The higher the set, the more abruptly its vertical speed changes.
 // Broaden the trailing shoulder in speed space and fray its outline
 // to keep the rear edge from drawing a straight line along the crest.
 float tall=smoothstep(.14,.44,pulse.x);
 float rise=pulse.y+(.084+.17*tall)*(clump-.5)+.092*tall*(beads-.5);
 float top=smoothstep(-.08-.19*tall,.04,rise)*(1.-smoothstep(.14,.27+.18*clump,rise));
 float patches=smoothstep(.20,.65,.65*clump+.35*beads);
 return build*top*patches*(.56+.44*beads);
}
// The advancing face can meet a returning sheet well before the dry line.
// Follow the rising roller through its background height, leading it by
// 14 ms. Local basins replace that pulse with solved surface and current.
// Return signed distance in metres (positive behind the front) and activity.
vec2 breakerFoot(vec2 pulse,vec2 gradient,vec2 velocity,float basinWeight,float depth){
 float grade=length(gradient);
 float forward=-dot(velocity,gradient)/max(.04,grade);
 float drive=max(smoothstep(.065,.21,pulse.y),basinWeight*smoothstep(.12,.53,forward));
 drive*=smoothstep(.035,.115,grade)*smoothstep(.006,.023,depth)*(1.-smoothstep(.31,.68,depth));
 float front=pulse.x+.014*pulse.y+basinWeight*(depth-.024);
 return vec2(front/max(.055,grade+.095*basinWeight),drive);
}
// A rising face only whitens where it entrains air. Keep most of the
// bubbles on the spilling side and conserve coverage as pixels widen.
float rollerAir(float offset,float agitation,float clump,float beads,float pixel){
 float spill=smoothstep(.065,.65,agitation);
 float patches=smoothstep(.54-.18*spill,.77,.68*clump+.32*beads);
 float width=.027+.056*clump+.022*spill;
 float blur=min(.05,.64*pixel);
 float d=offset-.036-.056*clump;
 float radius=width*(1.+.53*smoothstep(-.02,.04,d));
 float plume=1.-smoothstep(.0,radius+blur,abs(d));
 return spill*patches*plume*radius/(radius+blur);
}
`
