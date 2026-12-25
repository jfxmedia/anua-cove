// Only the displayed sea needs these fast paths; keep the reference
// surfaceGradient solver shared by the projector and every other caller.
// All four taps must lie on one fully weighted solved liquid atlas.
import { poolBounds, sandBounds, shoreWindow } from './wave-layout.js'
import { channelBounds } from './spring-layout.js'

const radius = .122
const guard = .123
const marginAt = (x,z,b) => [
  Math.min(x-b.left,b.left+b.width-x), Math.min(z-b.south,b.south+b.span-z),
]
const smooth = (a,b,x) => {
  const v=Math.max(0,Math.min(1,(x-a)/(b-a)))
  return v*v*(3-2*v)
}
export function solvedStencilRegion(x, z, originX, originZ) {
  // The stream can override poolMix. Its south ramp increases with
  // both coordinates; test the entire stencil, not just the center.
  const right=channelBounds.left+channelBounds.width
  const north=channelBounds.south+channelBounds.span
  if(x+guard>=channelBounds.left && x-guard<=right && z-guard<=north){
    const near=Math.min(x-channelBounds.left,right-x,north-z)
    const low=z-guard+3*smooth(8.15,13,x-guard)
    const high=z+guard+3*smooth(8.15,13,x+guard)
    if(near>=1.18+guard && low>=-1.299)return 3
    if(high> -4.481)return 0
  }
  const margin = Math.min(
    x-originX, z-originZ, originX+shoreWindow.width-x, originZ+shoreWindow.span-z,
  )
  if (margin >= shoreWindow.feather + guard) return 1
  if (margin > -guard) return 0
  // Outside the moving window, the fixed sand strip broadens its blend
  // on the dry side. Bound that width at the northmost possible tap.
  const lateral = sandBounds.feather + sandBounds.taper * Math.max(0,z+guard)**2
  const [sx,sz]=marginAt(x,z,sandBounds)
  if(sx>=lateral+guard && sz>=sandBounds.feather+guard)return 2
  if(x+guard<sandBounds.left){
    const [px,pz]=marginAt(x,z,poolBounds)
    if(px<guard || pz<guard)return 0
    // Bound both axial derivatives of the trigonometric rock-pool
    // feather by .42 per metre. Keep a millimetre margin for rounding.
    const bend=.8+.14*Math.cos(1.96*x+1.53*z)+.08*Math.sin(2.53*z-.62*x)
    const low=Math.max(.579,bend-.42*guard-.001)
    if((px-guard)*low>=poolBounds.feather+.451 &&
       (pz-guard)*low>=poolBounds.feather+.311)return 4
  }
  return 0
}

export const waterGradientGLSL = `
int solvedStencilRegion(vec2 p){
 float right=springOrigin.x+springWidth*${channelBounds.dx};
 float northLimit=springOrigin.y+springHeight*${channelBounds.dx};
 if(p.x+${guard}>=springOrigin.x && p.x-${guard}<=right && p.y-${guard}<=northLimit){
   float margin=min(min(p.x-springOrigin.x,right-p.x),northLimit-p.y);
   float low=p.y-${guard}+3.*smoothstep(8.15,13.,p.x-${guard});
   float high=p.y+${guard}+3.*smoothstep(8.15,13.,p.x+${guard});
   if(margin>=1.18+${guard} && low>=-1.299)return 3;
   if(high> -4.481)return 0;
 }
 vec2 d=p-surfOrigin;
 vec2 m=min(d,windowSize-d);
 float margin=min(m.x,m.y);
 if(margin>=${shoreWindow.feather}+${guard})return 1;
 if(margin>-${guard})return 0;
 vec2 a=p+sandOffset,b=sandSize-a;
 float north=max(0.,p.y+${guard});
 float width=${sandBounds.feather}+${sandBounds.taper}*north*north;
 if(min(a.x,b.x)>=width+${guard} &&
    min(a.y,b.y)>=${sandBounds.feather}+${guard})return 2;
 if(p.x+${guard}< -sandOffset.x){
   vec2 a=p+poolOffset,b=poolSize-a,m=min(a,b);
   if(min(m.x,m.y)<${guard})return 0;
   float bend=.8+.14*cos(1.96*p.x+1.53*p.y)+.08*sin(2.53*p.y-.62*p.x);
   float low=max(.579,bend-.42*${guard}-.001);
   vec2 inner=(m-${guard})*low;
   if(inner.x>=${poolBounds.feather}+.451 && inner.y>=${poolBounds.feather}+.311)return 4;
 }
 return 0;
}
float solvedHeight(vec2 p,int region,vec2 dims,float ppm){
 vec2 at;
 if(region==1){
   at=((p-surfOrigin)*8.+vec2(0.,4.*poolSize.y*ppm))/dims;
 }else if(region==3){
   vec2 xy=clamp((p-springOrigin)/${channelBounds.dx},vec2(.5),vec2(springWidth-.5,springHeight-.5));
   at=(xy+vec2(dims.x-springWidth,0.))/dims;
 }else{
   // Retain the exact original basinUV arithmetic and packed RG height.
   bool sand=region==2;
   vec2 xy=(p+(sand?sandOffset:poolOffset))/vec2(3.,4.);
   at=(xy*vec2(3.,4.)*ppm+vec2(sand?sandStart:0.,0.))/dims;
 }
 return dot(textureLod(poolMap,at,0.).rg,vec2(65280.,255.))/32768.-1.;
}
vec2 waterGradient(vec2 p,float tm,float center,float forward){
 int region=solvedStencilRegion(p);
 if(region==0)return surfaceGradient(p,tm,center,forward);
 const vec2 dx=vec2(${radius},0.);
 vec2 dims=vec2(textureSize(poolMap,0));
 float ppm=basinScale(dims);
 vec2 plus=vec2(solvedHeight(p+dx,region,dims,ppm),solvedHeight(p+dx.yx,region,dims,ppm));
 vec2 slope=(plus-center)/${radius};
 if(forward>=1.)return slope;
 vec2 minus=vec2(solvedHeight(p-dx,region,dims,ppm),solvedHeight(p-dx.yx,region,dims,ppm));
 vec2 centered=(plus-minus)/.244;
 return forward>0.?mix(centered,slope,forward):centered;
}
`
