// Independent, high-sample two-bounce estimate at selected probe coordinates.
// Integrate the cosine directly for 26 receiver orientations. No fit or filter.
#include "transport.h"
struct Sample { V p; const char* region; };
const Sample sites[]={
 {{-.5f,2.5f,14},"trail"},{{0,2,13},"trail"},{{.5f,2,12},"trail"},
 {{-1,2.5f,12},"trail"},{{0,1.5f,11},"trail"},{{1,2,11},"trail"},
 {{0,1.5f,10},"palms"},{{.5f,2,9},"palms"},{{-1,1.5f,8},"palms"},
 {{1.5f,1.5f,8},"palms"},{{0,1.5f,7},"palms"},{{-1,1,6},"palms"},
 {{0,1,5},"beach"},{{-1,.5f,4},"beach"},{{1,1,4},"beach"},
 {{0,1,3},"beach"},{{3.5f,.5f,3},"beach"},{{-2,1,2},"beach"},
 {{2,1,2},"shore"},{{0,1,.5f},"shore"},{{0,1,-.5f},"shore"},
 {{1.5f,.5f,-2},"shore"},{{-1,.5f,-3},"shore"},{{.5f,1,-4},"shore"}
};
int main(){
 auto [nx,nz,ny,nk,ox,oz,oy,pitch,lights,floor,device]=loadTile();
 const int rays=32768,reps=2,points=sizeof(sites)/sizeof(*sites);
 vector<V> normals;
 for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){
  if(x||y||z)normals.push_back(V{float(x),float(y),float(z)}.unit());
 }
 const int nn=int(normals.size()),nt=nk-2;
 // For each receiver, keep both terms and a full RGB SH2 fit from the same paths.
 struct Cell {double first[3],second[3],rgbSH[3];};
 vector<Cell> results(reps*points*nt*nn);
 #pragma omp parallel for schedule(dynamic,1)
 for(int s=0;s<reps*points;s++){
  V o=sites[s%points].p;
  unsigned state=41717137u+1597334677u*s;
  double spin=6.28318530718*random01(state);
  for(int j=0;j<rays;j++){
   const double h=(j+.5)*(2./rays)-1.,r=sqrt(1-h*h),a=spin+2.399963229728653*j;
   V d={float(r*cos(a)),float(h),float(r*sin(a))};
   Hit h1,h2;
   if(!intersect(o,d,&h1))continue;
   V p=o+d*h1.d,w=cosineRay(h1.n,state);
   bool next=intersect(p,w,&h2);
   V q=next?p+w*h2.d:p;
   for(int k=0;k<nt;k++){
    V light=lights[k+1],u=sunAt(p,h1,light);
    V v=next?multiply(h1.rho,sunAt(q,h2,light)):V{0,0,0};
    if((v+u).dot(luma)<=0)continue;
    const double first[]={u.x,u.y,u.z},second[]={v.x,v.y,v.z};
    for(int i=0;i<nn;i++){
     auto &cell=results[(s*nt+k)*nn+i];
     const double c=normals[i].dot(d),weight=4.*max(c,0.)/rays;
     const double sh=(1.+2.*c+.625*(3.*c*c-1.))/rays;
     for(int j=0;j<3;j++){
      cell.first[j]+=first[j]*weight;
      cell.second[j]+=second[j]*weight;
      cell.rgbSH[j]+=(first[j]+second[j])*sh;
     }
    }
   }
  }
 }
 printf("rep,site,region,x,y,z,key,nx,ny,nz,firstR,firstG,firstB,secondR,secondG,secondB,shR,shG,shB\n");
 for(int s=0;s<points*reps;s++)for(int k=0;k<nt;k++)for(int i=0;i<nn;i++){
  auto &site=sites[s%points];auto &p=site.p;auto &n=normals[i];
  auto &c=results[(s*nt+k)*nn+i];
  printf("%d,%d,%s,%g,%g,%g,%d,%.9g,%.9g,%.9g",s/points,s%points,site.region,p.x,p.y,p.z,k+1,n.x,n.y,n.z);
  for(auto a:{c.first,c.second,c.rgbSH})for(int j=0;j<3;j++)printf(",%.10g",a[j]);
  putchar('\n');
 }
 rtcReleaseScene(scene);rtcReleaseDevice(device);
}
