// Retain first and second bounce separately to compare at fixed geometry.
// Output for each probe and sun key: [RGB, 3 linear moments, 5 quadratic
// moments] repeated for the second bounce. Input is tools/bake-scene.mjs.
#include "transport.h"
int main(){
 auto [nx,nz,ny,nk,ox,oz,oy,pitch,lights,floor,device]=loadTile();
 const int count=int(nx*nz*ny),stride=22*nk;
 vector<float> field(count*stride);
 constexpr int rays=192;
 fprintf(stderr,"Baking %d probes at %d samples for %u sun times\n",count,rays,nk);
 #pragma omp parallel for schedule(dynamic,32)
 for(int i=0;i<count;i++){
  if(i%(nx*nz*5)==0)fprintf(stderr,"Layer %u / %u\n",i/(nx*nz),ny);
  float *dst=&field[i*stride];
  unsigned x=i%nx,z=(i/nx)%nz,y=i/(nx*nz);
  V o={ox+pitch*x,max(oy+pitch*y,floor[z*nx+x]+.115f),oz+pitch*z};
  uint32_t seed=(i*2654435761u)^0x971eef6du;
  float spin=(seed^(seed>>16))*1.46291808e-9f;
  unsigned state=(seed^0xb42fea95u)|1u;
  for(int j=0;j<rays;j++){
   const float h=(j+.5f)*(2.f/rays)-1.f,r=sqrtf(1-h*h),a=spin+2.39996323f*j;
   V d={r*cosf(a),h,r*sinf(a)};
   Hit hit,second;
   if(!intersect(o,d,&hit))continue;
   const V at=o+d*hit.d;
   V w=cosineRay(hit.n,state);
   bool hasSecond=intersect(at,w,&second);
   V q=hasSecond?at+w*second.d:at;
   for(unsigned k=0;k<nk;k++){
    const V sun=lights[k];
    accumulate(dst+22*k,d,sunAt(at,hit,sun));
    if(hasSecond)accumulate(dst+22*k+11,d,multiply(hit.rho,sunAt(q,second,sun)));
   }
  }
  for(int j=0;j<stride;j++)dst[j]/=rays;
 }
 if(fwrite(field.data(),sizeof(float),field.size(),stdout)!=field.size())return 1;
 rtcReleaseScene(scene);rtcReleaseDevice(device);
}
