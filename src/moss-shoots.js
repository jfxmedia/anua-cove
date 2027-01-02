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
    const size = .006 + .005 * cover + .007 * ((seed * 71) % 256) / 256 + .006 * edge
    roots.push({ point, size, normal, edge, seed })
  }
  return roots
}

// Two nested levels share the same arch. The blades attach at interpolated
// stem centres so their bases stay on the stem even under a heavy film.
function tuft(blades) {
  const pos = [], offset = [], uv = [], index = []
  function vertex(p, d, t, tip) {
    pos.push(p.x, p.y, p.z)
    offset.push(...d)
    uv.push(t, tip)
    return uv.length / 2 - 1
  }
  for (let j = 0; j < 3; j++) {
    const side = [0, -.48, .39][j], height = [1, .76, .83][j], lean = [.78, .41, -.32][j]
    const points = [0, 1/3, 2/3, 1].map(t =>
      new T.Vector3(side*t, height*t*(1.65-1.12*t)-.055, lean*t*t))
    if (!blades) {
      for (let i = 0; i <= 3; i++) {
        const r = .031 - .007*i, p = points[i]
        const tangent = points[Math.min(i+1,3)].clone().sub(points[Math.max(i-1,0)]).normalize()
        const axis = new T.Vector3(1,0,0).cross(tangent).normalize()
        const width = tangent.clone().cross(axis)
        const k = vertex(p, width.clone().multiplyScalar(r), i/3, 0)
        for (const sign of [-1,1])
          vertex(p, width.clone().multiplyScalar(-.5*r).addScaledVector(axis, sign*.866*r), i/3, 0)
        if (i) for (let a = 0; a < 3; a++) {
          const b = (a+1)%3
          index.push(k+a-3,k+b-3,k+a, k+a,k+b-3,k+b)
        }
      }
    } else {
      for (let i = 0; i < 10; i++) {
        const t = .19 + .088*i, seg = Math.floor(t*3)
        const p = points[seg].clone().lerp(points[seg+1], t*3-seg)
        const x = (i%2 ? 1 : -1)*(.095-.025*t), z = .038*Math.cos(i*2+j)
        const k = vertex(p, [0,0,0], t, 0)
        vertex(p, [x*.58,.048,z-.031], t, .52)
        vertex(p, [x*.58,.048,z+.031], t, .52)
        vertex(p, [x,.097-.053*t,z+.057*lean], t, 1)
        index.push(k,k+1,k+2, k+1,k+3,k+2)
      }
    }
  }
  const g = new T.InstancedBufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('bladeOffset', new T.Float32BufferAttribute(offset, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  return g
}

const vertex = fallsLightGLSL + rainFieldGLSL + waterShelterGLSL + `
uniform vec4 fallSpray[3];
uniform float focal;
attribute vec4 root,faceSeed;
attribute vec3 bladeOffset;
varying vec3 point,shelter;
varying vec4 growth;
void main(){
 vec3 n=faceSeed.xyz,p=root.xyz;
 float seed=fract(faceSeed.w),lip=floor(faceSeed.w)/255.;
 float spray=max(wallSpray(p,n,fallSpray[0]),max(wallSpray(p,n,fallSpray[1]),wallSpray(p,n,fallSpray[2])));
 spray=max(spray,max(wallRunoff(p,fallSpray[0]),wallRunoff(p,fallSpray[1])));
 spray=max(spray,.67*bankMist(p,n,fallSpray[0],fallSpray[1],fallSpray[2]));
 float wet=smoothstep(.055,.72,max(spray,siteWeather(p.xz).y));
 vec3 flow=vec3(-.5,-1.,0.);
 vec3 tangent=flow-n*dot(n,flow);
 if(dot(tangent,tangent)<.001)tangent=vec3(0.,0.,1.);
 tangent=normalize(tangent);
 vec3 side=cross(n,tangent);
 float angle=(seed-.5)*mix(6.283,1.28,lip);
 vec3 along=cos(angle)*tangent+sin(angle)*side;
 float px=focal*root.w/max(.001,-(viewMatrix*vec4(p,1.)).z);
 float shoot=smoothstep(${stemsAt}.,9.,px);
 float blade=step(.01,uv.y);
 vec3 d=bladeOffset;
 d.xz*=mix(1.,.59+.65*wet,blade);
 d*=mix(1.,smoothstep(${leavesAt}.,18.,px),blade);
 vec3 arc=position+d;
 arc.z*=.72+.62*lip;
 // Piecewise linear sag follows the same three joints as the stem.
 float sag=(uv.x+2.*max(0.,uv.x-1./3.)+2.*max(0.,uv.x-2./3.))/3.;
 vec3 delta=arc.x*cross(n,along)+arc.y*n+arc.z*along;
 delta.y-=(.055+.16*lip)*wet*sag;
 point=p+root.w*shoot*delta;
 shelter=waterShelter(p);
 growth=vec4(uv,wet,seed);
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
 vec3 pigment=mossColor(.32+.34*growth.w+.32*growth.x,tip,wet);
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
      face.setXYZW(i, normal.x, normal.y, normal.z, Math.round(edge*255) + seed/256)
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
      select = detailClusters(mossRoots(await response.arrayBuffer()), 1.7, stemsAt)
    } catch {
      retry = performance.now() + 10000
    } finally {
      pending = null
    }
  }
  function emit(item, pixels) {
    stems.add(item)
    if (pixels > leavesAt) leaves.add(item)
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
