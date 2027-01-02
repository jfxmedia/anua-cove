import * as T from 'three'
import { first } from './atmosphere.js'
import { detailClusters } from './detail-clusters.js'
import { changedItems } from './dynamic-attributes.js'
import { fallsLightGLSL } from './falls-light.js'
import { mossHabitatGLSL } from './falls-moss.js'
import { waterShelterGLSL } from './reflection.js'
import { rainFieldGLSL } from './shower-field.js'
import { sprayLightGLSL } from './spray-light.js'

const stemsAt = 5, leavesAt = 12
const matureAt = .024, silhouetteAt = 2.3
const capacity = 8192
export function mossRoots(bytes) {
  const data = new DataView(bytes)
  if (!data.byteLength || data.byteLength % 12 || data.byteLength > capacity * 12)
    throw Error('Invalid moss root table')
  const roots = []
  for (let i = 0; i < data.byteLength; i += 12) {
    const coord = j => data.getUint16(i + j, true) / 20000
    const point = new T.Vector3(13 + coord(0), coord(2), 20.5 + coord(4))
    const normal = new T.Vector3(data.getUint8(i + 6) - 127, data.getUint8(i + 7) - 127,
      data.getUint8(i + 8) - 127).normalize()
    const edge = data.getUint8(i + 9) / 255, cover = data.getUint8(i + 10) / 255
    const seed = data.getUint8(i + 11)
    const juvenile = .006 + .005 * cover + .007 * ((seed * 71) % 256) / 256 + .006 * edge
    const patch = Math.sin(21*point.z + 13*point.y)+Math.sin(17*point.x-25*point.y+8*point.z)
    const fan = Math.abs(normal.y)<.30 && point.y<1.62 && edge<.6 &&
      Math.sin(11*point.z+14*point.y)+Math.sin(17*point.x-21*point.y)>.94
    const upright = !fan && normal.y+.36*edge<.26+.24*patch+.18*(cover-.5)+.16*(seed/256-.5)
    const size = fan ? .008+.002*seed/255 : (seed*53%256)<10+10*cover+19*edge ? .019+.68*juvenile : juvenile
    roots.push({point,size,normal,edge,seed,upright,fan})
  }
  return roots
}

