import * as T from 'three'
import { radianceGLSL } from './radiance.js'
import { rainFieldGLSL, cloudBase, leanX, leanZ } from './shower-field.js'

// Ray distance to the opaque scene comes from the existing base pass.
// The sea writes composite depth later, so also stop at mean sea level.
// Keep the direction unnormalized across interpolation (view depth = 1).
const vertex = `
varying vec3 ray;
void main(){
 vec2 q=(position.xy+projectionMatrix[2].xy)/vec2(projectionMatrix[0][0],projectionMatrix[1][1]);
 ray=transpose(mat3(viewMatrix))*vec3(q,-1.);
 gl_Position=vec4(position.xy,0.,1.);
}`

const fragment = radianceGLSL + rainFieldGLSL + `
varying vec3 ray;
uniform sampler2D depth,grit;
uniform vec2 clip;
uniform vec4 rainCell;
uniform vec3 ambient,horizon,sun,clearSun;
uniform float t;
void main(){
 vec3 v=normalize(ray);
 // Unshear the ray into the falling column's coordinate system, then
 // clip against the finite pulse. A clear ray skips the integration.
 vec2 shear=vec2(${leanX}.,${leanZ}.)/${cloudBase}.;
 vec2 axis=normalize(rainTrack.xy);
 mat2 basis=mat2(axis.x,-axis.y,axis.y,axis.x);
 vec3 o=vec3(basis*(cameraPosition.xz-shear*cameraPosition.y-rainCell.xy),cameraPosition.y);
 vec3 d=vec3(basis*(v.xz-shear*v.y),v.y);
 vec2 halfSize=vec2(rainCell.z,1./(length(rainTrack.xy)*abs(rainTrack.z)))*1.25;
 vec3 inv=mix(vec3(-1.),vec3(1.),greaterThanEqual(d,vec3(0.)))/max(abs(d),vec3(.000001));
 vec3 a=(vec3(-halfSize,0.)-o)*inv;
 vec3 b=(vec3(halfSize,785.)-o)*inv;
 vec3 lo=min(a,b),hi=max(a,b);
 float start=max(.45,max(lo.x,max(lo.y,lo.z)));
 float end=min(1700.,min(hi.x,min(hi.y,hi.z)));
 if(end<=start)discard;
 float raw=texelFetch(depth,ivec2(gl_FragCoord.xy),0).r;
 end=min(end,length(ray)*clip.x*clip.y/(clip.y+raw*(clip.x-clip.y)));
 if(end<=start)discard;
 // Keep the faint, evaporating fringe aloft wider than the wet ground.
 // The texture moves with the cell. Fine variations fall through it.
 float stride=(end-start)/10.;
 float tau=0.;
 for(int i=0;i<10;i++){
   vec3 p=cameraPosition+v*(start+(float(i)+.5)*stride);
   vec2 delta=p.xz-p.y*shear-rainCell.xy;
   float height=smoothstep(0.,600.,p.y);
   float rate=siteWeather(rainCell.xy+delta*(1.-.16*height)).x;
   float streak=textureLod(grit,delta*.004+vec2(.001,.00038)*(p.y+7.*t),1.).r;
   rate*=.55+.9*streak;
   tau+=rate*(.0035+.006*rate)*(1.-smoothstep(685.,785.,p.y));
 }
 tau*=stride;
 if(tau<.001)discard;
 float forward=pow(max(0.,dot(v,sun)),8.);
 vec3 rim=clearSun*(.026+.13*forward);
 vec3 mist=mix(.86*horizon+rim,.83*ambient+.13*horizon,smoothstep(.03,2.6,tau));
 gl_FragColor=vec4(storeLight(mist),(1.-exp(-tau))*smoothstep(.0,.08,rainCell.w));
}`

export function rainCurtain(scene, uniforms) {
  const mesh = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    name: 'Offshore rain', uniforms, vertexShader: vertex, fragmentShader: fragment,
    transparent: true, depthTest: false, depthWrite: false,
  }))
  mesh.name = 'Offshore rain'
  mesh.renderOrder = 2
  mesh.frustumCulled = mesh.visible = false
  scene.add(mesh)
  return mesh
}
