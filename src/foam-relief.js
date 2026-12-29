// The foam patch repeats every 20 cm. Only the flow offsets move it, so
// an arrested patch has the same orientation and scale on sand and water.
export const bubblePatchGLSL = `
const mat2 bubbleTurn=mat2(.91,.41,-.41,.91);
vec2 bubbleUV(vec2 p){
 return bubbleTurn*(p+.008*sin(mat2(11.,-7.,9.,13.)*p))*5.;
}
vec2 domeSlope(vec4 bead){
 return transpose(bubbleTurn)*(bead.rg*2.-1.);
}
// The two transported angles wrap once per tile. Recover their
// gradient in metres on the water plane, independent of camera tilt.
// Twice the determinant over squared length is 1 for round bubbles,
// 0 for collapsed coordinates and negative for a folded patch.
float capCoherence(vec2 dx,vec2 dy,vec2 du,vec2 dv){
 du-=floor(du+.5);
 dv-=floor(dv+.5);
 vec2 x=du*dy.y-dv*dx.y;
 vec2 z=dv*dx.x-du*dy.x;
 float roundness=2.*(x.x*z.y-x.y*z.x)/max(1.e-24,dot(x,x)+dot(z,z));
 return smoothstep(.45,.88,roundness);
}
// Intersect the view ray with the baked parabolic cap in radius units.
// For u = offset / radius, h / radius = (1 - dot(u,u)) / 2.
// Solve for the new height along the ray and move the slope with it.
// Limit the slant near the horizon and leave unresolved films alone.
vec4 viewedBubble(vec4 bead,vec3 view,float relief){
 vec2 u=bead.rg*2.-1.;
 float profile=max(0.,1.-dot(u,u));
 float resolved=smoothstep(.024,.21,bead.b)*smoothstep(.16,.36,bead.a)*smoothstep(.0,.22,profile);
 vec2 ray=bubbleTurn*view.xz*(relief*resolved/max(.68,view.y));
 float b=1.+dot(u,ray);
 float ratio=2./max(.25,b+sqrt(b*b+dot(ray,ray)*profile));
 bead.rg+=.25*profile*ratio*ray;
 bead.b*=ratio;
 return bead;
}
// Thin transparent films rise above the white junctions. A second
// bubble behind a sloping wall scatters more than a gap between caps.
float bubbleWall(vec4 bead){
 float h=.007*bead.b;
 float wall=1.-.94*smoothstep(.000025,.0011,h);
 return mix(.37,wall,smoothstep(.15,.31,bead.a));
}
// A reflected highlight screens the view through a clear cap only
// where the sun is visible. Return wall coverage and the open fraction
// of the window, leaving the actual reflected light to the sun term.
vec2 capScreen(float wall,float survive,float glint,float sunlit){
 float flash=glint*sunlit;
 return vec2(survive*max(.055+.945*wall,.78*flash),1.-.84*flash);
}
// Averaging light across a packed group keeps a coherent white crown,
// while a loose edge still resolves each dome, window and glint.
vec2 stackedCaps(vec2 caps,vec2 backing){
 return mix(caps,vec2(1.),backing);
}
// Height is half the radius at the summit. Fade the clear centre
// when the dome spans fewer than a few pixels, keeping the brighter
// shared wall outside it. One sampled dome drives both film layers.
vec2 bubbleSection(vec4 bead,float pixel){
 float h=.007*bead.b;
 float window=smoothstep(.00018+.43*pixel,.00055+1.03*pixel,h);
 float rim=smoothstep(.14,.39,bead.a)*smoothstep(.08,.46,length(domeSlope(bead)));
 return vec2(window,rim*(1.-window));
}
// Light passing through a cap meets more bubbles in a packed foam
// bank. Only close the cap itself. The drainage field still decides
// where the whole layer ends and water shows through the wider gaps.
float foamBacking(float packing,float roll,float covered){
 return smoothstep(.16,.56,max(packing,roll))*smoothstep(.12,.74,covered);
}
// A small group of larger bubbles can sit on top of a white bank.
// Vary the group envelope with the moving foam, never its UV scale.
// As the wall thins, the fine cells are the last ones to remain.
float bubbleGroup(float backing,float covered,float clump){
 return smoothstep(.24,.78,covered)*smoothstep(.12,.76,backing)
       *(.24+.76*smoothstep(.24,.68,clump));
}
// Use the slope and highlight that already light the bubble wall.
// Only a stack of foam can shade the inside without exposing the bed.
float capShoulder(float height,float side,float nearSide,float glint,float pixel,float backing,float group){
 float rise=.007*height;
 float visible=smoothstep(.00015+.20*pixel,.00062+.58*pixel,rise);
 float arc=clamp(.55*side-.56*nearSide+.86*glint-.09,-.33,.66);
 float large=smoothstep(.00084+.42*pixel,.0021+.70*pixel,rise);
 return 1.+(.3+.7*backing)*visible*arc-.52*group*large*(1.-glint);
}
// The crest draws over the moving sheet. In the solved swash these
// are the same bubbles. Solve rim + (1 - rim) * base = max(rim, wall)
// so overlap cannot fill the opening or darken the contact twice.
vec2 capOpacity(float wall,float rim,float sharedFilm,float windowCover){
 float scatter=1.-.88*windowCover;
 wall*=scatter;
 rim*=scatter;
 float base=max(0.,wall-rim)/max(.00001,1.-rim);
 return vec2(mix(wall,base,sharedFilm),rim);
}
// Let a loose sheet open between strands while leaving the stacked
// lip and fresh wake intact. Only exposed air can pile against a rock.
// Return visible coverage and the compressed fraction used for relief.
vec2 currentFoam(float foam,float amount,float air,float reach,float network,float motion,
                 float occupied,float pile,float filmCover,float filmWeight){
 float supplied=reach*smoothstep(.025,.26,air);
 float weight=.72*supplied*motion*(1.-occupied);
 float web=max(foam*(.30+.70*network),amount*network);
 // Resolve the current first. Where the transported film takes over,
 // its openings and raised walls must agree with its shadow. Only
 // real pressure against a wet ledge can bridge the film afterwards.
 float coverage=mix(mix(foam,web,weight),amount*filmCover,filmWeight);
 float held=supplied*pile;
 return vec2(max(coverage,amount*held),held);
}
// Compare cap radius to the capillary length of water (~2.7 mm).
// The baked height is radius * profile / 2, in units of 7 mm. Compare
// in height space so nearly vertical walls cannot divide by zero.
// Broad caps lose support sooner than fine beads in a wet hollow.
float capDrain(vec4 bead,float film,float pinning){
 vec2 u=bead.rg*2.-1.;
 float profile=max(.16,1.-dot(u,u));
 float broad=smoothstep(.12*profile,.32*profile,bead.b);
 float loss=1.-smoothstep(.065,.62,film);
 return loss*(.71+.29*broad)*(1.-.62*pinning);
}
// A stopped bead follows the air left at this point. The travelling
// film can pass over it without making its wall blink on and off.
vec2 heldPocket(vec4 bead,float supply,float pinning,float lod){
 float loss=.24*capDrain(bead,supply,pinning);
 float held=smoothstep(.37,.67,bead.a+.41*min(1.,supply)-loss);
 // Stagger the last rupture by the baked cap's persistence and size.
 // Filtering mixes short-lived gaps into surviving rims. Compensate
 // for the measured fall in wall persistence per mip of shore-bubbles.
 // The clamp keeps the entire transition inside the coarse .002–.052.
 float centre=.555+.05*pinning-lod*(.026+.006*pinning);
 float offset=clamp(.15*(bead.a-loss-centre),-.015,.015);
 float intact=smoothstep(.017,.037,supply+offset);
 return (held*intact)*vec2(.91*bubbleWall(bead),.37);
}
`

