// Shared by the WebGL and WebGPU water passes. The opaque depth buffer
// contains both the submerged scene and anything occluding it.
export const refractionGLSL = `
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
