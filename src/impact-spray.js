import * as T from 'three'
import { first } from './atmosphere.js'
import { clamp, rng } from './coast.js'
import { changedItems } from './dynamic-attributes.js'

// One instance per impact. The static quads sample the fringe of a
// spreading jet. Only the larger drops in water.js feed momentum back
// into the simulation. These small drops are ballistic until re-entry.
const grains = 128
const limit = 32
const vertex = `
attribute vec4 grain,source,jet,fan;
uniform vec2 size;
varying vec3 disc;
varying vec3 point;
varying float alpha;
void main(){
 // Each fan inherits a launch direction, width, lift and lateral drift.
 // Channels of the original sheet tear into narrower groups of beads.
 vec4 r=fract(grain+fan.w*vec4(1.,2.17,3.41,5.07));
 float side=2.*r.x-1.;
 float lift=jet.w*(.48+.68*r.y)*(1.-.26*side*side);
 float age=max(.0,source.w-.046*r.z*r.z);
 float life=2.*lift/9.81;
 vec2 axis=jet.xy, tangent=vec2(-axis.y,axis.x);
 vec2 drift=fan.xy+tangent*side*(.28+.57*r.y)*jet.w;
 drift+=axis*(r.z-.5)*jet.z;
 point=source.xyz;
 point.xz+=tangent*side*fan.z+age*drift;
 point.y+=.007+age*(lift-4.905*age);
 vec4 eye=viewMatrix*vec4(point,1.);
 gl_Position=projectionMatrix*eye;
 vec3 v=mat3(viewMatrix)*vec3(drift.x,lift-9.81*age,drift.y);
 vec2 speed=v.xy+eye.xy*v.z/max(.02,gl_Position.w);
 float scale=size.y*projectionMatrix[1][1]/max(.05,gl_Position.w);
 float diameter=scale*(.0011+.0038*r.w*r.w)*min(1.,jet.w);
 float pixels=clamp(diameter,1.35,11.);
 // scale is twice the pixels per metre. A fixed 5 ms shutter keeps
 // fast impacts consistent across display rates, even after a stall.
 float rate=length(speed);
 float shutter=mix(.0016,.0025,smoothstep(.55,1.8,rate));
 float exposure=min(1.35,shutter*scale*rate/pixels);
 vec2 dir=speed/max(.001,rate);
 float along=dot(dir,position.xy);
 // Interpolate signed distance along the streak for soft endpoints.
 disc=vec3(position.xy,along*min(1.,exposure));
 vec2 offset=disc.xy+dir*along*exposure;
 gl_Position.xy+=offset*pixels*gl_Position.w/size;
 alpha=smoothstep(.0,.014,age)*(1.-smoothstep(.68,1.,age/life))*
       smoothstep(.13,1.05,diameter)/(1.+.35*exposure);
 if(alpha<.003)gl_Position=vec4(2.,2.,2.,1.);
}`

const fragment =
  first +
  `
uniform sampler2D depth;
uniform vec2 size;
varying vec3 disc;
varying vec3 point;
varying float alpha;
void main(){
 float r=dot(disc.xy,disc.xy);
 if(r>=1. || gl_FragCoord.z>texture2D(depth,gl_FragCoord.xy/size).r)discard;
 float lit=visibility(point,vec3(0.,1.,0.));
 vec3 white=ambient*.93+direct*lit*(.63+.74*max(.0,1.-r-.48*disc.x+.4*disc.y));
 gl_FragColor=vec4(storeLight(white),alpha*.89*(1.-smoothstep(.36,1.,r))*(1.-.68*disc.z*disc.z));
}`