// Three growth-form proxies share topology, including true lateral forks,
// ascending turf and minute, two-ranked Fissidens fans on humid risers.
function form(kind, blades) {
  const turf=kind===1, fan=kind===2
  const paths=fan?[
    [[-.09,-.03,.02],[-.085,.046,.13],[-.05,.08,.23],[.015,.086,.33]],
    [[.065,-.03,0],[.092,.062,.07],[.14,.10,.165],[.21,.12,.23]],
    [[.12,-.03,.10],[.12,.05,.19],[.155,.066,.25],[.19,.09,.36]],
  ]:turf?[
    [[0,-.055,0],[.025,.28,-.02],[.01,.62,-.09],[-.04,.83,-.29]],
    [[-.05,-.04,.03],[-.17,.21,.085],[-.25,.42,.04],[-.26,.55,-.10]],
    [[.06,-.05,-.04],[.19,.25,-.035],[.26,.51,-.13],[.24,.69,-.26]],
  ]:[
    [[0,-.045,0],[-.045,.116,.30],[.02,.184,.58],[.16,.20,.91]],
    [[-.045,.116,.30],[-.23,.132,.39],[-.38,.17,.53],[-.44,.22,.70]],
    [[.02,.184,.58],[.21,.19,.61],[.35,.244,.68],[.43,.267,.77]],
  ]
  const pos=[],offset=[],uv=[],index=[]
  function vertex(p,d,t,tip,buried){
    pos.push(...p);offset.push(...d,buried);uv.push(t,tip);return uv.length/2-1
  }
  const axis=turf?new T.Vector3(0,0,1):new T.Vector3(0,1,0)
  for(const [j,path] of paths.entries()){
    const points=path.map(p=>new T.Vector3(...p))
    const scale=[1,.86,.78][j]
    const frames=points.map((p,i)=>{
      const f=points[Math.min(3,i+1)].clone().sub(points[Math.max(0,i-1)]).normalize()
      const side=f.clone().cross(axis).normalize()
      return {f,side,lift:side.clone().cross(f)}
    })
    if(!blades){
      for(let i=0;i<=3;i++){
        const {side,lift}=frames[i],r=scale*(fan?[.009,.022,.048,.008]:[.024,.051,.063,.012])[i]
        const k=uv.length/2
        for(let a=0;a<3;a++){
          const angle=a*2*Math.PI/3+.41*i+.76*j
          vertex(points[i],side.clone().multiplyScalar(r*Math.cos(angle)).addScaledVector(lift,r*Math.sin(angle)*(turf?.94:.52)),i/3,0,!i&&(fan||turf||!j)?1:0)
          if(i){const b=(a+1)%3;index.push(k+a-3,k+b-3,k+a,k+a,k+b-3,k+b)}
        }
      }
    }else{
      for(let i=0;i<10;i++){
        const t=.22+.76*(1-((9-i)/9)**1.32),seg=Math.floor(t*3)
        const {f,side,lift}=frames[seg],p=points[seg].clone().lerp(points[seg+1],t*3-seg)
        const a=turf?2.40*i+j:Math.PI*(i%2)+(fan?.06:.32)*Math.sin(i*1.76+j)
        const outward=side.clone().multiplyScalar(Math.cos(a)).addScaledVector(lift,Math.sin(a))
        const tip=f.clone().multiplyScalar(fan?.041:turf?.104:.058)
          .addScaledVector(outward,fan?.058*(.60+.4*t):(.104-.053*t)*(turf?1:1.21))
          .addScaledVector(axis,fan?.003:turf?-.023:.027).multiplyScalar(scale)
        const width=turf?f.clone().cross(outward).multiplyScalar(scale*.022):lift.clone().cross(tip).setLength(scale*(fan?.027:.034))
        const rim=tip.clone().multiplyScalar(fan?.74:turf?.44:.51).addScaledVector(turf?outward:lift,(fan?.008:.021)*scale)
        const buried=fan||turf||!j?Math.max(0,1-3*t):0
        const k=vertex(p,[0,0,0],t,0,buried)
        vertex(p,rim.clone().sub(width),t,.48,buried)
        vertex(p,rim.add(width),t,.48,buried)
        vertex(p,tip,t,1,buried)
        index.push(k,k+1,k+3,k,k+3,k+2)
      }
    }
  }
  return {pos,offset,uv,index}
}
function tuft(blades){
  const mat=form(0,blades),turf=form(1,blades),fan=form(2,blades)
  const g=new T.InstancedBufferGeometry()
  const attr=(name,data,n)=>g.setAttribute(name,new T.Float32BufferAttribute(data,n))
  attr('position',mat.pos,3);attr('bladeOffset',mat.offset,4)
  attr('turfPosition',turf.pos,3);attr('turfOffset',turf.offset,4);attr('uv',mat.uv,2)
  // Signed 8-bit displacement components packed exactly into one float.
  // The third form needs only one extra stream, staying within eight.
  const mini=[],byte=x=>Math.round(128+255*x)
  for(let i=0;i<fan.pos.length/3;i++){
    const k=i*4;mini.push(...fan.pos.slice(i*3,i*3+3),byte(fan.offset[k])+256*byte(fan.offset[k+1])+65536*byte(fan.offset[k+2]))
  }
  attr('fanShape',mini,4);g.setIndex(mat.index);return g
}

