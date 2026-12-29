import { first } from './atmosphere.js'
import { sheetReliefGLSL } from './foam-relief.js'
import { seaMapsGLSL } from './material-arrays.js'
import { sprayLightGLSL } from './spray-light.js'
import { meshGLSL } from './water-layers.js'

export const entryFragment = meshGLSL + first + sprayLightGLSL + seaMapsGLSL + sheetReliefGLSL + `
uniform sampler2D depth;
uniform vec2 size;
uniform float foamAmount;
varying vec3 point,aeration,shelter;
varying vec2 sheet;
void main(){
 float ink=meshLine();
 bool visible=gl_FragCoord.z<=textureLod(depth,gl_FragCoord.xy/size,0.).r;
 if(!showSurface){
   if(!visible)discard;
   gl_FragColor=wireOnly(ink);
   return;
 }
 // One turn wraps exactly. Both the capillary folds and the openings
 // travel with the same stretching piece of the crown and recoil jet.
 vec2 uv=vec2(sheet.x,.19*sheet.y);
 vec2 fold=chopAt(uv*2.).rg-.5;
 vec3 pores=foamAt(uv+.025*fold).rgb;
 float thin=1.-aeration.x;
 float strain=sat(.63*thin+.55*aeration.z);
 float holes=smoothstep(.15,.53,pores.g+.18*pores.b+.24-.49*strain);
 float torn=smoothstep(.22,.84,sheet.y)*smoothstep(.14,.7,strain);
 float alpha=aeration.x*mix(1.,holes,torn);
 // Collect derivatives before discarding occluded or empty fragments.
 vec2 dh=vec2(dFdx(holes),dFdy(holes));
 vec2 edge=vec2(dFdx(sheet.y),dFdy(sheet.y));
 vec3 dx=dFdx(point),dy=dFdy(point);
 vec3 area=cross(dx,dy);
 vec3 n=area/max(length(area),1.e-10);
 vec3 eye=normalize(cameraPosition-point);
 float side=dot(n,eye)<0.?-1.:1.;
 float entrained=sat(foamAmount*aeration.y*(.41+.69*pores.g+.26*aeration.z));
 visible=visible && alpha>=.015 && dot(area,area)>1.e-20;
 float lit=visible?visibility(point,n,skyAccess(shelter,vec2(0.))):0.;
 vec3 caps=sheetRelief(point,uv,entrained,visible,lit);
 if(!visible)discard;

 // Tilt the reflection around a tear, fading out at two pixels.
 vec3 slope=cross(dy*dh.x-dx*dh.y,n);
 float resolved=1.-smoothstep(.0625,.25,dot(dh,dh));
 float curl=.64*torn*holes*(1.-holes)*resolved*dot(n,eye);
 slope*=inversesqrt(max(1.e-20,dot(slope,slope)+90000.*dot(area,area)));
 // Surface tension rounds the free edge. Follow the local stretch
 // direction, even where a lobe has folded back down towards the pool.
 vec3 across=cross(dy*edge.x-dx*edge.y,n);
 across/=max(1.e-10,length(across));
 float rim=smoothstep(.82,1.,sheet.y)*(1.-smoothstep(.08,.24,length(edge)));
 vec3 ripple=vec3(fold.x,pores.r-.5,fold.y);
 // Keep the geometric normal signed until the two-sided reflection.
 n=normalize(n+side*(.78*rim*across+(.17+.32*strain)*(ripple-n*dot(n,ripple))));
 vec3 ray=reflect(-eye,normalize(n-curl*slope));
 n*=side;

 // Both water/air interfaces reflect. The rest transmits the pool or
 // bank already drawn beneath this pixel, except where air is trapped.
 float fres=.0204+.9796*pow(1.-sat(abs(dot(n,eye))),5.);
 float reflection=2.*fres/(1.+fres);
 float glint=lit*pow(sat(dot(ray,sun)),mix(256.,94.,strain));
 vec3 fill=ambient*sprayFill(shelter,vec3(0.,1.,0.));
 float window=skyAccess(shelter,ray.xz)*smoothstep(0.,.46,ray.y);
 vec3 reflected=mix(fill*vec3(.14,.21,.105),skyColor(ray,0.),window);
 vec3 beam=direct*lit;
 float back=pow(sat(dot(-eye,sun)),4.);
 vec3 white=(.88*fill+beam*(.065+.58*abs(dot(n,sun))+.14*back))*caps.y+beam*caps.z;
 vec3 film=ambient*sprayFill(shelter,n)*vec3(.39,.58,.5)+beam*vec3(.084,.17,.15)*back;
 float bubbles=sat(entrained*caps.x);
 float specular=(1.-bubbles)*mix(reflection,1.,glint);
 float body=(1.-bubbles-specular)*(.035+.08*aeration.x+.13*rim);
 float opacity=bubbles+specular+body;
 vec3 color=(white*bubbles+film*body+reflected*specular+direct*glint*(1.-bubbles))/max(.001,opacity);
 gl_FragColor=vec4(meshTint(storeLight(mist(color,point)),ink),alpha*opacity);
}`
