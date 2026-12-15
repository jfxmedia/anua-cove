import * as T from 'three'
import { changedItems } from './dynamic-attributes.js'
import { rng } from './coast.js'
import { radianceGLSL } from './radiance.js'

// A short burst of air trapped on the swimmer at entry, then small,
// intermittent releases. Each bubble ends at the moving free surface.
export function diveBubbles(world, uniforms, swash) {
  const max = 104
  const geometry = new T.BufferGeometry()
  const position = new T.BufferAttribute(new Float32Array(max * 3), 3)
  const radius = new T.BufferAttribute(new Float32Array(max), 1)
  geometry.setAttribute('position', position)
  geometry.setAttribute('radius', radius)
  const particles = new T.Points(
    geometry,
    new T.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `
 attribute float radius;
 uniform vec2 size;
 varying float coverage;
 void main(){
    vec4 p=projectionMatrix*viewMatrix*vec4(position,1.);
    gl_Position=p;
    float diameter=size.y*projectionMatrix[1][1]*radius/max(.01,p.w);
    gl_PointSize=clamp(diameter,1.15,16.);
    coverage=smoothstep(.15,1.56,diameter)*smoothstep(.14,.42,p.w);
 }`,
      fragmentShader:
        radianceGLSL +
        `
 varying float coverage;
 uniform vec3 ambient,direct,sun;
 uniform float darkness;
 void main(){
   vec2 q=2.*gl_PointCoord-1.;
   float r=dot(q,q);
   if(r>1.)discard;
   vec3 n=vec3(q.x,-q.y,sqrt(1.-r));
   vec3 L=mat3(viewMatrix)*sun;
   float glint=pow(max(0.,dot(n,normalize(L+vec3(.0,.0,1.)))),16.);
   float rim=smoothstep(.3,.8,r);
   vec3 c=vec3(.012,.047,.052)*(1.-.96*darkness)+ambient*rim+direct*(glint+.053*rim);
   gl_FragColor=vec4(storeLight(c),coverage*(.17+rim*.47+glint*.29)*(1.-smoothstep(.86,1.,r)));
 }`,
    }),
  )
  particles.frustumCulled = false
  particles.visible = false
  world.add(particles)
  let seed = rng(4023),
    last = -10,
    under = false,
    next = 0,
    total = 0
  const live = []
  function reset() {
    last = -10
    under = false
    next = 0
    total = 0
    live.length = 0
    particles.visible = false
    seed = rng(4023)
  }
  function step(t, p) {
    if (t < last) reset()
    last = t
    const immersed = p.swimming && p.waterY - p.y > 0.095
    if (immersed && (!under || t > next)) {
      const count = under ? 3 + Math.floor(seed() * 7) : 26
      for (let i = 0; i < count && live.length < max; i++) {
        const q = seed() * 6.283,
          r = 0.0016 + 0.0063 * seed() ** 2
        const side = under ? 0.058 : 0.28
        const ahead = under ? 0.56 : 0.26
        live.push({
          x: p.x - ahead * Math.sin(p.heading) + Math.cos(q) * side * seed(),
          y: p.y - 0.063 - 0.15 * seed(),
          z: p.z - ahead * Math.cos(p.heading) + Math.sin(q) * side * seed(),
          t,
          q,
          r,
          vertical: 0.129 + r * 19,
          dx: p.vx * 0.107,
          dz: p.vz * 0.107,
        })
        total++
      }
      next = t + 0.29 + seed() * 0.64
    }
    under = immersed
    let kept = 0
    for (const b of live) {
      const age = t - b.t,
        k = 1 - Math.exp(-age * 3)
      const x = b.x + b.dx * k + 0.029 * age + 0.019 * Math.sin(b.q + age * 12)
      const z = b.z + b.dz * k + 0.018 * Math.cos(b.q + age * 9)
      const y = b.y + age * b.vertical
      if (age >= 4.7 || y >= swash.level(x, z, t) - b.r) continue
      position.setXYZ(kept, x, y, z)
      radius.setX(kept, b.r * Math.min(1, (4.7 - age) * 2))
      live[kept++] = b
    }
    live.length = kept
    particles.visible = kept > 0
    if (!kept) return
    geometry.setDrawRange(0, kept)
    changedItems(position, kept)
    changedItems(radius, kept)
  }
  return {
    step,
    reset,
    get total() {
      return total
    },
  }
}
