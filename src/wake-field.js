import { shoreLookupGLSL } from './shore-pages.js'

// Right of the shore texture, two square tiles share the existing ping-pong
// passes. Upper tile holds horizontal momentum, entrained air and agitation.
// Lower tile uses the shore's fixed point pair of surface displacements.
export const wakeSolve = `
${shoreLookupGLSL}
uniform sampler2D wakeInput;
uniform highp sampler2DArray currents;
uniform vec4 wakeRegion; // lower world corner, tile width in texels, active
uniform ivec2 scroll;
const vec4 still=vec4(128./255.,128./255.,0.,0.);
bool outside(ivec2 i,int n){
 return any(lessThan(i,ivec2(1)))||any(greaterThanEqual(i,ivec2(n-1)));
}
vec4 localWater(ivec2 tile,int width){
 int n=int(wakeRegion.z);
 bool upper=tile.y>=n;
 if(upper)tile.y-=n;
 vec4 dry=upper?still:vec4(0.);
 if(wakeRegion.w==0.||firstStep||outside(tile,n))return dry;
 float cells=float(n)*.125;
 vec2 p=wakeRegion.xy+(vec2(tile)+.5)/cells;
 // The creek chart supplies both depth and current. Only its gaps need
 // the coastal fields, with the same survey blend for both quantities.
 float level=0.,depth=0.;
 bool reach;
 vec2 drift;
 bool forest=upperColumn(p,level,depth,reach,drift);
 if(reach && depth<0.)return upper?still:vec4(0.,0.,1.,0.);
 ShoreLookup lookup=shoreLookup(p);
 bool offshore=shoreMask(lookup.primary)<.001;
 if(!forest){
   vec4 seaCell=shoreRead(sea,lookup,0.);
   level=(seaCell.r*255.-128.)/312.;
   depth=offshore?2.:level-(seaCell.b*1.12-.66);
 }
 if(depth<.006)return dry;
 // The same survey covers the sea, channel and elevated spring. Let a
 // submerged ledge pass the pulse, but reflect it at an exposed wall.
 ivec2 stone=ivec2(floor((p-surveyOrigin)*density));
 if(!reach && all(greaterThanEqual(stone,ivec2(0)))&&all(lessThan(stone,textureSize(survey,0)))){
   vec2 span=(texelFetch(survey,stone,0).rg*255.-128.)/254.;
   if(span.y>=level && span.x<=level)return upper?still:vec4(0.,0.,1.,0.);
 }
 ivec2 old=tile+scroll;
 bool fresh=outside(old,n);
 ivec2 prev=old+ivec2(width,0);
 ivec2 m=min(tile,ivec2(n-1)-tile);
 float sponge=smoothstep(0.,.83,float(min(m.x,m.y))/cells);
 float wet=smoothstep(.005,.16,depth);
 vec4 force=texelFetch(wakeInput,tile,0);
 vec2 dv=(force.gb*255.-128.)*.00245;
 if(upper){
   ivec2 q=prev+ivec2(0,n);
   vec4 flow=fresh?still:texelFetch(state,q,0);
   vec2 v=(flow.rg*255.-128.)/94.;
   vec2 stream;
   if(reach)stream=drift;
   else if(forest)stream=creekFlow(p)*creekScale;
   else stream=offshore?vec2(0.):(shoreRead(currents,lookup,0.).rg*255.-128.)/80.;
   // At an exposed survey face, turn incoming momentum along the
   // tangent. A receding or submerged obstacle cannot seed whitewater.
   float strike=0.;
   if(!fresh){
     vec4 e=texelFetch(state,prev+X,0),w=texelFetch(state,prev-X,0);
     vec4 nSide=texelFetch(state,prev+Z,0),s=texelFetch(state,prev-Z,0);
     vec2 wall=vec2(rock(e)-rock(w),rock(nSide)-rock(s));
     if(dot(wall,wall)>.1){
       wall=normalize(wall);
       vec2 tangent=vec2(-wall.y,wall.x);
       float intake=max(0.,dot(v+stream,wall));
       strike=min(1.,intake)*wet;
       // Spill along the face toward lower pressure. Reuse the same four
       // height samples that identified the wall, including reflected waves.
       vec2 slope=.5*cells*vec2(neighbour(e,0.)-neighbour(w,0.),
                                neighbour(nSide,0.)-neighbour(s,0.));
       float turn=clamp(3.*dot(stream-9.81*dt*slope,tangent),-1.,1.);
       dv+=strike*(tangent*.097*turn-wall*.076);
       stream-=wall*max(0.,dot(stream,wall));
     }
   }
   // Semi-Lagrangian transport of residual velocity, aeration and mixing.
   // Limit a trace to less than one cell so it cannot jump a dry cell.
   vec2 travel=(v+stream*.78)*(dt*cells);
   travel*=min(1.,.88/max(.001,length(travel)));
   vec2 back=(vec2(q)+.5-travel)/vec2(textureSize(state,0));
   vec4 a=fresh?still:textureLod(state,back,0.);
   vec2 carried=(a.rg*255.-128.)/94.;
   float retain=sponge*(.888+.093*wet);
   vec2 velocity=(carried*retain+dv)*sponge;
   float energy=min(1.,length(dv)*5.+force.a+strike*.3);
   float churn=max(a.a*sponge*.976,energy);
   float air=min(1.,a.b*sponge*.984+(force.a+.089*strike)*(1.-.47*a.b));
   // Always lose at least one unit to stop byte quantisation pinning
   // residual flow or white speckles in the completely still pool.
   vec2 speed=sign(velocity)*floor(abs(velocity)*94.);
   return vec4(128.+speed,floor(vec2(air,churn)*255.))/255.;
 }
 vec4 cell=fresh?atRest:connected(texelFetch(state,prev,0),atRest);
 float h=readHeight(cell.rg);
 float last=readHeight(cell.ba);
 vec2 lap=vec2(0.);
 if(!fresh){
   lap=waveCurvature(prev,cell,texelFetch(state,prev+X,0),texelFetch(state,prev-X,0),
                           texelFetch(state,prev+Z,0),texelFetch(state,prev-Z,0));
 }
 // The longer (~1.12 m) player wake bends across the same shallows.
 float courant2=courantSquared(depth,5.6,dt*cells);
 float losses=.11*(1.-wet)+.47*(1.-sponge);
 float dh=rippleStep(h-last,losses,lap,courant2,cells);
 h+=(force.r*255.-128.)*.00040;
 float next=(h+dh)*(.998-.10*(1.-sponge)-.024*(1.-wet));
 next/=1.+6.*max(0.,abs(next)-.04);
 return vec4(storeHeight(next),storeHeight(h));
}
`

