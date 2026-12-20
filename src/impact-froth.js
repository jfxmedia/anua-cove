import * as T from 'three'
import { first } from './atmosphere.js'
import { clamp, rng, smooth } from './coast.js'
import { changedItems } from './dynamic-attributes.js'
import { seaDefines, seaMapsGLSL } from './material-arrays.js'
import { sheetReliefGLSL } from './foam-relief.js'

// One instanced draw for nearby impacts. Eight arched films share each hit.
const limit = 24
const lobes = 8
const vertex = `
attribute vec4 packet,origin,impact,bed;
varying vec3 point,detail;
varying float coverage;
void main(){
 vec2 axis=impact.xy, tangent=vec2(-axis.y,axis.x);
 float speed=impact.z;
 bool wall=impact.w<0.;
 float seed=abs(impact.w);
 vec3 r=fract(packet.yzw+seed*vec3(.73,1.41,3.17));
 float age=max(0.,origin.w-.075*r.z);
 // All vertices in this lobe share a birth time and fade.
 if(age<=0. || age>=.38){
   gl_Position=vec4(2.,2.,2.,1.);
   return;
 }
 float lift=(.42+.95*speed)*(.67+.55*r.y)*(wall?1.17:1.);
 float flight=clamp(4.905*age/lift,0.,1.);
 float travel=age/(1.+2.4*age);
 float height=max(0.,age*(lift-4.905*age));
 float stride=wall?.81:1.;
 float side=packet.x+(r.x-.5)*.21;
 float outflow=wall?.19+.81*r.x:2.*r.x-1.;
 float along=side*(.126+.094*speed+.28*travel)*stride+travel*(r.y-.5)*.42;
 float across=outflow*(.022+travel*(.26+.48*speed));
 // An arched film rises, rolls over and flattens. Its material UVs
 // stretch with it so the holes stay attached to the film.
 float u=position.x,v=position.y;
 float lip=1.-u*u;
 float arch=4.*v*(1.-v);
 float twist=sin(7.*u+9.*r.y+3.*v);
 float width=(.034+.044*speed)*(.64+.65*r.x+.47*flight);
 along+=width*u+.021*arch*twist;
 across+=(v-.5)*width*(.86+1.31*flight)*(.21+.79*lip)+outflow*arch*.038+.013*twist;
 float top=(.012+height*(1.+.22*twist))*arch*lip-.004;
 detail=vec3(vec2(u*.16,v*.27)+r.xy,-arch*lip);
 float edge=arch*lip*(.73+.22*twist);
 vec2 offset=tangent*along+axis*across;
 // Settle onto the current surface. Airborne tips keep their inertia
 // when the wave rises underneath or drains past the takeoff height.
 float base=origin.y+clamp(dot(offset,bed.xy),-.055,.055);
 float airborne=smoothstep(.006,.048,top);
 float y=base+top+airborne*clamp(bed.z-base,-.04,.04);
 point=vec3(origin.x+offset.x,y,origin.z+offset.y);
 gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
 coverage=bed.w*edge*smoothstep(0.,.028,age)*(1.-smoothstep(.17,.38,age));
}`

const fragment =
  first +
  seaMapsGLSL +
  sheetReliefGLSL +
  `
uniform sampler2D depth;
uniform float foamAmount;
varying vec3 point,detail;
varying float coverage;
void main(){
 if(gl_FragCoord.z>texelFetch(depth,ivec2(gl_FragCoord.xy),0).r)discard;
 float alpha=coverage*min(1.,foamAmount);
 vec3 normal=cross(dFdx(point),dFdy(point));
 vec3 pores=foamAt(detail.xy).rgb;
 float web=smoothstep(.29,.61,pores.g+.42*pores.b-.11*detail.z);
 float filmAlpha=alpha*(.08+.72*web);
 vec3 caps=sheetRelief(point,detail.xy,web*sat(alpha),filmAlpha>=.012);
 alpha=filmAlpha*caps.x;
 vec3 n=normalize(normal+vec3(0.,1e-10,0.));
 float light=(.27+.33*abs(dot(n,sun))+.32*web+.12*pores.r)*caps.y;
 float flash=caps.z;
 if(alpha<.012)discard;
 float lit=visibility(point,vec3(0.,1.,0.));
 vec3 color=(ambient*vec3(.87,.94,1.)+direct*lit*.63)*light+direct*lit*flash;
 gl_FragColor=vec4(storeLight(color),alpha);
}`

