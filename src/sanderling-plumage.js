import * as T from 'three'
import { first } from './atmosphere.js'

// Instance channels carry wing extension, individual mantle tone and
// dampness. Shadow and colour passes share the same folded contour.
const vertexShader = `
#ifdef PERCHING_RIG
attribute float joint;
uniform mat4 birdPose[14];
#endif
#ifdef WING
attribute vec3 foldedPosition;
#endif
#ifndef DEPTH_ONLY
attribute vec3 pigment;
#ifdef WING
attribute vec4 sheen;
#else
attribute float sheen;
#endif
varying vec3 p,n,c;
varying vec2 vane;
varying float gloss;
#endif
void main(){
 #ifdef PERCHING_RIG
 mat4 pose=birdPose[int(joint)];
 #else
 mat4 pose=modelMatrix*instanceMatrix;
 #endif
 vec3 local=position;
 #ifdef WING
 local=mix(foldedPosition,position,instanceColor.x);
 #endif
 #ifdef PERCHING_RIG
 // A hidden eyelid collapses to its joint. Keep the normal axes valid.
 local*=pose[3].w;
 pose[3].w=1.;
 #endif
 vec4 world=pose*vec4(local,1.);
 gl_Position=projectionMatrix*viewMatrix*world;
 #ifndef DEPTH_ONLY
 p=world.xyz;
 vec3 direction=normal;
 #ifdef WING
 gloss=sheen.x;
 direction=mix(sheen.yzw,normal,instanceColor.x);
 #else
 gloss=sheen;
 #endif
 mat3 axes=mat3(pose);
 vec3 scale2=vec3(dot(axes[0],axes[0]),dot(axes[1],axes[1]),dot(axes[2],axes[2]));
 n=normalize(axes*(direction/scale2));
 vane=uv;
 float feathers=step(.001,gloss);
 #ifdef RIVER_PLUMAGE
 float damp=instanceColor.z*feathers;
 // A wet, tilted crown produces a narrow flash on emergence.
 gloss+=.12*damp;
 #else
 float damp=instanceColor.z*feathers*(1.-smoothstep(-.022,.002,local.y));
 #endif
 c=pigment*(1.+feathers*instanceColor.y*vec3(1.,.81,.53))*(1.-.25*damp);
 #endif
}`

export function sanderlingPlumage(u, wing, river = false, rig = false) {
  const defines = wing ? { WING: 1 } : {}
  if (rig) defines.PERCHING_RIG = 1
  const material = new T.ShaderMaterial({
    name: (river ? 'Creek bird' : 'Sanderling') + (wing ? ' wings' : ' plumage'),
    defines: river ? { ...defines, RIVER_PLUMAGE: 1 } : defines,
    uniforms: u, side: T.DoubleSide, vertexShader,
    fragmentShader: first + `
 varying vec3 p,n,c;
 varying vec2 vane;
 varying float gloss;
 void main(){
  if(reflected && p.y<-.045)discard;
  vec3 N=normalize(n),v=normalize(cameraPosition-p);
  if(!gl_FrontFacing)N=-N;
  float light=visibility(p,N)*max(0.,dot(N,sun));
  float facing=sat(dot(N,normalize(v+sun)));
  float offset=abs(vane.x);
  float barb=(vane.y-1.)*8.-offset*11.;
  float fine=1.-smoothstep(.7,3.,fwidth(barb));
  float vaneMask=smoothstep(.5,1.,vane.y)*(1.-smoothstep(.21,.74,fwidth(vane.x)));
  float shaft=1.-smoothstep(.015,.083,offset);
  float fibre=vaneMask*(.17*shaft+.057*fine*sin(barb)-.08*offset*offset);
  vec3 col=c*(1.+fibre)*(ambient*(.58+.19*N.y)+direct*light);
  float eye=max(-gloss,0.);
  col+=direct*light*((.009+max(gloss,0.))*pow(facing,15.)+eye*.49*pow(facing,130.));
  #ifdef RIVER_PLUMAGE
  float emerald=smoothstep(.018,.068,c.g-c.r)*step(.001,gloss);
  float tilt=1.-abs(dot(v,N));
  col+=emerald*vec3(.006,.055,.069)*(.45*ambient*tilt+direct*light*pow(facing,6.));
  #endif
  col+=ambient*eye*.17*smoothstep(.45,.98,reflect(-v,N).y);
  gl_FragColor=vec4(storeLight(mist(col,p)),reflected?1./(1.+8.*gl_FragCoord.w):1.);
 }`,
  })
  material.sunPass = new T.ShaderMaterial({
    name: wing ? 'Sanderling wing depth' : 'Sanderling depth',
    uniforms: rig ? { birdPose: u.birdPose } : {},
    defines: { ...defines, DEPTH_ONLY: 1 }, colorWrite: false, side: T.DoubleSide, vertexShader,
    fragmentShader: 'void main(){gl_FragColor=vec4(1.);}',
  })
  return material
}