// The extra tile stays inside the original wavelets sampler, including
// for the water shader at the WebGL 2 minimum of 16 texture units.
export const wakeSample = `
uniform sampler2D wavelets;
uniform vec2 rippleOrigin;
uniform vec4 wakeRegion;
float patchAt(vec2 p,out vec2 uv){
 uv=(p-wakeRegion.xy)*.125;
 vec2 d=min(uv,1.-uv);
 return wakeRegion.w*smoothstep(.012,.105,min(d.x,d.y));
}
vec4 wakeMotion(vec2 p){
 vec2 uv;
 float f=patchAt(p,uv);
 if(f<=0.)return vec4(0.);
 vec2 size=vec2(textureSize(wavelets,0));
 vec2 tc=(vec2(size.x-wakeRegion.z,wakeRegion.z)+uv*wakeRegion.z)/size;
 vec4 a=textureLod(wavelets,tc,0.);
 return vec4((a.rg*255.-128.)/94.,a.ba)*f;
}
vec4 fromRipple(vec4 r){
 return vec4((r.rgb*255.-128.)/vec3(142.,142.,1770.),r.a);
}
vec4 rippleAt(vec2 p){
 vec2 uv=(p-rippleOrigin)/vec2(32.,14.);
 vec2 edges=min(uv,1.-uv)*vec2(32.,14.);
 vec2 size=vec2(textureSize(wavelets,0));
 float w=size.x-wakeRegion.z;
 float shore=smoothstep(.10,1.15,min(edges.x,edges.y));
 vec4 r=vec4(0.);
 if(shore>0.)r=fromRipple(textureLod(wavelets,uv*vec2(w/size.x,1.),0.))*shore;
 float f=patchAt(p,uv);
 if(f>0.){
   vec2 tc=(vec2(w,0.)+uv*wakeRegion.z)/size;
   vec4 b=fromRipple(textureLod(wavelets,tc,0.))*f;
   r.xyz+=b.xyz;
   r.w=max(r.w,b.w);
 }
 return r;
}
`