export function impactFroth(scene, params, shore) {
  const geometry = new T.InstancedBufferGeometry()
  const random = rng(415)
  const coords = [],
    packets = [],
    indices = []
  for (let i = 0; i < lobes; i++) {
    const group = [(2 * (i + 0.5)) / lobes - 1, random(), random(), random()]
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 5; col++) {
        const j = coords.length / 3
        coords.push(col / 2 - 1, row / 4, 0)
        packets.push(...group)
        if (col && row) indices.push(j - 6, j - 5, j, j - 6, j, j - 1)
      }
    }
  }
  geometry.setIndex(indices)
  geometry.setAttribute('position', new T.Float32BufferAttribute(coords, 3))
  geometry.setAttribute('packet', new T.Float32BufferAttribute(packets, 4))
  function field(name) {
    const a = new T.InstancedBufferAttribute(new Float32Array(limit * 4), 4)
    geometry.setAttribute(name, a.setUsage(T.DynamicDrawUsage))
    return a
  }
  const origin = field('origin'),
    impact = field('impact'),
    bed = field('bed')
  const material = new T.ShaderMaterial({
    uniforms: params,
    defines: seaDefines(params),
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
  })
  material.forceSinglePass = true
  const mesh = new T.Mesh(geometry, material)
  mesh.name = 'Impact froth'
  mesh.renderOrder = 2
  mesh.frustumCulled = false
  scene.add(mesh)
  const hits = []
  const bounds = new T.Sphere()
  let time, eye
  function reset() {
    time = -Infinity
    geometry.instanceCount = hits.length = 0
    mesh.visible = false
  }
  reset()
  function begin(t, p) {
    if (t < time) reset()
    time = t
    eye = p
    for (let i = hits.length - 1; i >= 0; i--) if (t - hits[i].t >= 0.455) hits.splice(i, 1)
  }
  function add(hit, wall, strength, vx, vz) {
    const { x, y, z, t, nx, nz } = hit
    if (strength < 0.13 || hits.length >= limit) return
    if (eye && (x - eye.x) ** 2 + (z - eye.z) ** 2 >= 36) return
    // The coarse rock sensor and the scanned face can see the same impact.
    if (hits.some((a) => t - a.t < 0.12 && (x - a.x) ** 2 + (z - a.z) ** 2 < 0.04)) return
    const phase = 1 + Math.abs((17.1 * x + 3.71 * z + 2.13 * t) % 1)
    hits.push({ x, y, z, t, nx, nz, vx, vz, strength, seed: wall ? -phase : phase })
  }
  function burst(hit) {
    const { wall, power, nx, nz, along = 0, drift = 0 } = hit
    const strength = Math.sqrt(clamp(power))
    const push = wall ? 0.29 * strength : drift + 0.48 * (hit.roll ?? 0)
    add(hit, wall, strength, nx * push - nz * along, nz * push + nx * along)
  }
  function rock(f) {
    add(f, true, f.fade, f.vx, f.vz)
  }
  function draw(p, view) {
    let n = 0
    for (const h of hits) {
      const age = time - h.t
      const x = h.x + age * h.vx,
        z = h.z + age * h.vz
      const d2 = (x - p.x) ** 2 + (z - p.z) ** 2
      if (d2 >= 36) continue
      bounds.center.set(x, h.y, z)
      bounds.radius = 0.8
      if (view && !view.intersectsSphere(bounds)) continue
      // The backwash can expose the bed before the film settles.
      let wet = 1
      if (h.seed > 0 && age > 0.14) {
        const pool = shore.local?.(x, z)
        const i = pool?.index(x, z)
        if (i >= 0 && pool.model.depth[i] < 0.003) wet -= smooth(0.14, 0.23, age)
        if (!wet) continue
      }
      const y = shore.level(x, z, time)
      const dx = (shore.level(x + 0.085, z, time) - shore.level(x - 0.085, z, time)) / 0.17
      const dz = (shore.level(x, z + 0.085, time) - shore.level(x, z - 0.085, time)) / 0.17
      const fade = wet * smooth(0.1, 0.48, h.strength) * (1 - smooth(16, 36, d2))
      origin.setXYZW(n, x, y, z, age)
      impact.setXYZW(n, h.nx, h.nz, h.strength, h.seed)
      bed.setXYZW(n, dx, dz, h.y, fade)
      n++
    }
    changedItems(origin, n)
    changedItems(impact, n)
    changedItems(bed, n)
    geometry.instanceCount = n
    mesh.visible = n > 0
  }
  return { begin, burst, rock, draw, reset }
}
