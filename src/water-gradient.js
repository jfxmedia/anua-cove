// Only the displayed sea needs these fast paths; keep the reference
// surfaceGradient solver shared by the projector and every other caller.
// All four taps must lie on one fully weighted solved liquid atlas.
import { sandBounds, shoreWindow } from './wave-layout.js'
import { channelBounds } from './spring-layout.js'

const radius = .122
const guard = .123
export function solvedStencilRegion(x, z, originX, originZ) {
  // The stream can override poolMix. Stay west of its full footprint.
  if (x + guard >= channelBounds.left) return 0
  const margin = Math.min(
    x-originX, z-originZ, originX+shoreWindow.width-x, originZ+shoreWindow.span-z,
  )
  if (margin >= shoreWindow.feather + guard) return 1
  if (margin > -guard) return 0
  // Outside the moving window, the fixed sand strip broadens its blend
  // on the dry side. Bound that width at the northmost possible tap.
  const lateral = sandBounds.feather + sandBounds.taper * Math.max(0,z+guard)**2
  return (
    Math.min(x-sandBounds.left,sandBounds.left+sandBounds.width-x) >= lateral+guard &&
    Math.min(z-sandBounds.south,sandBounds.south+sandBounds.span-z) >= sandBounds.feather+guard
  ) ? 2 : 0
}

export const waterGradientGLSL = `
int solvedStencilRegion(vec2 p){
 if(p.x+${guard}>=springOrigin.x)return 0;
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
 return 0;
}
float solvedHeight(vec2 p,int region,vec2 dims,float ppm){
 vec2 at;
 if(region==1){
   at=((p-surfOrigin)*8.+vec2(0.,4.*poolSize.y*ppm))/dims;
 }else{
   // Retain the exact original basinUV arithmetic and packed RG height.
   vec2 xy=(p+sandOffset)/vec2(3.,4.);
   at=(xy*vec2(3.,4.)*ppm+vec2(sandStart,0.))/dims;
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