// Two overlapping backtraces exchange while one of them restarts.
// Identical paths have full covariance, so their blend needs no contrast
// boost. Separation is measured in repeats of the sampled foam pattern.
export const filmBlendGLSL = `
float filmGain(float phase,vec2 separation){
 float apart=smoothstep(.000004,.0036,dot(separation,separation));
 return inversesqrt(1.-2.*phase*(1.-phase)*apart);
}
// Sand and water see the same openings, even when the camera moves.
// Keep the fine colour variation independent of the shared wall shape.
// Drainage rank uses the broad alpha field of a repeating metre tile.
// Its measured covariance falls off more slowly than the fine RGB detail.
// Wrap the separation before estimating correlation: after a full repeat
// both charts sample identical ranks rather than independent noise.
float rankGain(float phase,vec2 separation){
 vec2 d=fract(separation+.5)-.5;
 float d2=dot(d,d);
 float apart=d2/(d2+.00195);
 return inversesqrt(1.-2.*phase*(1.-phase)*apart);
}
float drainageRank(float a,float b,float clock,vec4 paths){
 float weight=smoothstep(0.,1.,clock);
 return (mix(a,b,weight)-.5)*5.65*rankGain(weight,paths.xy-paths.zw);
}
// A high alpha means a persistent cap. Let each cap drain before deciding
// which surface is exposed. Only soften the tie between similar heights.
vec4 exposedCap(vec4 a,vec4 b,float phase,float supply){
 vec2 live=smoothstep(vec2(.14),vec2(.54),vec2(a.a,b.a)+supply);
 vec2 h=vec2(1.-phase,phase)*(.002+live*(.035+vec2(a.b,b.b)));
 float pick=smoothstep(.32,.68,h.y/(h.x+h.y));
 return mix(a,b,pick);
}
// Mean surface and fringe opacity over the 512² bubble patch, before
// glints. Fit the wall response after the survival threshold: applying
// it to the mean height instead fills the clear holes at coarse mips.
vec2 meanFilm(float support,float overlap){
 float wet=smoothstep(-.56,.33,support);
 return vec2(.029,.014)+wet*vec2(.638,.797)+overlap*(.085+.396*wet)*vec2(1.,1.2);
}
`

