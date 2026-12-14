#pragma once
#include "../tracing.h"
static constexpr V luma={.2126f,.7152f,.0722f};
static V cross(V a,V b){return {a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x};}
static V multiply(V a,V b){return {a.x*b.x,a.y*b.y,a.z*b.z};}
static float random01(unsigned &state){
 state ^= state << 13; state ^= state >> 17; state ^= state << 5;
 return float(state>>8)*(1.f/16777216.f);
}
// One additional cosine-weighted Lambertian reflection. The leaf transmission
// model applies to direct sunlight, with diffuse reflection on the camera side.
static V cosineRay(V n,unsigned &state){
 V axis=fabsf(n.y)<.96f?V{0,1,0}:V{1,0,0};
 V t=cross(axis,n).unit(),b=cross(n,t);
 float r2=random01(state),a=6.283185307f*random01(state);
 return n*sqrtf(1.f-r2)+(t*cosf(a)+b*sinf(a))*sqrtf(r2);
}
static V sunAt(V p,const Hit &s,V sun){
 float c=s.n.dot(sun);
 if(s.leaf && c<0)c=-.62f*c;
 if(c<=0 || intersect(p,sun))return {0,0,0};
 return s.rho*c;
}
// Real degree-two polynomial basis for a cosine-convolved radiance field.
// K(t) = 4 max(0,t) projects to 1 + 2t + 5/4 P2(t).
// Store the dipole and the five independent entries of a traceless quadrupole.
static void accumulate(float *a,V d,V flux){
 const float e=luma.dot(flux);
 a[0]+=flux.x;a[1]+=flux.y;a[2]+=flux.z;
 a[3]+=e*d.x;a[4]+=e*d.y;a[5]+=e*d.z;
 a[6]+=e*(d.x*d.x-1.f/3);a[7]+=e*(d.y*d.y-1.f/3);
 a[8]+=e*d.x*d.y;a[9]+=e*d.y*d.z;a[10]+=e*d.z*d.x;
}
