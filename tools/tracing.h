#pragma once
// Shared scene format, material response and ray intersections for probe studies.
#include <embree4/rtcore.h>
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdint>
#include <vector>
#include <stdexcept>

using namespace std;
struct V {
 float x,y,z;
 V operator+(V b)const{return {x+b.x,y+b.y,z+b.z};}
 V operator*(float k)const{return {x*k,y*k,z*k};}
 float dot(V b)const{return x*b.x+y*b.y+z*b.z;}
 V unit()const{return *this*(1.f/sqrtf(max(1.e-16f,dot(*this))));}
};
struct UV {float u,v;};
struct Vertex{V p;UV tex;};
struct Tri {unsigned a,b,c;};
struct Pixel {uint8_t r,g,b,a;};
struct Surface {
 int kind;
 vector<Vertex> v;
 vector<Tri> t;
 vector<Pixel> map;
};
struct Hit {V n,rho;float d;bool leaf;};
static RTCScene scene;
static vector<Surface> mats;
template<class T> void readBlock(T *p,size_t n=1) {
 if(fread(p,sizeof(T),n,stdin)!=n) throw runtime_error("truncated scene");
}
static int texel(float x){return int(floorf(x*256.f))&255;}
static bool intersect(V org,V dir,Hit* out=nullptr,float limit=44.f) {
 RTCRayHit r{};
 r.ray.org_x=org.x;r.ray.org_y=org.y;r.ray.org_z=org.z;
 r.ray.dir_x=dir.x;r.ray.dir_y=dir.y;r.ray.dir_z=dir.z;
 r.ray.mask=0xffffffff;r.ray.tnear=.009f;
 for(int skip=0;skip<28;skip++){
  r.ray.tfar=limit;
  r.hit.geomID=RTC_INVALID_GEOMETRY_ID;
  rtcIntersect1(scene,&r);
  if(r.hit.geomID==RTC_INVALID_GEOMETRY_ID)return false;
  const auto &m=mats[r.hit.geomID];
  if(!out&&m.kind!=2)return true;
  const auto &tri=m.t[r.hit.primID];
  UV a=m.v[tri.a].tex,b=m.v[tri.b].tex,c=m.v[tri.c].tex;
  const float u=r.hit.u,v=r.hit.v,w=1.f-u-v;
  auto p=m.map[texel(w*a.u+u*b.u+v*c.u)+256*texel(w*a.v+u*b.v+v*c.v)];
  if(m.kind==2 && p.a<100){ r.ray.tnear=r.ray.tfar+.0015f; continue; }
  if(!out)return true;
  V n=V{r.hit.Ng_x,r.hit.Ng_y,r.hit.Ng_z}.unit();
  if(n.dot(dir)>0)n=n*(-1);
  const auto channel=[](float a){return a*a/65025.f;};
  V rho={channel(p.r),channel(p.g),channel(p.b)};
  if(m.kind==1){
   // Region averages of the blended terrain shaders.
   V at=org+dir*r.ray.tfar;
   float dune=clamp((7.4f-at.z-.25f*fabsf(at.x))*.48f,0.f,1.f);
   float submerged=clamp(.6f-at.y*3.4f,0.f,1.f);
   V beach=V{.51f,.435f,.31f}*(1-submerged)+V{.047f,.106f,.101f}*submerged;
   rho=beach*dune+V{.105f,.069f,.037f}*(1-dune);
  }
  *out={n,rho,r.ray.tfar,m.kind==2};
  return true;
 }
 return false;
}
struct Tile {
 unsigned nx,nz,ny,nk;
 float ox,oz,oy,pitch;
 vector<V> lights;
 vector<float> floor;
 RTCDevice device;
};
static Tile loadTile(){
 unsigned nx,nz,ny,nk;
 readBlock(&nx);readBlock(&nz);readBlock(&ny);readBlock(&nk);
 float ox,oz,oy,pitch;
 readBlock(&ox);readBlock(&oz);readBlock(&oy);readBlock(&pitch);
 vector<V> lights(nk);
 vector<float> floor(nx*nz);
 readBlock(lights.data(),nk);readBlock(floor.data(),floor.size());
 auto device=rtcNewDevice("threads=4");
 if(!device)throw runtime_error("Embree device unavailable");
 scene=rtcNewScene(device);
 unsigned types;
 readBlock(&types);
 mats.resize(types);
 for(unsigned i=0;i<types;i++){
  auto &m=mats[i];unsigned nv,nt;
  readBlock(&nv);readBlock(&nt);readBlock(&m.kind);
  m.v.resize(nv);m.t.resize(nt);m.map.resize(65536);
  readBlock(m.map.data(),m.map.size());readBlock(m.v.data(),nv);readBlock(m.t.data(),nt);
  auto mesh=rtcNewGeometry(device,RTC_GEOMETRY_TYPE_TRIANGLE);
  rtcSetSharedGeometryBuffer(mesh,RTC_BUFFER_TYPE_VERTEX,0,RTC_FORMAT_FLOAT3,m.v.data(),0,sizeof(Vertex),nv);
  rtcSetSharedGeometryBuffer(mesh,RTC_BUFFER_TYPE_INDEX,0,RTC_FORMAT_UINT3,m.t.data(),0,sizeof(Tri),nt);
  rtcCommitGeometry(mesh);rtcAttachGeometryByID(scene,mesh,i);rtcReleaseGeometry(mesh);
 }
 rtcCommitScene(scene);
 if(rtcGetDeviceError(device)!=RTC_ERROR_NONE)throw runtime_error("Embree geometry error");
 return {nx,nz,ny,nk,ox,oz,oy,pitch,move(lights),move(floor),device};
}
