import { rate } from './cascade.js'
import { insideBody } from './cascade-contact.js'
import { rng } from './coast.js'
import { ledgeWall, poolWallBound } from './falls-rock.js'
import { falls, landing } from './jungle-creek.js'
import { atlasWriter } from './shore-atlas.js'

const { floor, min, max, sqrt } = Math
const dt = 1 / rate
// Full discharge carries about 1,100 live pockets. Keep headroom for
// short coincident bursts without re-allocating either instance buffer.
export const pocketCapacity = 1536

// Pack four 7 cm layers under the current map, one per channel. Each
// resolved bubble carries a swarm of smaller ones. Split its extinction
// continuously between the nearest layers as it sinks and rises.
const w = 96, h = 64, ppm = 25, layer = .07
const x0 = landing - 2.56, z0 = falls.z - h / (2 * ppm)
export function plungeVolume(atlas, left, top) {
  const bytes = new Uint8Array(w * h * 4)
  const depth = new Float32Array(bytes.length)
  const write = atlasWriter(atlas, bytes, left, top, w, h, true)
  let active = false
  function scatter(x, z, d, r) {
    const a = (x - x0) * ppm - .5, b = (z - z0) * ppm - .5
    const t = min(3, max(0, d / layer - .5)), k = min(2, floor(t)), f = t - k
    const reach = ppm * (.061 + .16 * d)
    const inverse = 1 / (reach * reach)
    // Conserve the integral as the entrained fine air disperses.
    const mass = (.22 + 52 * r) * min(1, d / r) * inverse
    const right = min(w - 2, floor(a + reach)), end = min(h - 2, floor(b + reach))
    for (let j = max(1, Math.ceil(b - reach)); j <= end; j++) {
      const row = 1 - (j - b) ** 2 * inverse
      for (let i = max(1, Math.ceil(a - reach)); i <= right; i++) {
        const q = row - (i - a) ** 2 * inverse
        if (q <= 0) continue
        const at = 4 * (i + w * j) + k, opacity = mass * q * q
        depth[at] += opacity * (1 - f)
        depth[at + 1] += opacity * f
      }
    }
  }
  function publish(wet) {
    if (!active && !wet) return
    for (let i = 0; i < bytes.length; i++) {
      const q = depth[i]
      bytes[i] = Math.round(255 * q / (1 + q))
    }
    depth.fill(0)
    write(wet ? h : 0)
    active = wet
  }
  return { scatter, publish }
}

// Use the same refracted ray and optical end point as the bed. The
// half-texel clamp lands on the empty border, never the current map.
export function plungeGLSL(left, top) {
  return `
bool inPlunge(vec2 p){
 return all(lessThan(abs(p-vec2(${x0 + w / (2 * ppm)},${falls.z}.)),vec2(${w / (2 * ppm) + .5},${h / (2 * ppm) + .5})));
}
vec4 plungeSample(vec2 p){
 vec2 uv=(p-vec2(${x0},${z0}))*${ppm}.;
 uv=clamp(uv,vec2(.5),vec2(${w - .5},${h - .5}));
 return textureLod(poolMap,(uv+vec2(${left}.,${top}.))/vec2(textureSize(poolMap,0)),0.);
}
vec4 plungeLayers(vec2 p,vec2 drift,float path){
 vec4 d=vec4(.5,1.5,2.5,3.5)*${layer};
 vec4 a=vec4(plungeSample(p+drift*d.x).r,plungeSample(p+drift*d.y).g,
             plungeSample(p+drift*d.z).b,plungeSample(p+drift*d.w).a);
 return a*clamp((path-d)/${layer}+.5,0.,1.);
}
// A submerged eye can look sideways along a layer. Integrate only
// the ray segment inside the cloud's world bounds and in front of
// the first opaque receiver (or the underside of the surface).
vec3 throughPlunge(vec3 light,vec3 ray,float path,float level,float amount){
 const vec3 center=vec3(${x0 + w / (2 * ppm)},${falls.y - 2 * layer},${falls.z}.);
 const vec3 extent=vec3(${w / (2 * ppm)},${2 * layer + .08},${h / (2 * ppm)});
 vec3 inv=1./mix(ray,vec3(.00001),lessThan(abs(ray),vec3(.00001)));
 vec3 t0=(center-cameraPosition)*inv;
 vec3 spread=extent*abs(inv);
 vec3 lo=t0-spread,hi=t0+spread;
 float start=max(0.,max(lo.x,max(lo.y,lo.z)));
 float end=min(path,min(hi.x,min(hi.y,hi.z)));
 if(end<=start || amount<=0.)return light;
 float stepSize=(end-start)/12.;
 float density=0.;
 for(int i=0;i<12;i++){
   vec3 pt=cameraPosition+ray*(start+(float(i)+.5)*stepSize);
   vec4 weights=max(vec4(0.),1.-abs((level-pt.y)/${layer}-vec4(.5,1.5,2.5,3.5)));
   density+=dot(plungeSample(pt.xz),weights);
 }
 float thickness=density*stepSize*amount;
 vec3 glow=ambient*mix(vec3(.29,.78,.68),vec3(.86,.97,.91),smoothstep(.02,.38,thickness));
 return mix(light,glow,.86*(1.-exp(-5.2*thickness)));
}
`
}

