// Offline, one diffuse bounce with visibility to a set of sun positions.
// Scene units are metres. Small, thin leaf cards need real UV alpha tests.
#include "tracing.h"
int main(){
 auto [nx,nz,ny,nk,ox,oz,oy,pitch,lights,floor,device]=loadTile();
 const int count=int(nx*nz*ny);
 const int stride=4+4*nk;
 vector<float> probes(count*stride);
 constexpr int rays=192;
 fprintf(stderr,"Tracing %d locations, %d rays, %u sun directions\n",count,rays,nk);
 #pragma omp parallel for schedule(dynamic,32)
 for(int i=0;i<count;i++){
  float *dst=&probes[i*stride];
  unsigned x=i%nx,z=(i/nx)%nz,y=i/(nx*nz);
  V o={ox+pitch*x,max(oy+pitch*y,floor[z*nx+x]+.115f),oz+pitch*z};
  // A rotated Fibonacci sphere keeps each cell stratified. Underground
  // cells reuse the surface height to avoid interpolating black voids.
  uint32_t seed=(i*2654435761u)^0x971eef6du;
  float spin=(seed^(seed>>16))*1.46291808e-9f;
  for(int j=0;j<rays;j++){
   const float h=(j+.5f)*(2.f/rays)-1.f,r=sqrtf(1-h*h),a=spin+2.39996323f*j;
   V d={r*cosf(a),h,r*sinf(a)};
   Hit hit;
   if(!intersect(o,d,&hit)){
    if(h>0){
     dst[0]+=4.f*h;
     dst[1]+=3.f*d.x;
     dst[2]+=3.f*d.z;
    }
    continue;
   }
   if(h>-.45f)dst[3]+=1.38f*expf(-hit.d*1.9f);
   const V at=o+d*hit.d;
   for(unsigned k=0;k<nk;k++){
    V sun=lights[k];
    float cosine=hit.n.dot(sun);
    if(cosine<0 && hit.leaf)cosine=-.62f*cosine;
    if(cosine<=0 || intersect(at,sun))continue;
    V flux=hit.rho*cosine;
    float *l=dst+4+4*k;
    l[0]+=flux.x;l[1]+=flux.y;l[2]+=flux.z;
    l[3]+=flux.dot({.2126f,.7152f,.0722f})*h;
   }
  }
  for(int j=0;j<stride;j++)dst[j]/=rays;
 }
 fwrite(probes.data(),sizeof(float),probes.size(),stdout);
 rtcReleaseScene(scene);rtcReleaseDevice(device);
}