const vertex = fallsLightGLSL + rainFieldGLSL + waterShelterGLSL + `
uniform vec4 fallSpray[3];
uniform float focal;
attribute vec4 root,faceSeed;
attribute vec3 turfPosition;
attribute vec4 bladeOffset,turfOffset,fanShape;
varying vec3 point,shelter;
varying vec4 growth;
void main(){
 vec3 n=faceSeed.xyz,p=root.xyz;
 float seed=fract(faceSeed.w),kind=floor(faceSeed.w/256.);
 float turf=1.-abs(kind-1.),fan=step(1.5,kind);
 float lip=(floor(faceSeed.w)-256.*kind)/255.;
 float spray=max(wallSpray(p,n,fallSpray[0]),max(wallSpray(p,n,fallSpray[1]),wallSpray(p,n,fallSpray[2])));
 spray=max(spray,max(wallRunoff(p,fallSpray[0]),wallRunoff(p,fallSpray[1])));
 spray=max(spray,.67*bankMist(p,n,fallSpray[0],fallSpray[1],fallSpray[2]));
 float wet=smoothstep(.055,.72,max(spray,siteWeather(p.xz).y));
 vec3 flow=vec3(-.5,-1.,0.);
 vec3 tangent=flow-n*dot(n,flow);
 if(dot(tangent,tangent)<.001)tangent=vec3(0.,0.,1.);
 tangent=normalize(tangent);
 vec3 side=cross(n,tangent);
 float angle=(seed-.5)*mix(6.283,1.28,max(lip,turf*.82));
 vec3 along=cos(angle)*tangent+sin(angle)*side;
 float px=focal*root.w/max(.001,-(viewMatrix*vec4(p,1.)).z);
 float shoot=fan>0.?smoothstep(3.,5.,px):root.w>${matureAt}?smoothstep(${silhouetteAt},4.,px):smoothstep(${stemsAt}.,9.,px);
 float blade=step(.01,uv.y);
 vec3 stem=mix(position,turfPosition,turf);
 vec4 shape=mix(bladeOffset,turfOffset,turf);
 if(fan>0.){
   stem=fanShape.xyz;
   vec3 codes=floor(fanShape.www/vec3(1.,256.,65536.));
   shape=vec4((mod(codes,256.)-128.)/255.,max(0.,1.-3.*uv.x));
 }
 vec3 d=shape.xyz;
 float envelope=1.+.84*(1.-smoothstep(3.,14.,px));
 d*=mix(envelope,(.75+.35*wet)*smoothstep(mix(12.,7.,fan),mix(18.,10.,fan),px),blade);
 vec3 arc=stem+d;
 arc.x*=mix(.79,1.18,fract(seed*17.))*(seed<.5?-1.:1.);
 arc.x+=arc.z*(fract(seed*7.)-.5)*.32;
 arc.z*=mix(.84,1.16,fract(seed*11.));
 arc.y*=mix(.87,1.12,fract(seed*13.));
 vec3 delta=arc.x*cross(n,along)+arc.y*n+arc.z*along;
 delta.y-=wet*(.06+.13*lip)*arc.z*(1.-turf);
 point=p+shoot*(root.w*delta-mix(.0016,.0006,fan)*shape.w*n);
 shelter=waterShelter(p);
 growth=vec4(uv,wet,.8*seed+kind*1.2);
 gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
}`

const fragment = first + sprayLightGLSL + mossHabitatGLSL + `
varying vec3 point,shelter;
varying vec4 growth;
void main(){
 vec3 v=normalize(cameraPosition-point);
 vec3 f=cross(dFdx(point),dFdy(point));
 vec3 n=f*inversesqrt(max(1.e-24,dot(f,f)));
 if(dot(n,v)<0.)n=-n;
 float wet=growth.z;
 float tip=.52*growth.x+.48*growth.y;
 float kind=floor(growth.w/1.2),turf=1.-abs(kind-1.);
 vec3 pigment=mossColor(.32+.425*(growth.w-kind*1.2)+.32*growth.x,tip,wet);
 pigment*=mix(vec3(1.06,.77,.68),vec3(1.),smoothstep(.04,.50,growth.x));
 pigment*=mix(vec3(1.),vec3(1.10,1.04,1.21),turf*tip);
 pigment*=mix(vec3(1.),vec3(1.15,1.07,.83),step(1.5,kind)*tip);
 float lit=visibility(point,n,skyAccess(shelter,vec2(0.)));
 vec3 fill=ambient*sprayFill(shelter,n);
 vec3 col=pigment*(.44+.56*growth.x)*(fill+direct*lit*(.12+.88*sat(dot(n,sun))));
 col+=wet*tip*(direct*lit*ggx(n,v,.32,.0204)+fill*.065*pow(1.-sat(dot(n,v)),4.));
 gl_FragColor=vec4(storeLight(mist(col,point)),1.);
}`

