import { flutter } from './leaf-wind.js'
import { leafFlow } from './leaf-flow.js'
import { tipRain } from './leaf-rain.js'
import { crownClosure } from './crown-cover.js'
import * as T from 'three'
import { changedItems } from './dynamic-attributes.js'
import { land, rng, clamp, smooth } from './coast.js'
import { moistureAt } from './forest-climate.js'
import { first } from './atmosphere.js'

// Keep this evaluation identical to the FLEX tip in surfaces.js.
function attachment(tip, brush, t, out, bend) {
  const { x, y, z, wind, id } = tip
  const pulse = wind * flutter(id, x, z, t)
  const leaf = brush.hinges[id]
  out.set(x, y, z)
  if (leaf) out.sub(leaf.pivot).applyQuaternion(leaf.rotation).add(leaf.pivot)
  out.x += 0.76 * pulse
  out.y += 0.63 * pulse - wind * bend
  out.z += 0.27 * pulse
  return out
}
export function leafDew(world, u, size, brush, tips, deposit = () => {}, leaves = []) {
  const flow = leaves.length ? leafFlow(leaves, brush, u.ridgeCover.value, deposit) : null
  const random = rng(9179)
  const drops = tips.map((tip) => ({
    tip,
    cover: crownClosure(u.ridgeCover?.value, tip.x, tip.y, tip.z),
    shelter: moistureAt(tip.x, tip.z, tip.floor),
    wait: 3.4 + random() * 7.7,
    seed: random(),
    radius: 0.0051 + random() * 0.0044,
    anchor: new T.Vector3(),
    last: new T.Vector3(),
    fall: new T.Vector3(),
    velocity: new T.Vector3(),
  }))
  const geo = new T.BufferGeometry()
  // Attached bead, falling bead and tail (or landing pair), two splash beads.
  const xyz = new Float32Array(3 * (drops.length * 5 + (flow?.capacity ?? 0))),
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
  let previous = -1,
    count = 0
  const stats = { anchors: tips.length, released: 0, shaken: 0, falling: 0, landed: 0 }
  const hit = { flow: 0, age: 0, strike: 0, load: 0, bend: 0 }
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
    flow?.reset()
    geo.setDrawRange(0, 0)
    for (const d of drops) {
      d.phase = d.seed
      d.wet = 0
      d.age = -1
      d.touch = false
      d.burst = -1
    }
    Object.assign(stats, { released: 0, shaken: 0, falling: 0, landed: 0 })
  }
  reset()
  function step(t, hour, player) {
    if (t < previous) reset()
    if (t === previous) return
    const initial = previous < 0
    const dt = initial ? 0 : t - previous
    previous = t
    const weather = u.forestWeather?.value
    const rain = u.rainState?.value
    const breeze = u.seaWind?.value
    // Physical laminae receive their only rain from swept drops. Keep
    // the point-tip approximation for isolated tips without a surface.
    const raining = !flow && rain && rain.x + rain.y > 0
    flow?.step(t, rain, breeze, player)
    if (!raining) hit.flow = hit.strike = hit.load = hit.bend = 0
    const supply = weather?.x ?? (
      hour >= 18
        ? 0.52 + 0.48 * smooth(18, 24, hour)
        : 0.29 + 0.71 * (1 - smooth(8.7, 13.6, hour)) + 0.23 * smooth(16.1, 17.9, hour)
    )
    const soak = 1 - Math.exp(-dt / 2.4)
    count = stats.falling = 0
    for (const d of drops) {
      if (raining) tipRain(d.tip.id, t, d.cover, rain, hit)
      // Exposed tips dry first. A change of weather drains the attached
      // bead over time, without resizing drops already in flight.
      const wind = weather ? weather.z * (1 - 0.8 * d.shelter) : 0
      const dew = weather ? clamp(supply * (0.78 + 0.22 * d.shelter) * (1 - 0.23 * wind)) : supply
      const wet = flow ? dew * (1 - smooth(.005, .12, rain.x + rain.y)) :
        Math.max(dew, hit.load, .65 * hit.flow)
      if (initial || !weather) d.wet = wet
      else d.wet += (wet - d.wet) * soak
      if (initial && weather) d.phase *= wet
      const loss = weather ? (0.13 + 0.21 * wind) * (1 - wet) : 0
      d.phase = Math.max(0, d.phase + (dt * (wet - loss + 6 * hit.flow + 1.5 * hit.load)) / d.wait)
      const radius = d.radius * Math.sqrt(d.wet)
      const a = flow && (rain.x || rain.y || brush.leafRain.live(d.tip.id))
        ? flow.anchor(d.tip.id, t, rain, d.anchor)
        : attachment(d.tip, brush, t, d.anchor, hit.bend)
      // Tie the last few centimetres of the incoming drop to this blade's
      // strike. The two small ejecta follow short ballistic paths.
      if (hit.strike > .08 && hit.age > -.042 && hit.age < .11) {
        const k = hit.age
        if (k < 0) {
          const along = breeze?.x ?? 1, across = breeze?.y ?? 0
          const speed = 1.8 + 5.6 * hit.strike
          emit(a.x + (.84 * along + .30 * across) * k, a.y - speed * k,
            a.z + (.84 * across - .30 * along) * k, .0026, 2.5, hit.strike)
        } else {
          const y = a.y + (.69 - 4.905 * k) * k
          const opacity = hit.strike * (1 - smooth(.05, .11, k))
          emit(a.x + .39 * k, y, a.z + .17 * k, .0021, 1.2, opacity)
          emit(a.x - .26 * k, y - .12 * k, a.z - .21 * k, .0018, 1.1, opacity)
        }
      }
      const touch = brush.hinges[d.tip.id]?.angle.lengthSq() > 0.003
      const shake = touch && !d.touch && d.phase > 0.28 && d.wet > 0.05
      const struck = hit.strike > .62 && hit.age >= 0 && hit.age < dt && d.phase > .47 && d.wet > .05
      d.touch = touch
      if ((shake || struck || d.phase >= 1) && d.age < 0 && d.burst < 0) {
        d.fallRadius = radius * (0.42 + 0.58 * Math.sqrt(Math.min(1, d.phase)))
        d.phase = shake || struck ? 0 : d.phase % 1
        d.age = 0
        d.fall.copy(a)
        d.velocity
          .subVectors(a, d.last)
          .multiplyScalar(dt > 0 && dt < 0.17 ? 0.58 / dt : 0)
          .clampLength(0, 1.63)
        d.velocity.y -= 0.15
        if (flow?.shed(d.tip.id, d.fall, d.velocity, d.fallRadius)) d.age = -1
        stats.released++
        if (shake) stats.shaken++
      }
      d.last.copy(a)
      if (d.phase > 0.05 && d.wet > 0.01) {
        const r = radius * (0.42 + 0.58 * Math.sqrt(Math.min(1, d.phase)))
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
          deposit(X, Z, d.fallRadius, t)
          d.burst = 0
          d.fall.set(X, bed + 0.005, Z)
        } else {
          stats.falling++
          emit(X, Y, Z, d.fallRadius * 0.88, 1.02 + 0.67 * Math.min(1, k * 3), 0.94)
          if (k > 0.043) emit(X - 0.001, Y + 0.017 + 0.023 * k, Z, d.fallRadius * 0.41, 1.13, 0.74)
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
            d.fallRadius * 0.39,
            1,
            0.76,
          )
        d.burst = k > 0.085 ? -1 : k + dt
      }
    }
    flow?.draw(t, emit, rain)
    geo.setDrawRange(0, count)
    changedItems(geo.attributes.position, count)
    changedItems(geo.attributes.bead, count)
  }
  return { points, stats, step, reset, flow: flow?.stats }
}