// The falling web can turn through vertical. Transform its height
// gradient from material coordinates into the plane of the actual fold.
// Return the fraction of scattering retained, diffuse light and glint.
export const sheetReliefGLSL = bubblePatchGLSL + `
vec3 sheetRelief(vec3 point,vec2 uv,float air,bool visible,float sunlit){
 vec3 dx=dFdx(point),dy=dFdy(point);
 vec2 du=dFdx(uv),dv=dFdy(uv);
 float pixel=max(.46*max(length(du),length(dv)),sqrt(abs(du.x*dv.y-du.y*dv.x)));
 float near=1.-smoothstep(.0025,.009,pixel);
 float h=.0025*air*air;
 vec2 dh=vec2(dFdx(h),dFdy(h));
 vec3 neutral=vec3(1.,1.,0.);
 // The quad needs its derivatives before clipped neighbours drop out.
 if(!visible || near*air<.003)return neutral;
 vec4 bead=bubbleAt(bubbleUV(uv),bubbleLod(pixel));
 vec3 n=cross(dx,dy);
 n/=max(length(n),1.e-12);
 vec3 view=normalize(cameraPosition-point);
 if(dot(n,view)<0.)n=-n;
 vec3 a=cross(dy,n),b=cross(n,dx);
 float det=dot(dx,a);
 float inv=sign(det)/max(abs(det),1.e-10);
 // Resolve the sight line in the tumbling material, even when vertical.
 vec2 across=(du*dot(view,a)+dv*dot(view,b))*inv;
 bead=viewedBubble(bead,vec3(across.x,dot(n,view),across.y),near*air);
 vec2 tilt=domeSlope(bead)*(.42+.58*air);
 dh-=vec2(dot(tilt,du),dot(tilt,dv));
 vec3 slope=(a*dh.x+b*dh.y)*inv;
 vec3 cap=normalize(n-slope);
 float glint=pow(max(.0,dot(reflect(-view,cap),sun)),24.);
 float wall=bubbleWall(bead);
 float joined=smoothstep(.15,.51,bead.a+.22*air);
 float scatter=max((.12+.83*wall+.15*air)*(.26+.74*joined),.82*glint*sunlit);
 float light=mix(.86+.14*wall,.58+.52*max(.0,dot(cap,sun))+.17*wall,sunlit);
 return mix(neutral,vec3(min(1.,scatter),light,glint),near);
}
`
