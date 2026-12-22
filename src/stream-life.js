// A small, bounded population follows the actual velocity field. Surface
// flecks can turn upstream. Bubbles rise out of the vent, then disperse.
// Both draw in the world depth pass so the pool refracts submerged bubbles
// and a foreground rock hides them.
import * as T from 'three'
import { changedItems } from './dynamic-attributes.js'
import { first } from './atmosphere.js'
import { rng, clamp, smooth } from './coast.js'
import { vent, section } from './spring-layout.js'
const { sin, cos, PI, max, hypot } = Math

export function streamLife(world, params, spring) {
  const m = spring.model
  const count = 330,
    leafCount = 8
  const grains = new Float32Array(3 * count),
    sizes = new Float32Array(2 * count)
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.BufferAttribute(grains, 3))
  g.setAttribute('drop', new T.BufferAttribute(sizes, 2))
  const points = new T.Points(
    g,
    new T.ShaderMaterial({
      uniforms: params,
      transparent: true,
      depthWrite: false,
      vertexShader: `
 uniform vec2 size;
 attribute vec2 drop;
 varying vec3 p;
 varying float alpha;
 void main(){
  p=position;
  vec4 q=projectionMatrix*viewMatrix*vec4(p,1.);
  float width=drop.x*size.y*projectionMatrix[1][1]/max(.05,q.w);
  gl_PointSize=clamp(width,1.1,16.);
  alpha=drop.y*smoothstep(.15,1.7,width);
  gl_Position=q;
 }`,
      fragmentShader:
        first +
        `
 varying vec3 p;
 varying float alpha;
 void main(){
  vec2 uv=2.*gl_PointCoord-1.;
  float r=dot(uv,uv);
  if(r>1.)discard;
  float rim=smoothstep(.23,.83,r);
  float pin=exp(-10.*dot(uv+.29,uv+.29));
  vec3 lighting=ambient*.66+direct*(.64*visibility(p,vec3(0.,1.,0.)));
  gl_FragColor=vec4(storeLight(lighting*(.19+.41*rim+1.35*pin)),alpha*(.29+.43*rim+.53*pin));
 }`,
    }),
  )
  points.frustumCulled = false
  world.add(points)
  const blades = new T.PlaneGeometry(1, 1, 4, 10)
  const leaves = new T.InstancedMesh(
    blades,
    new T.ShaderMaterial({
      uniforms: params,
      side: T.DoubleSide,
      vertexShader: `
   varying vec3 p;
   varying vec2 st;
   void main(){
    st=vec2(.51)+uv*.48;
    float edge=pow(max(.0001,sin(3.141593*uv.y)),.67)*(1.12-.25*uv.y);
    vec3 q=vec3(position.x*edge+.049*sin(uv.y*4.3),.067*abs(position.x)*edge+.27*position.y*position.y,position.y);
    p=(instanceMatrix*vec4(q,1.)).xyz;
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
   }`,
      fragmentShader:
        first +
        `
   uniform sampler2D bladeAtlas;
   varying vec3 p;
   varying vec2 st;
   void main(){
    vec4 leaf=texture2D(bladeAtlas,st);
    if(leaf.a<.42) discard;
    float light=visibility(p,vec3(0.,1.,0.));
    vec3 tint=linearize(leaf.rgb)*vec3(.72,.71,.56);
    vec3 col=tint*(ambient*.48+direct*max(.0,sun.y)*light);
    gl_FragColor=vec4(storeLight(mist(col,p)),1.);
   }`,
    }),
    leafCount,
  )
  leaves.frustumCulled = false
  world.add(leaves)
  const obj = new T.Object3D()
  let random, last, active
  const pieces = Array.from({ length: leafCount + count }, (_, i) => ({
    i,
    leaf: i < leafCount,
    vent: i >= leafCount && i < 108,
  }))
  function spawn(a, warm) {
    const seed = random(),
      angle = random() * 2 * PI
    a.age = 0
    a.spin = angle
    a.size = a.leaf ? 0.078 + 0.065 * seed : 0.0011 + 0.0038 * seed
    a.rise = 0.215 + random() * 0.28
    if (a.leaf) {
      a.life = 54 + random() * 19
      a.z = warm ? 1.55 + a.i * 1.52 : 12.68 + random() * 0.76
      a.x = section(a.z) + (random() - 0.5) * (warm ? 0.63 : 0.97)
    } else if (a.vent) {
      a.life = 1.67 + random() * 1.76
      const r = 0.052 + seed * 0.26
      a.x = vent[0] + cos(angle) * r
      a.z = vent[1] + sin(angle) * r
      a.depth = 0.31 + random() * 0.285
      if (warm) a.depth *= random()
    } else {
      a.life = 0.82 + random() * 2.24
      a.z = a.i % 3 === 0 ? 1.28 + random() * 11.15 : -1.93 + random() * 2.34
      a.x = section(a.z) + (random() - 0.5) * (a.z > 1 ? 1.64 : 2.71)
    }
    if (warm) a.age = random() * 0.64 * a.life
  }
  function reset() {
    random = rng(31044)
    last = -1
    active = true
    for (const a of pieces) spawn(a, true)
  }
  reset()
  function step(t, particles = true) {
    if (t < last) reset()
    const dt = last < 0 ? 0 : clamp(t - last, 0, 0.1)
    last = t
    let j = 0,
      k = 0
    // Leaves share the current but are scenery. Skip the following water
    // particles and restart them in the current stream on reactivation.
    for (const a of pieces) {
      if (!a.leaf) {
        if (!particles) break
        if (!active) spawn(a, true)
      }
      a.age += dt
      if (a.age > a.life || a.z < -3.7) spawn(a, false)
      const i = spring.index(a.x, a.z)
      if (i < 0 || m.depth[i] < 0.013) {
        spawn(a, false)
        continue
      }
      const u = spring.sample(m.u, a.x, a.z),
        v = spring.sample(m.v, a.x, a.z)
      const dx = a.x - vent[0],
        dz = a.z - vent[1]
      const lift = a.vent ? max(0, 0.58 - hypot(dx, dz)) : 0
      a.x += dt * (u + dx * lift * 1.23 + 0.019 * cos(t * 3.2 + a.spin))
      a.z += dt * (v + dz * lift * 1.23 + 0.016 * sin(t * 2.7 - a.spin))
      // Keep every path moving, but skip the wave sample and packing for
      // clear surface cells and vent bubbles still below the bed.
      let depth = 0, strength = 1
      if (a.leaf) spring.study?.flow.deflect(a, dt)
      else if (a.vent) {
        depth = a.depth = max(-0.002, a.depth - dt * a.rise)
        if (depth > m.depth[i]) continue
        strength = 0.79
      } else {
        depth = -0.002
        strength = smooth(0.012, 0.36, spring.sample(spring.foam, a.x, a.z))
        if (!strength) continue
      }
      const y = spring.level(a.x, a.z, t)
      const fade = smooth(0, 0.51, a.age) * smooth(0, 0.74, a.life - a.age)
      if (a.leaf) {
        const twist = (m.v[i + 1] - m.v[i - 1] - m.u[i + spring.w] + m.u[i - spring.w]) / (2 * spring.dx)
        a.spin += dt * (clamp(twist * 0.6, -1.35, 1.35) + 0.12 * cos(a.i + t))
        obj.position.set(a.x, y + 0.004, a.z)
        obj.rotation.set(0.035 * sin(t * 3 + a.i), a.spin, 0.044 * cos(t * 4 + a.i))
        obj.scale.set(0.43, 1, 1).multiplyScalar(a.size * fade)
        obj.updateMatrix()
        leaves.setMatrixAt(k++, obj.matrix)
      } else {
        grains[3 * j] = a.x
        grains[3 * j + 1] = y - depth
        grains[3 * j + 2] = a.z
        sizes[2 * j] = a.size
        sizes[2 * j + 1] = fade * strength
        j++
      }
    }
    active = particles
    g.setDrawRange(0, j)
    changedItems(g.attributes.position, j)
    changedItems(g.attributes.drop, j)
    leaves.count = k
    changedItems(leaves.instanceMatrix, k)
  }
  return { reset, step, leaves, points }
}