export function impactSpray(scene, params) {
  const geometry = new T.InstancedBufferGeometry()
  const index = [],
    corners = [],
    seeds = []
  const random = rng(6471)
  for (let i = 0; i < grains; i++) {
    const j = i * 4
    index.push(j, j + 1, j + 2, j + 2, j + 1, j + 3)
    const seed = [random(), random(), random(), random()]
    for (let k = 0; k < 4; k++) {
      corners.push(2 * (k & 1) - 1, (k & 2) - 1, 0)
      seeds.push(...seed)
    }
  }
  geometry.setIndex(index)
  geometry.setAttribute('position', new T.Float32BufferAttribute(corners, 3))
  geometry.setAttribute('grain', new T.Float32BufferAttribute(seeds, 4))
  function field(name) {
    const data = new T.InstancedBufferAttribute(new Float32Array(limit * 4), 4)
    geometry.setAttribute(name, data.setUsage(T.DynamicDrawUsage))
    return data
  }
  const source = field('source'),
    jet = field('jet'),
    fan = field('fan')
  const mesh = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      uniforms: params,
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
    }),
  )
  mesh.material.forceSinglePass = true
  mesh.frustumCulled = false
  mesh.name = 'Impact spray'
  mesh.renderOrder = 2
  scene.add(mesh)
  const hits = []
  let last
  function reset() {
    last = -Infinity
    hits.length = geometry.instanceCount = 0
    mesh.visible = false
  }
  reset()
  function begin(t) {
    if (t < last) reset()
    last = t
    for (let i = hits.length - 1; i >= 0; i--) {
      const h = hits[i]
      if (t - h.t >= 0.046 + (2.32 * h.lift) / 9.81) hits.splice(i, 1)
    }
  }
  function add({ x, y, z, nx, nz, t }, lift, vx, vz, scatter, width) {
    if (lift < 0.38 || hits.length === limit) return
    // A scanned boulder can also be hit by a coarser shore probe.
    if (hits.some((h) => t - h.t < 0.085 && (h.x - x) ** 2 + (h.z - z) ** 2 < 0.038)) return
    const seed = (x * 17.7 + z * 31.3 + t * 5.1) % 1
    hits.push({ x, y, z, t, nx, nz, lift, vx, vz, scatter, width, seed })
  }
  function burst(hit) {
    const { wall, power, nx, nz, along = 0, up = 0 } = hit
    const speed = Math.sqrt(clamp(power))
    const outward = wall ? 0.32 * speed : 0
    add(
      hit,
      up + (wall ? 2.25 : 1.61) * speed,
      nx * outward - nz * along,
      nz * outward + nx * along,
      (wall ? 0.83 : 1.38) * speed,
      0.11 * speed,
    )
  }
  function rock(f) {
    add(f, f.lift * f.fade, f.vx, f.vz, f.spread * 2, f.width)
  }
  const bounds = new T.Sphere()
  function draw(p, view) {
    let n = 0
    for (const h of hits) {
      const d = (h.x - p.x) ** 2 + (h.z - p.z) ** 2
      if (d > 49) continue
      // Cull whole 128-drop fans before upload. Bound the shader's
      // launch delay, ballistic apex, sideways drift and stretched beads.
      const age = last - h.t
      if (view) {
        const apex = (1.16 * h.lift) ** 2 / 19.62
        bounds.center.set(h.x + h.vx * age, h.y + apex / 2, h.z + h.vz * age)
        bounds.radius =
          0.065 +
          apex / 2 +
          h.width +
          0.046 * (Math.abs(h.vx) + Math.abs(h.vz)) +
          age * (0.85 * h.lift + 0.5 * h.scatter)
        if (!view.intersectsSphere(bounds)) continue
      }
      source.setXYZW(n, h.x, h.y, h.z, age)
      jet.setXYZW(n, h.nx, h.nz, h.scatter, h.lift)
      fan.setXYZW(n, h.vx, h.vz, h.width, h.seed)
      n++
    }
    mesh.visible = n > 0
    geometry.instanceCount = n
    changedItems(source, n)
    changedItems(jet, n)
    changedItems(fan, n)
  }
  return { begin, burst, rock, draw, reset }
}
