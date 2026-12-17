import { Vector3 } from 'three'

const eye = new Vector3()
// Project the posed body onto four axes in camera space. Only the part
// near or above the water can obscure the bed. Clip the long leg segments
// at the surface so the feet can still refract independently.
export function travelerBounds(camera, parts, level, low, high) {
  low.setScalar(1e6)
  high.setScalar(-1e6)
  if (!parts) return
  function include(a, b, r) {
    const cut = level - r
    if (Math.max(a.y, b.y) < cut) return
    eye.copy(a)
    if (a.y < cut) eye.lerp(b, (cut - a.y) / (b.y - a.y))
    eye.applyMatrix4(camera.matrixWorldInverse)
    const depth = -eye.z
    if (depth <= r) return
    const x = eye.x / depth,
      y = eye.y / depth
    const pad = ((r + 0.025) * Math.sqrt(1 + x * x + y * y)) / (depth - r)
    const u = (x + y) * Math.SQRT1_2,
      v = (x - y) * Math.SQRT1_2
    low.set(
      Math.min(low.x, x - pad),
      Math.min(low.y, y - pad),
      Math.min(low.z, u - pad),
      Math.min(low.w, v - pad),
    )
    high.set(
      Math.max(high.x, x + pad),
      Math.max(high.y, y + pad),
      Math.max(high.z, u + pad),
      Math.max(high.w, v + pad),
    )
  }
  for (const { a, b, radius } of parts) {
    include(a, b, radius)
    include(b, a, radius)
  }
}

// The opaque depth buffer
// contains both the submerged scene and anything occluding it.
export const refractionGLSL = `
// A dry arm hides the seabed in the source image. Ease the offset
// down before it reaches that missing data. Keep the existing depth
// tests for rocks, thin foreground objects and steep underwater shelves.
float travelerBend(vec2 ray,vec2 bend,vec4 low,vec4 high){
 if(low.x>high.x)return 1.;
 vec4 p=vec4(ray,(ray.x+ray.y)*.70710678,(ray.x-ray.y)*.70710678);
 vec4 d=max(low-p,p-high);
 float gap=max(max(d.x,d.y),max(d.z,d.w));
 return smoothstep(.0,.045+2.5*length(bend),gap);
}

float bendScale(vec2 uv,vec2 offset,vec2 resolution,float elevation,float strength){
 // Limit the length, preserving direction even on a diagonal. A grazing
 // pixel can span metres of bottom, so roll off long rays earlier there.
 vec2 scaled=offset/(vec2(.064,.093)*mix(.40,1.,smoothstep(.02,.4,elevation)));
 float r2=dot(scaled,scaled);
 strength*=inversesqrt(sqrt(1.+r2*r2));
 // Keep the probe on screen. Limiting the bend to a third of the
 // available space also avoids magnifying the last few rows of pixels.
 vec2 room=mix(uv,1.-uv,step(vec2(0.),offset));
 vec2 reach=abs(offset)*strength/max(room-.5/resolution,vec2(1.e-7));
 float edge=max(reach.x,reach.y);
 return strength*inversesqrt(1.+9.*edge*edge);
}

bool foreground(float z,float s,vec2 down,float guard,float here){
 return z<here || z*(down.x+s*down.y)<guard;
}

float refractionDepth(vec2 uv,vec2 offset,float pixels,float here,float thickness,
                      float inverseSlope,float drop,vec2 down,out vec2 behind,out float submerged){
 submerged=thickness*down.x;
 behind=uv;
 if(drop<=.001||pixels<.4)return thickness+here;
 float lo=0.,hi=0.,bend=1.;
 float guard=drop+.006;
 float z=distanceToEye(uv+offset);
 if(foreground(z,1.,down,guard,here))hi=1.;
 else if(pixels>1. && foreground(distanceToEye(uv+offset*1.8),1.8,down,guard,here)){
   lo=1.;hi=1.8;
 }
 // Reciprocal camera depth is linear along the projected ray. A negative
 // gap is an intersection before the estimated bed, e.g. a submerged ledge.
 float gap=1.+inverseSlope-here/z;
 float sampleAt=1.,sampleZ=z;
 if(pixels>4. && here<12.){
   float mid=distanceToEye(uv+offset*.5);
   if(foreground(mid,.5,down,guard,here)){
     lo=0.;hi=.5;
   }else{
     if(hi==1.)lo=.5;
     if(1.+.5*inverseSlope<here/mid){
       gap=1.+.5*inverseSlope-here/mid;
       sampleAt=.5;
       sampleZ=mid;
     }
   }
 }
 if(gap<0. && (hi==0. || sampleAt<=lo)){
   // One secant step is exact on a plane. Keep tiny depth errors from
   // moving the lookup on the open bed.
   float start=thickness/(thickness+here);
   float hit=sampleAt*start/(start-gap);
   bend=mix(1.,hit,smoothstep(.0,.01+.002*here,-gap*sampleZ));
 }
 if(hi>0.){
   // Ease off before the dry silhouette. Refine only this narrow band.
   for(int i=0;i<6;i++){
     if((hi-lo)*pixels<.65)break;
     float mid=.5*(lo+hi);
     if(foreground(distanceToEye(uv+offset*mid),mid,down,guard,here))hi=mid;
     else lo=mid;
   }
   bend=min(bend,smoothstep(.0,1.8,max(0.,lo-1.32/pixels)));
 }
 if(bend<1.){
   z=distanceToEye(uv+offset*bend);
   if(foreground(z,bend,down,drop,here))return thickness+here;
 }
 behind=uv+offset*bend;
 submerged=z*(down.x+down.y*bend)-drop;
 return z;
}
`
