// Ambient occlusion from the real alpha-tested leaves, bark and ground.
// Integrate short paths only. The sky atlas already captures the canopy.
#include "tracing.h"
int main(){
 auto [nx,nz,ny,nk,ox,oz,oy,pitch,lights,floor,device]=loadTile();
 if(nk || pitch!=.25f) throw runtime_error("Export with --shelter");
 const int count=int(nx*nz*ny);
 vector<uint8_t> samples(count);
 constexpr int rays=48;
 #pragma omp parallel for schedule(dynamic,64)
 for(int i=0;i<count;i++){
  unsigned x=i%nx,z=(i/nx)%nz,y=i/(nx*nz);
  V o={ox+pitch*x,oy+pitch*y,oz+pitch*z};
  if(o.y<floor[z*nx+x]-.13f)continue;
  o.y=max(o.y,floor[z*nx+x]+.042f);
  const uint32_t seed=i*2654435761u;
  float spin=(seed^(seed>>16))*1.46291808e-9f;
  float blocked=0;
  for(int j=0;j<rays;j++){
   const float h=(j+.5f)*(2.f/rays)-1.f,r=sqrtf(1-h*h),a=spin+2.39996323f*j;
   V d={r*cosf(a),h,r*sinf(a)};
   Hit hit;
   if(intersect(o,d,&hit,.86f)){
    const float w=1.f-hit.d/.86f;
    blocked+=w*w*(hit.leaf?.79f:1.f)*(1.f+.33f*h);
   }
  }
  samples[i]=uint8_t(roundf(255.f*clamp(blocked/rays,0.f,1.f)));
 }
 fwrite(samples.data(),1,count,stdout);
 rtcReleaseScene(scene);rtcReleaseDevice(device);
}