function batch(world, material, blades) {
  const g = tuft(blades)
  const attribute = () => new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(T.DynamicDrawUsage)
  const root = attribute(), face = attribute()
  g.setAttribute('root', root)
  g.setAttribute('faceSeed', face)
  const mesh = new T.Mesh(g, material)
  mesh.frustumCulled = mesh.visible = false
  mesh.userData.moving = true
  g.instanceCount = 0
  world.add(mesh)
  const previous = []
  let count = 0, dirty = capacity
  return {
    mesh,
    add(item) {
      const i = count++
      if (previous[i] === item) return
      previous[i] = item
      dirty = Math.min(dirty, i)
      const { point, size, normal, edge, seed } = item
      root.setXYZW(i, point.x, point.y, point.z, size)
      face.setXYZW(i, normal.x, normal.y, normal.z, (item.fan?512:item.upright?256:0)+Math.round(edge*255)+seed/256)
    },
    finish() {
      changedItems(root, count, dirty)
      changedItems(face, count, dirty)
      g.instanceCount = count
      mesh.visible = count > 0
      count = 0
      dirty = capacity
    },
  }
}

export function mossShoots(world, uniforms, request = fetch) {
  const focal = { value: 0 }
  const material = new T.ShaderMaterial({
    uniforms: { ...uniforms, focal }, vertexShader: vertex, fragmentShader: fragment, side: T.DoubleSide,
  })
  const stems = batch(world, material, false), leaves = batch(world, material, true)
  const controller = new AbortController()
  let select, pending, retry = 0
  async function load() {
    try {
      const file = 'moss-roots.bin'
      const response = await request(globalThis.anuaFiles?.[file] ?? './assets/' + file, { signal: controller.signal })
      if (!response.ok) throw Error('Missing spring moss')
      const roots=mossRoots(await response.arrayBuffer())
      const outer=detailClusters(roots.filter(r=>r.size>matureAt),1.7,silhouetteAt)
      const inner=detailClusters(roots.filter(r=>r.size<=matureAt&&!r.fan),1.7,stemsAt)
      const fans=detailClusters(roots.filter(r=>r.fan),1.7,3)
      select=(camera,view,focal,emit)=>{
        outer(camera,view,focal,emit);inner(camera,view,focal,emit);fans(camera,view,focal,emit)
      }
    } catch {
      retry = performance.now() + 10000
    } finally {
      pending = null
    }
  }
  function emit(item, pixels) {
    stems.add(item)
    if (pixels > (item.fan?7:leavesAt)) leaves.add(item)
  }
  return {
    stems: stems.mesh, leaves: leaves.mesh,
    get ready() { return pending },
    update(camera, view, height) {
      const p = camera.position
      if ((p.x-14.5)**2 + (p.y-1.4)**2 + (p.z-22)**2 < 9**2) {
        if (select) {
          focal.value = .5 * height * Math.abs(camera.projectionMatrix.elements[5])
          select(camera, view, focal.value, emit)
        } else if (!pending && performance.now() >= retry) pending = load()
      }
      stems.finish()
      leaves.finish()
    },
    dispose() { controller.abort() },
  }
}
