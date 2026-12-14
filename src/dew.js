import * as T from 'three'
import { land, rng, clamp, smooth } from './coast.js'
import { first } from './atmosphere.js'

// Keep this evaluation identical to the FLEX tip in surfaces.js.
function attachment(tip, brush, t, push, out) {
  const { x, y, z, flex, h, wind } = tip
  brush.read(x, z, push)
  const wave = Math.sin(x * 0.93 + z * 0.49 - t * 1.87) + 0.52 * Math.sin(t * 2.85 + z * 1.53 + y)
  const r = push[0] ** 2 + push[1] ** 2
  const lower = Math.min(h * 0.81, 0.38 * flex * r + Math.min(0.32, h * 0.66) * push[2])
  return out.set(
    x + push[0] * flex + 0.055 * wind * wave,
    y - lower + 0.012 * wind * wave,
    z + push[1] * flex + 0.025 * wind * wave,
  )
}
export function leafDew(world, u, size, brush, tips, deposit = () => {}) {
  const random = rng(9179)
  const drops = tips.map((tip) => ({
    tip,
    wait: 3.4 + random() * 7.7,
    seed: random(),
    radius: 0.0051 + random() * 0.0044,
    anchor: new T.Vector3(),
    last: new T.Vector3(),
    fall: new T.Vector3(),
    velocity: new T.Vector3(),
  }))
  const geo = new T.BufferGeometry()
  const xyz = new Float32Array(drops.length * 3 * 4),
    attrs = new Float32Array(xyz.length)
  for (const [key, array] of [
    ['position', xyz],
    ['bead', attrs],
  ])
    geo.setAttribute(key, new T.BufferAttribute(array, 3).setUsage(T.DynamicDrawUsage))
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { ...u, size },
    vertexShader: `
    uniform vec2 size;
    attribute vec3 bead;
    varying vec3 vPos;
    varying vec2 profile;
    void main() {
      vec4 p=viewMatrix*vec4(position,1.);
      gl_Position=projectionMatrix*p;
      float scale=bead.x*size.y*projectionMatrix[1][1]/max(.01,-p.z);
      float pixels=scale*bead.y;
      gl_PointSize=clamp(pixels,1.6,48.);
      vPos=position;
      profile=vec2(bead.y,bead.z*smoothstep(.30,1.52,scale)*(1.-smoothstep(5.,10.,-p.z)));
    }`,
    fragmentShader:
      first +
      `
    varying vec3 vPos;
    varying vec2 profile;
    void main(){
      vec2 q=gl_PointCoord*2.-1.;
      q.x*=profile.x;
      float r=dot(q,q);
      if(r>1.||profile.y<.016)discard;
      vec3 n=transpose(mat3(viewMatrix))*vec3(q.x,-q.y,sqrt(1.-r));
      vec3 v=normalize(cameraPosition-vPos);
      float sh=visibility(vPos,vec3(0.,1.,0.));
      float shine=pow(max(0.,dot(reflect(-v,n),sun)),56.);
      float glint=pow(max(0.,1.-dot(q-vec2(-.31,-.36),q-vec2(-.31,-.36))),12.);
      float lens=pow(max(0.,1.-dot(q-vec2(.1,.49),q-vec2(.1,.49))),5.);
      vec3 reflectedSky=skyColor(reflect(-v,n));
      vec3 c=vec3(.021,.052,.028)*(1.-.96*darkness)+reflectedSky*(.06+.69*r*r)+(.69*glint+.73*lens)*ambient;
      c+=direct*sh*(shine*4.+.43*glint+.17*lens);
      gl_FragColor=vec4(storeLight(c),profile.y*(.95-.31*smoothstep(.64,1.,r)));
    }`,
  })
  const points = new T.Points(geo, material)
  points.name = 'Water beads, drip tails and impacts'
  points.frustumCulled = false
  world.add(points)
  const push = [0, 0, 0]
  let previous = -1,
    count = 0
  const stats = { anchors: tips.length, released: 0, shaken: 0, falling: 0, landed: 0 }
  function emit(x, y, z, r, aspect, a) {
    const i = count++ * 3
    xyz[i] = x
    xyz[i + 1] = y
    xyz[i + 2] = z
    attrs[i] = r
    attrs[i + 1] = aspect
    attrs[i + 2] = a
  }
  function reset() {
    previous = -1
    for (const d of drops) {
      d.phase = d.seed
      d.age = -1
      d.touch = false
      d.burst = -1
    }
    Object.assign(stats, { released: 0, shaken: 0, falling: 0, landed: 0 })
  }
  reset()
  function step(t, hour) {
    if (t < previous) reset()
    if (t === previous) return
    const dt = previous < 0 ? 0 : t - previous
    previous = t
    const moisture =
      hour >= 18
        ? 0.52 + 0.48 * smooth(18, 24, hour)
        : 0.29 + 0.71 * (1 - smooth(8.7, 13.6, hour)) + 0.23 * smooth(16.1, 17.9, hour)
    count = stats.falling = 0
    for (const d of drops) {
      const a = attachment(d.tip, brush, t, push, d.anchor)
      const touch = push[2] > 0.18 || push[0] ** 2 + push[1] ** 2 > 0.3
      const shake = touch && !d.touch && d.phase > 0.28
      d.touch = touch
      d.phase += (dt * moisture) / d.wait
      if ((shake || d.phase >= 1) && d.age < 0) {
        d.phase = shake ? 0 : d.phase % 1
        d.age = 0
        d.fall.copy(a)
        d.velocity
          .subVectors(a, d.last)
          .multiplyScalar(dt > 0 && dt < 0.17 ? 0.58 / dt : 0)
          .clampLength(0, 1.63)
        d.velocity.y -= 0.15
        stats.released++
        if (shake) stats.shaken++
      }
      d.last.copy(a)
      if (d.phase > 0.05) {
        const r = d.radius * (0.42 + 0.58 * Math.sqrt(d.phase)) * Math.sqrt(moisture)
        const stretch = 1.09 + 0.64 * smooth(0.89, 1, d.phase)
        emit(a.x, a.y - r * (stretch - 0.27), a.z, r, stretch, 0.95)
      }
      if (d.age >= 0) {
        const { x, y, z } = d.fall,
          v = d.velocity,
          k = d.age
        const X = x + v.x * k + 0.067 * k * k,
          Z = z + v.z * k,
          Y = y + v.y * k - 4.905 * k * k
        const bed = land(X, Z)
        if (Y <= bed) {
          d.age = -1
          stats.landed++
          deposit(X, Z, d.radius * Math.sqrt(moisture), t)
          d.burst = 0
          d.fall.set(X, bed + 0.005, Z)
        } else {
          stats.falling++
          emit(X, Y, Z, d.radius * 0.88, 1.02 + 0.67 * Math.min(1, k * 3), 0.94)
          if (k > 0.043) emit(X - 0.001, Y + 0.017 + 0.023 * k, Z, d.radius * 0.41, 1.13, 0.74)
          d.age += dt
        }
      }
      if (d.burst >= 0) {
        const k = d.burst
        for (const s of [-1, 1])
          emit(
            d.fall.x + s * 0.28 * k,
            d.fall.y + 0.51 * k - 4.905 * k * k,
            d.fall.z + 0.16 * k,
            d.radius * 0.39,
            1,
            0.76,
          )
        d.burst = k > 0.085 ? -1 : k + dt
      }
    }
    geo.setDrawRange(0, count)
    geo.attributes.position.needsUpdate = geo.attributes.bead.needsUpdate = true
  }
  return { stats, step, reset }
}
