import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { first } from './atmosphere.js'
import { ShoreBird, birdHabitat } from './shore-bird.js'
import { clamp, smooth } from './coast.js'

const V=(x,y,z)=>new T.Vector3(x,y,z)
const vertex=`
attribute vec3 pigment;
attribute float sheen;
varying vec3 p,n,c;
varying float iridescence;
void main(){
 p=(modelMatrix*vec4(position,1.)).xyz;
 n=normalize(mat3(modelMatrix)*normal);c=pigment;iridescence=sheen;
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`
function material(u){
 const m=new T.ShaderMaterial({name:'Grackle plumage',uniforms:u,side:T.DoubleSide,vertexShader:vertex,
 fragmentShader:first+`
 varying vec3 p,n,c;
 varying float iridescence;
 void main(){
  vec3 N=normalize(n),v=normalize(cameraPosition-p);
  if(!gl_FrontFacing)N=-N;
  float incidence=max(0.,dot(N,sun));
  float light=visibility(p,N);
  float angle=sat(dot(N,normalize(v+sun)));
  vec3 violet=vec3(.075,.016,.16),blue=vec3(.014,.065,.15),green=vec3(.012,.073,.046);
  vec3 sheenColor=mix(mix(violet,blue,smoothstep(.38,.85,angle)),green,smoothstep(.85,1.,angle)*.52);
  float gloss=pow(sat(dot(N,normalize(v+sun))),8.);
  vec3 col=c*(ambient*.65+direct*incidence*light);
  col+=iridescence*sheenColor*(.13*ambient+direct*light*incidence*(.10+.60*gloss));
  col+=direct*light*incidence*gloss*.035;
  gl_FragColor=vec4(storeLight(mist(col,p)),1.);
 }`})
 m.sunPass=new T.ShaderMaterial({name:'Grackle depth',colorWrite:false,side:T.DoubleSide,
 vertexShader:vertex,fragmentShader:'void main(){gl_FragColor=vec4(1.);}'})
 return m
}
function tinted(g,color,sheen){
 if(g.index){const old=g;g=g.toNonIndexed();old.dispose()}
 g.deleteAttribute('uv')
 const n=g.attributes.position.count, rgb=new Float32Array(n*3),gloss=new Float32Array(n)
 for(let i=0;i<n;i++){rgb.set(color,i*3);gloss[i]=sheen}
 g.setAttribute('pigment',new T.BufferAttribute(rgb,3));g.setAttribute('sheen',new T.BufferAttribute(gloss,1))
 return g
}
const black=[.009,.012,.016],back=[.012,.016,.022],headColor=[.012,.011,.019],beak=[.021,.024,.023],leg=[.032,.029,.027]
function ellipsoid(position,scale,color,sheen=0,pitch=0){
 const g=new T.SphereGeometry(1,18,12)
 g.scale(...scale);g.rotateX(pitch);g.translate(...position)
 return tinted(g,color,sheen)
}
function tapered(a,b,r1,r2,color,sheen=0){
 const v=b.clone().sub(a),g=new T.CylinderGeometry(r2,r1,v.length(),10,1)
 g.applyQuaternion(new T.Quaternion().setFromUnitVectors(V(0,1,0),v.normalize()))
 g.translate(...a.clone().lerp(b,.5).toArray())
 return tinted(g,color,sheen)
}
// A tapered cambered vane, with a raised rachis profile. Layer real feather
// silhouettes instead of using a flat paddle for either wing or tail.
function feather(a,b,width,color,sheen){
 const along=b.clone().sub(a),side=V(-along.z,0,along.x).normalize(),verts=[],idx=[]
 for(let i=0;i<=8;i++){
  const t=i/8, w=width*Math.pow(Math.sin(Math.PI*t),.53)*(1-.32*t)
  const center=a.clone().lerp(b,t)
  for(let j=-1;j<=1;j++){
   const p=center.clone().addScaledVector(side,j*w);p.y+=.0025*(1-Math.abs(j))*Math.sin(Math.PI*t)
   verts.push(...p.toArray())
  }
  if(i>0)for(let j=0;j<2;j++){const k=(i-1)*3+j;idx.push(k,k+3,k+1,k+1,k+3,k+4)}
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(verts,3));g.setIndex(idx);g.computeVertexNormals()
 return tinted(g,color,sheen)
}
function mesh(parts,m,parent,name){
 const g=mergeGeometries(parts);parts.forEach(p=>p.dispose())
 const o=new T.Mesh(g,m);o.name=name;o.layers.enable(1);o.layers.enable(2)
 o.userData.moving=true;parent.add(o);return o
}
function joint(parent,x=0,y=0,z=0){
 const g=new T.Group();g.position.set(x,y,z);parent.add(g);return g
}
// Hierarchical local pose rig: body, neck, tail, two shoulder/elbow/wrist
// chains and two leg/foot chains. All inputs are continuous physical state
// rather than prerecorded translation clips. The traveler rig is humanoid.
export function grackleRig(world,u){
 const m=material(u),root=joint(world),body=joint(root,0,.085,0)
 root.name='Carib grackle'
 mesh([ellipsoid([0,.010,.002],[.027,.028,.065],back,.72,-.28),
 ellipsoid([0,.029,.040],[.020,.034,.033],black,.59,-.49)],m,body,'Torso')
 const head=joint(body,0,.055,.052)
 const features=[ellipsoid([0,0,0],[.022,.024,.025],headColor,1),
 tapered(V(0,-.006,.021),V(0,-.010,.064),.0072,.0013,beak)]
 for(const s of [-1,1]){
  features.push(ellipsoid([s*.0205,.005,.009],[.0048,.0049,.0053],[.64,.52,.18]))
  features.push(ellipsoid([s*.024,.005,.010],[.0024,.0028,.0028],[.004,.004,.004]))
 }
 mesh(features,m,head,'Head and bill')
 const tail=joint(body,0,.004,-.048),tailParts=[]
 for(let i=-3;i<=3;i++)tailParts.push(feather(V(i*.002,0,0),V(i*.0065,-.028,-.108+Math.abs(i)*.006),.009,black,.62))
 mesh(tailParts,m,tail,'Tail')
 const wings=[]
 for(const s of [-1,1]){
  const shoulder=joint(body,s*.024,.024,.028),elbow=joint(shoulder,s*.041,0,-.009),wrist=joint(elbow,s*.038,0,-.012)
  mesh([ellipsoid([s*.019,0,-.011],[.030,.012,.025],back,.75)],m,shoulder,'Wing shoulder')
  const secondary=[ellipsoid([s*.017,0,-.009],[.027,.010,.022],back,.7)]
  for(let i=0;i<7;i++)secondary.push(feather(V(s*i*.005,0,-.008),V(s*(.009+i*.006),-.002,-.057+i*.002),.010,black,.65))
  mesh(secondary,m,elbow,'Secondary feathers')
  const primary=[]
  for(let i=0;i<9;i++)primary.push(feather(V(s*(.005+i*.0015),0,-i*.001),V(s*(.088-i*.006),-.008,-.044-i*.004),.010,black,.7))
  mesh(primary,m,wrist,'Primary feathers')
  wings.push({s,shoulder,elbow,wrist})
 }
 const legs=[]
 for(const s of [-1,1]){
  const thigh=joint(root,s*.017,.071,.0),shin=joint(thigh,0,-.039,0),foot=joint(shin,0,-.038,0)
  mesh([tapered(V(0,0,0),V(0,-.039,0),.005,.0032,leg)],m,thigh,'Upper leg')
  mesh([tapered(V(0,0,0),V(0,-.038,0),.0031,.0021,leg)],m,shin,'Tarsus')
  const toes=[]
  for(let i=-1;i<=1;i++)toes.push(tapered(V(0,0,0),V(i*.010,-.002,.019-Math.abs(i)*.003),.0021,.0007,leg))
  toes.push(tapered(V(0,0,0),V(0,-.002,-.013),.002,.0008,leg))
  mesh(toes,m,foot,'Three fore toes and hallux')
  legs.push({s,thigh,shin,foot})
 }
 function pose(b){
  const flying=b.state==='flight',f=flying?clamp(b.age/b.flight.duration):0
  const fold=flying? smooth(0,.12,f)*(1-smooth(.91,1,f)):0
  const bound=flying?(1-smooth(.20,.28,f)+smooth(.76,.90,f)):0
  const phase=b.phase
  const gait= b.travel*Math.PI*2/.155
  const vigor=clamp(b.speed/.8)
  root.position.set(b.position.x,b.position.y,b.position.z)
  root.rotation.y=b.yaw
  body.position.y=.085+(flying?0:(1-Math.abs(Math.cos(gait)))*.007*vigor)
  body.rotation.set(b.pitch+(b.state==='peck'?.38*Math.sin(Math.PI*clamp(b.age/b.decision)):0),0,b.bank)
  head.rotation.set(-b.headPitch-b.pitch*.65,b.headYaw,0)
  head.position.z=.052+(flying?0:.004*Math.cos(gait*2)*vigor)
  tail.rotation.x=flying?-.22+.19*Math.sin(phase):-.13+.032*Math.sin(b.age*7)
  for(const {s,shoulder,elbow,wrist} of wings){
   const pulse=Math.sin(phase),up=Math.max(0,pulse)
   // Shoulder sweeps, distal wrist retracts on recovery; a slight time
   // delay propagates down the wing, with powerful launch/braking strokes.
   shoulder.rotation.set(0,s*mixAngle(1.34,.18+.13*Math.cos(phase),fold),s*fold*(pulse*(.8+.25*bound)-.08))
   elbow.rotation.set(s*.04*fold, s*mixAngle(.62,.12+.44*up,fold), s*fold*.29*Math.sin(phase-.65))
   wrist.rotation.set(0,s*mixAngle(.35,.16+.46*up,fold),s*fold*.22*Math.sin(phase-1.1))
  }
  for(const {s,thigh,shin,foot} of legs){
   const g=gait+(s===1?Math.PI:0)
   const cycle=((g/(Math.PI*2))%1+1)%1
   const stance=cycle<.58
   // Foot moves opposite body translation on stance; rounded swing
   // returns it ahead, with terrain contact sampled at its actual position.
   const stepLength=.155*.58*vigor
   const u=stance?cycle/.58:(cycle-.58)/.42
   const stride=(stance?.5-u: -.5+smooth(0,1,u))*stepLength
   const lift=stance?0:Math.sin(Math.PI*u)*.022*vigor
   const tuck=flying?smooth(.02,.2,f)*(1-smooth(.75,.95,f)):0
   const x=b.position.x+s*.017*Math.cos(b.yaw)+stride*Math.sin(b.yaw)
   const z=b.position.z-s*.017*Math.sin(b.yaw)+stride*Math.cos(b.yaw)
   const contact=b.site||flying?0:clamp(b.habitat.bed(x,z)-b.position.y,-.014,.014)
   const dy=.071-.003-lift-contact
   const forward=stride
   const d=clamp(Math.hypot(dy,forward),.02,.0768)
   const bend=Math.PI-Math.acos(clamp((.039**2+.038**2-d*d)/(2*.039*.038),-1,1))
   const hip=-Math.atan2(forward,dy)+Math.acos(clamp((.039**2+d*d-.038**2)/(2*.039*d),-1,1))
   thigh.rotation.x=hip*(1-tuck)-tuck*.95
   shin.rotation.x=-bend*(1-tuck)+tuck*1.6
   foot.rotation.x= -thigh.rotation.x-shin.rotation.x + (b.site?.type==='branch'?.30:0)
  }
 }
 return {root,pose}
}
const mixAngle=(a,b,t)=>a+(b-a)*t

export function createShoreBird(world,u,colliders,branches,swash){
 const habitat=birdHabitat(colliders,branches),brain=new ShoreBird(habitat,(x,z,t)=>swash.level(x,z,t))
 const rig=grackleRig(world,u)
 rig.pose(brain)
 return {brain,rig,step(time,player){brain.advance(time,player);rig.pose(brain)},reset(){brain.reset();rig.pose(brain)}}
}