// Resolve first-impact air independently of returning patches of foam.
// Sample by normal momentum, not by the number of simulation parcels.
export function plungeAir(creek) {
  const live = [], spare = [], drift = {}, support = {}
  const volume = creek.plume
  function emit(e, v, random) {
    const p = spare.pop() ?? {}
    const angle = 2 * Math.PI * random(), dx = Math.cos(angle), dz = Math.sin(angle)
    const speed = .18 + (.28 + .16 * v) * random()
    const offset = .035 * sqrt(random())
    p.x = e.x + dx * offset
    p.z = e.z + dz * offset
    p.vx = .51 * e.vx + dx * speed
    p.vz = .48 * e.vz + dz * speed
    p.down = v * (.36 + .48 * random())
    p.radius = .002 + .0105 * random() ** 2.4
    p.slip = .105 + 1.67 * sqrt(p.radius)
    p.life = .09 + .36 * random()
    p.age = p.depth = 0
    live.push(p)
  }

  function move(p, fraction, current, obstacles) {
    const wet = creek.poolCell(p.x, p.z)
    if (!wet) return false
    let vx = wet.vx * fraction, vz = wet.vz * fraction
    if (current && current(p.x, p.z, drift)) {
      const scale = 1 / sqrt(1 + 3 * (drift.x ** 2 + drift.z ** 2))
      vx += drift.x * scale
      vz += drift.z * scale
    }
    // The jet decays rapidly in the column. The horizontal displacement
    // persists longer and blends into the local surface current.
    const relax = p.age ? .13 : .057
    p.vx += (vx - p.vx) * relax
    p.vz += (vz - p.vz) * relax
    p.x += p.vx * dt
    p.z += p.vz * dt
    if (!p.age) {
      p.depth = max(0, p.depth + (p.down - p.slip) * dt)
      p.down *= .86
    }
    let y = creek.level(p.x, p.z, falls.y)
    if (p.x > poolWallBound(p.z) - p.radius) {
      const wall = ledgeWall(1, y - p.depth, p.z, support) - p.radius
      if (support.block && p.x > wall) {
        p.x = wall
        p.vx = min(0, p.vx)
        y = creek.level(p.x, p.z, falls.y)
      }
    }
    const limit = y - creek.poolBed(p.x, p.z) - p.radius - .006
    if (limit <= 0) return false
    if (p.depth >= limit) {
      p.depth = limit
      p.down = 0
    }
    if (!p.depth) {
      p.age += dt
      if (p.age >= p.life) return false
    }
    for (const body of obstacles) if (insideBody(body, p.x, y - p.depth, p.z)) return false
    return true
  }

  function advance(tick, jets, fraction, current, obstacles) {
    if (!volume) return
    const random = rng(Math.imul(tick, 0x27d4eb2d))
    let weight = random()
    for (const e of jets) {
      if (e.secondary || e.vy >= -.52 || !creek.inPool(e.x, e.z)) continue
      weight += e.volume * (-e.vy - .52) * (.45 + e.rough) * 2920
      while (weight >= 1 && live.length < pocketCapacity) {
        emit(e, -e.vy, random)
        weight--
      }
    }
    let n = 0
    for (const p of live) {
      if (move(p, fraction, current, obstacles)) live[n++] = p
      else spare.push(p)
    }
    live.length = n
  }

  function publish(air, suds, stats) {
    stats.entrained = stats.surfaced = 0
    for (const p of live) {
      const { x, z, depth, radius, age } = p
      const y = creek.level(x, z, falls.y)
      if (depth > 0) {
        // Flatten against the interface until the dome breaks through.
        air.add(x, y - depth, z, radius, 1, min(1.04 - 16 * radius, depth / radius), 1, -1)
        volume.scatter(x, z, depth, radius)
        stats.entrained++
      } else {
        const dx = creek.level(x - .02, z, y) - creek.level(x + .02, z, y)
        const dz = creek.level(x, z - .02, y) - creek.level(x, z + .02, y)
        const scale = 1 / sqrt(dx * dx + dz * dz + .0016)
        const r = radius * min(1, 27 * (p.life - age))
        const lift = min(.86, age * 16) * (1 - .52 * age / p.life)
        suds.add(x, y, z, r, dx * scale, .04 * scale, dz * scale, lift)
        stats.surfaced++
      }
    }
    volume?.publish(stats.entrained > 0)
  }
  function reset() {
    while (live.length) spare.push(live.pop())
    volume?.publish(false)
  }
  return { advance, publish, reset }
}
