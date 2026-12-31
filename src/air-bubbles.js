import * as T from 'three'
import { changedItems } from './dynamic-attributes.js'
import { surveyIndex } from './shore-pages.js'
import { rng, land, smooth } from './coast.js'
import { radianceGLSL } from './radiance.js'

// A short burst of air trapped on the swimmer at entry, then small,
// intermittent releases. Each bubble ends at the moving free surface.
export function diveBubbles(world, uniforms, swash) {
  const max = 164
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
 varying float coverage, dust;
 void main(){
    vec4 p=projectionMatrix*viewMatrix*vec4(position,1.);
    gl_Position=p;
    dust=step(radius,0.);
    float diameter=size.y*projectionMatrix[1][1]*abs(radius)/max(.01,p.w);
    gl_PointSize=clamp(diameter,1.15,mix(16.,63.,dust));
    coverage=smoothstep(.15,1.56,diameter)*smoothstep(.14,.42,p.w);
 }`,
      fragmentShader:
        radianceGLSL +
        `
 varying float coverage, dust;
 uniform vec3 ambient,direct,sun;
 uniform float darkness;
 void main(){
   vec2 q=2.*gl_PointCoord-1.;
   float r=dot(q,q);
   if(r>1.)discard;
   if(dust>.5){
     vec3 sand=vec3(.44,.36,.23)*(ambient+.37*direct);
     gl_FragColor=vec4(storeLight(sand),coverage*.129*(1.-r)*(1.-r));
     return;
   }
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
  const live = [], overflow = []
  const plumes = Array.from({ length: 7 }, () => new T.Vector4())
  let random = rng(8149)
  let impacts = 0, queuedBirths = 0
  function burst(x, y, z, t, energy, dx, dz, slot = -1, foot = false, retry = false, remaining) {
    const bed = land(x, z)
    const rock = swash.rocks.at(x, z)
    const floor = rock && rock[0] < y ? Math.max(rock[1], bed) : bed
    const depth = y - floor
    const power = Math.min(1, energy)
    // Only contact with a loose bottom lifts grains. Trapped air can
    // still be driven down in deep water or over the top of a rock.
    const sand = slot >= 0 && floor === bed ? power * (1 - smooth(0.11, foot ? 0.38 : 0.53, depth)) : 0
    if (slot >= 0) plumes[slot].set(x, z, depth > 0.01 ? sand : 0, t)
    if (depth < 0.025 || power < 0.18) return
    const n = remaining ?? Math.floor((foot ? 7 : 18) * power)
    let j = 0
    for (; j < n && live.length < max - 36; j++) {
      const dust = random() < 0.45 * sand
      const q = 6.283 * random(),
        spread = 0.019 + random() * 0.078
      const r = dust ? 0.032 + random() * 0.036 : 0.0018 + 0.006 * random() ** 2
      const penetration = Math.min(depth * 0.77, 0.042 + 0.27 * power)
      // The impact first pushes air under the surface. Lose the
      // downward impulse to drag before buoyancy takes over.
      const sink = dust ? 0 : penetration * (0.18 + 0.82 * random())
      live.push({
        x: x + spread * Math.sin(q),
        z: z + spread * Math.cos(q),
        y: dust ? bed + 0.01 : y - 0.44 * sink,
        plunge: 0.56 * sink,
        t,
        q,
        r,
        dust,
        impact: true,
        vertical: dust ? 0.052 + 0.087 * random() : 0.093 + r * 21,
        dx: dx * 0.034 + spread * Math.sin(q),
        dz: dz * 0.034 + spread * Math.cos(q),
      })
      impacts++
    }
    // Waterfall impacts arrive in a fixed-tick batch before this frame's
    // bubbles have popped. Retry only rejected births after that update.
    const queued = retry ? Math.min(n - j, max - 36 - queuedBirths) : 0
    if (queued > 0) {
      overflow.push([x, y, z, t, energy, dx, dz, slot, foot, false, queued])
      queuedBirths += queued
    }
  }
  const waterfallBurst = (x, y, z, t, energy, dx, dz) => burst(x, y, z, t, energy, dx, dz, -1, false, true)
  function advect(o, dt, k) {
    const i = surveyIndex(o.x, o.z, swash.w, swash.pages)
    if (i < 0) return
    o.x += k * dt * swash.velocityX[i]
    o.z += k * dt * swash.velocityZ[i]
  }
  function reset() {
    last = -10
    under = false
    next = 0
    total = 0
    live.length = overflow.length = queuedBirths = 0
    particles.visible = false
    seed = rng(4023)
    random = rng(8149)
    impacts = 0
    for (const plume of plumes) plume.set(0, 0, 0, 0)
  }
  function step(t, p, wake) {
    if (t < last) reset()
    const dt = Math.min(0.1, t - last)
    for (const cloud of plumes) {
      if (!cloud.z) continue
      const age = t - cloud.w
      if (age > 2.65 || age < 0) {
        cloud.z = 0
        continue
      }
      const cell = surveyIndex(cloud.x, cloud.y, swash.w, swash.pages)
      if (cell < 0) continue
      const step = Math.min(age, dt) * 0.61
      cloud.x += swash.velocityX[cell] * step
      cloud.y += swash.velocityZ[cell] * step
      const rock = swash.rocks.at(cloud.x, cloud.y)
      if (rock && rock[1] > swash.level(cloud.x, cloud.y, t)) cloud.z = 0
    }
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
    let start = 0, queued = 0
    do {
      for (let i = start; i < live.length; i++) {
        const b = live[i]
        const age = t - b.t,
          k = 1 - Math.exp(-age * 3)
        if (b.impact) advect(b, Math.min(age, dt), b.dust ? 0.54 : 0.78)
        const x = b.x + b.dx * k + 0.029 * age + 0.019 * Math.sin(b.q + age * 12)
        const z = b.z + b.dz * k + 0.018 * Math.cos(b.q + age * 9)
        if (age >= 4.7) continue
        const sink = b.plunge ? b.plunge * (1 - Math.exp(-16 * age)) : 0
        const y = b.y + (b.dust ? b.vertical * k - age * 0.054 : age * b.vertical - sink)
        const surface = swash.level(x, z, t)
        if (y >= surface - (b.dust ? 0.008 : b.r)) {
          // Only air returning to open water leaves a fleck. A
          // receding wave exposing the bed must not paint the dry beach.
          if (wake && b.plunge && b.r >= 0.003 && age > 0.08 && y < surface + 0.024) {
            const stone = swash.rocks.at(x, z)
            if ((!stone || stone[0] > surface || stone[1] < y) && surface > land(x, z) + 0.012)
              wake.surface(x, z, b.r)
          }
          continue
        }
        if (b.impact) {
          const stone = swash.rocks.at(x, z)
          if (stone && stone[0] < y && stone[1] > y) continue
          const at = surveyIndex(x, z, swash.w, swash.pages)
          if (at >= 0 && y < (swash.contact.signal[at * 4 + 2] * 1.12) / 255 - 0.66) continue
        }
        position.setXYZ(kept, x, y, z)
        radius.setX(
          kept,
          b.dust ? -b.r * (0.52 + k) * (1 - smooth(0.52, 2.64, age)) : b.r * Math.min(1, (4.7 - age) * 2),
        )
        live[kept++] = b
      }
      live.length = start = kept
      if (queued === overflow.length || kept >= max - 36) break
      const source = overflow[queued++]
      const age = t - source[3]
      // This is a same-display retry, not a backlog of delayed births.
      if (age >= 0 && age < 4.7) burst(...source)
    } while (true)
    overflow.length = queuedBirths = 0
    particles.visible = kept > 0
    if (!kept) return
    geometry.setDrawRange(0, kept)
    changedItems(position, kept)
    changedItems(radius, kept)
  }
  return {
    step,
    reset,
    burst,
    waterfallBurst,
    plumes,
    particles,
    get impacts() {
      return impacts
    },
    get total() {
      return total
    },
  }
}
