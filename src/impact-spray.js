import * as T from 'three'
import { first } from './atmosphere.js'
import { clamp, rng } from './coast.js'
import { changedItems } from './dynamic-attributes.js'

// One instance per impact. The static quads sample the fringe of a
// spreading jet. Only the larger drops in water.js feed momentum back
// into the simulation. These small drops are ballistic until re-entry.
const grains = 128
const limit = 32
const fringeLimit = 4
const vertex = `
attribute vec4 grain,source,jet,fan;
uniform vec2 size;
varying vec3 disc;
varying vec3 point;
varying float alpha;
void main(){
 // Each fan inherits a launch direction, width, lift and lateral drift.
 // Channels of the original sheet tear into narrower groups of beads.
 // A second instance on the strongest nearby jets follows six torn
 // filaments. Group launch times and velocities, then let the tips spread.
 bool fringe=fan.w>1.5;
 vec4 r=fract(grain+fan.w*vec4(1.,2.17,3.41,5.07));
 float side=2.*r.x-1.;
 float delay=.046*r.z*r.z;
 if(fringe){
   float group=floor(r.x*6.);
   float phase=fract(group*.618+fan.w);
   side=(group-2.5+.28*(r.x*6.-group-.5)+.25*(phase-.5))/3.;
   r.y=.54+.31*phase+.15*r.y;
   delay=.009+.026*phase+.011*r.z;
 }
 float lift=jet.w*(.48+.68*r.y)*(1.-.26*side*side);
 float age=max(.0,source.w-delay);
 float life=2.*lift/9.81;
 // Outside this interval the fade is exactly zero. Skip the trajectory,
 // projected shutter and lighting setup for all four corners.
 if(age<=0. || age>=life){
   gl_Position=vec4(2.,2.,2.,1.);
   return;
 }
 vec2 axis=jet.xy, tangent=vec2(-axis.y,axis.x);
 vec2 spread=tangent*side*(.28+.57*r.y)*jet.w;
 spread+=axis*(r.z-.5)*jet.z*(fringe?.46:1.);
 // The smallest beads lose lateral speed first. Differentiate the
 // same path for the streak direction, including on the way down.
 float drag=1./(1.+(fringe?2.6:0.)*age*(1.-r.w));
 vec2 drift=fan.xy+spread*drag*drag;
 point=source.xyz;
 point.xz+=tangent*side*fan.z+age*(fan.xy+spread*drag);
 point.y+=.007+age*(lift-4.905*age);
 vec4 eye=viewMatrix*vec4(point,1.);
 gl_Position=projectionMatrix*eye;
 vec3 v=mat3(viewMatrix)*vec3(drift.x,lift-9.81*age,drift.y);
 vec2 speed=v.xy+eye.xy*v.z/max(.02,gl_Position.w);
 float scale=size.y*projectionMatrix[1][1]/max(.05,gl_Position.w);
 float diameter=scale*(.0011+.0038*r.w*r.w)*min(1.,jet.w);
 if(fringe)diameter*=.78;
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
 if(fringe)alpha*=.78;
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
    const data = new T.InstancedBufferAttribute(new Float32Array((limit + fringeLimit) * 4), 4)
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
  const candidates = []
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
    hits.push({ x, y, z, t, nx, nz, lift, vx, vz, scatter, width, seed, fringe: false })
  }
  function burst(hit) {
    const { wall, power, nx, nz, along = 0, up = 0, drift = 0 } = hit
    const speed = Math.sqrt(clamp(power))
    const outward = wall ? 0.32 * speed : drift + 0.76 * (hit.roll ?? 0)
    add(
      hit,
      up + (wall ? 2.25 : 1.61) * speed,
      nx * outward - nz * along,
      nz * outward + nx * along,
      (wall ? 0.83 : 1.38) * speed,
      0.11 * speed,
    )
  }
  function spill(x, y, z, t, vx, vz, speed, power, rise = 0) {
    const hit = { x, y, z, t, nx: vx / speed, nz: vz / speed }
    add(hit, 1.46 * power + 0.68 * rise, 0.69 * vx, 0.69 * vz, 0.84 * power, 0.14 * power)
  }
  function rock(f) {
    add(f, f.lift * f.fade, f.vx, f.vz, f.spread * 2, f.width)
  }
  const bounds = new T.Sphere()
  function write(h, n, seed) {
    source.setXYZW(n, h.x, h.y, h.z, last - h.t)
    jet.setXYZW(n, h.nx, h.nz, h.scatter, h.lift)
    // Base seeds are in (-1,1). Offset and decorrelate the fringe seed.
    fan.setXYZW(n, h.vx, h.vz, h.width, seed)
  }
  function draw(p, view) {
    let n = 0
    let available = fringeLimit
    candidates.length = 0
    for (const h of hits) {
      if (h.fringe) available--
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
      write(h, n++, h.seed)
      if (h.fringe) write(h, n++, h.seed + 3.37)
      else if (age < 0.046 && h.lift >= 1.2 && d <= 16) {
        h.score = h.lift / (1 + d * 0.12)
        candidates.push(h)
      }
    }
    // Assign only during launch. Never steal a filament already in flight
    // when another impact arrives or the camera briefly turns away.
    if (available && candidates.length) {
      candidates.sort((a, b) => b.score - a.score)
      for (let i = 0; i < Math.min(available, candidates.length); i++) {
        const h = candidates[i]
        h.fringe = true
        write(h, n++, h.seed + 3.37)
      }
    }
    mesh.visible = n > 0
    geometry.instanceCount = n
    changedItems(source, n)
    changedItems(jet, n)
    changedItems(fan, n)
  }
  return { begin, burst, spill, rock, draw, reset }
}
