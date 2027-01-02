import { rate } from './cascade.js'
import { insideBody } from './cascade-contact.js'
import { land, rng, smooth } from './coast.js'
import { ledgeWall, poolWallBound } from './falls-rock.js'
import { falls, landing } from './jungle-creek.js'
import { atlasWriter } from './shore-atlas.js'

const { floor, min, max, sqrt } = Math
const dt = 1 / rate
// At high discharge the downflow and buoyant return coexist for
// several seconds. Keep transient headroom without growing either draw.
export const pocketCapacity = 3072

// Two adjacent RGBA tiles below the current chart. The eight layers
// follow the waterline down to the gravel. Channels 3 and 4 meet
// continuously across the tile boundary.
const w = 96, h = 64, ppm = 25, layer = .07
export const plumeWidth = 2 * w
const x0 = landing - 2.56, z0 = falls.z - h / (2 * ppm)
export function plungeVolume(atlas, left, top) {
  const bytes = new Uint8Array(plumeWidth * h * 4)
  const depth = new Float32Array(bytes.length)
  const write = atlasWriter(atlas, bytes, left, top, plumeWidth, h, true)
  let active = false
  function scatter(x, z, d, r, air) {
    const a = (x - x0) * ppm - .5, b = (z - z0) * ppm - .5
    const t = min(7, max(0, d / layer - .5)), k = min(6, floor(t)), f = t - k
    const lower = k < 4 ? k : k + 4 * (w - 1)
    const step = k === 3 ? 4 * w - 3 : 1
    // Turbulent diffusion broadens the two shear layers until they
    // overlap at depth. A single fresh entry stays narrow.
    const reach = ppm * (.071 + .098 * d)
    const inverse = 1 / (reach * reach)
    // Conserve the integral as the entrained fine air disperses.
    const mass = air * (.36 + 98 * r) * min(1, d / r) * inverse
    const right = min(w - 2, floor(a + reach)), end = min(h - 2, floor(b + reach))
    for (let j = max(1, Math.ceil(b - reach)); j <= end; j++) {
      const row = 1 - (j - b) ** 2 * inverse
      for (let i = max(1, Math.ceil(a - reach)); i <= right; i++) {
        const q = row - (i - a) ** 2 * inverse
        if (q <= 0) continue
        const at = 4 * (i + plumeWidth * j) + lower, opacity = mass * q * q
        depth[at] += opacity * (1 - f)
        depth[at + step] += opacity * f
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
export function plungeDensityGLSL(left, top) {
  return `
const float plungeSplit=${4 * layer};
bool inPlunge(vec2 p){
 return all(lessThan(abs(p-vec2(${x0 + w / (2 * ppm)},${falls.z}.)),vec2(${w / (2 * ppm) + 1.2},${h / (2 * ppm) + 1.2})));
}
vec4 plungeSample(vec2 p,float tile){
 vec2 uv=(p-vec2(${x0},${z0}))*${ppm}.;
 uv=clamp(uv,vec2(.5),vec2(${w - .5},${h - .5}));
 return textureLod(poolMap,(uv+vec2(${left}.+tile*${w}.,${top}.))/vec2(textureSize(poolMap,0)),0.);
}
float plungeDensity(vec3 pt,float level){
 float depth=(level-pt.y)/${layer};
 float tile=step(4.,depth);
 vec4 weights=depth-vec4(.5,1.5,2.5,3.5)-4.*tile;
 float density=dot(plungeSample(pt.xz,tile),max(vec4(0.),1.-abs(weights)));
 // Interpolate the two neighbouring samples at the seam too.
 if(abs(depth-4.)<.5){
   vec4 neighbour=plungeSample(pt.xz,1.-tile);
   density+=(.5-abs(depth-4.))*mix(neighbour.r,neighbour.a,tile);
 }
 return density;
}
`
}

export function plungeGLSL(left, top) {
  return plungeDensityGLSL(left, top) + `
vec4 plungeLayers(vec2 p,vec2 drift,float path,float tile){
 vec4 d=(vec4(.5,1.5,2.5,3.5)+4.*tile)*${layer};
 vec4 a=vec4(plungeSample(p+drift*d.x,tile).r,plungeSample(p+drift*d.y,tile).g,
             plungeSample(p+drift*d.z,tile).b,plungeSample(p+drift*d.w,tile).a);
 // The atlas compresses extinction as q/(1+q). Recover contrast for
 // the overhead view with a bounded approximation of the inverse.
 // A few returning bubbles leave the gravel visible through all eight
 // layers, while the dense core scatters strongly even in one layer.
 vec4 extinction=a*(.48+.94*a);
 return extinction*clamp((path-d)/${layer}+.5,0.,1.);
}
// A submerged eye can look sideways along a layer. Integrate only
// the ray segment inside the cloud's world bounds and in front of
// the first opaque receiver (or the underside of the surface).
vec3 throughPlunge(vec3 light,vec3 ray,float path,float level,float amount){
 const vec3 center=vec3(${x0 + w / (2 * ppm)},${falls.y - 4 * layer},${falls.z}.);
 const vec3 extent=vec3(${w / (2 * ppm)},${4 * layer + .08},${h / (2 * ppm)});
 vec3 inv=1./mix(ray,vec3(.00001),lessThan(abs(ray),vec3(.00001)));
 vec3 t0=(center-cameraPosition)*inv;
 vec3 spread=extent*abs(inv);
 vec3 lo=t0-spread,hi=t0+spread;
 float start=max(0.,max(lo.x,max(lo.y,lo.z)));
 float end=min(path,min(hi.x,min(hi.y,hi.z)));
 if(end<=start || amount<=0.)return light;
 float stepSize=(end-start)/20.;
 float transmission=1.;
 vec3 radiance=vec3(0.);
 for(int i=0;i<20;i++){
   vec3 pt=cameraPosition+ray*(start+(float(i)+.5)*stepSize);
   float density=plungeDensity(pt,level);
   if(density<=.002)continue;
   // Resolve the rolling boundary inside each cell. Two oblique
   // projections carry detail with the downward jet and slower return.
   // Neither can create air outside the advected particle field.
   vec2 a=pt.zy+pt.x*vec2(.18,-.28)+t*vec2(.045,.84);
   vec2 b=pt.xy+pt.z*vec2(-.71,.53)+t*vec2(.22,-.24);
   vec4 core=foamAt(a*.83,1.);
   vec4 fringe=foamAt(b*1.28+.054*core.rb,1.);
   float packedAir=smoothstep(.06,.34,density);
   vec4 detail=mix(fringe,core,.24+.51*packedAir);
   float froth=smoothstep(.19,.77,dot(detail.rgb,vec3(.41,.34,.25)));
   float thickness=density*stepSize*amount*(.56+.97*froth);
   float opacity=1.-exp(-thickness*(5.1+8.4*packedAir));
   // Fine air scatters light back before it can take on the colour
   // of the entire pool. Only the near water tints that return.
   float white=smoothstep(.035,.25,density);
   vec3 glow=mix(vec3(.39,.91,.77),vec3(2.92,2.57,2.11),white);
   glow*=exp(-vec3(.29,.126,.098)*(length(pt-cameraPosition)+max(0.,level-pt.y)));
   radiance+=transmission*opacity*glow*(.75+.55*froth);
   transmission*=1.-opacity;
 }
 return light*transmission+ambient*radiance;
}
`
}

// Resolve first-impact air independently of returning patches of foam.
// Sample by normal momentum, not by the number of simulation parcels.
export function plungeAir(creek) {
  const live = [], spare = [], drift = {}, support = {}
  const volume = creek.plume
  function emit(e, v, supply, random) {
    const p = spare.pop() ?? {}
    const angle = 2 * Math.PI * random(), dx = Math.cos(angle), dz = Math.sin(angle)
    const speed = .14 + (.26 + .09 * v) * random()
    const offset = .035 * sqrt(random())
    p.x = e.x + dx * offset
    p.z = e.z + dz * offset
    p.vx = .66 * e.vx + dx * speed
    p.vz = .48 * e.vz + dz * speed
    // A coherent jet carries a core of fine air much farther than
    // a stray filament. Momentum decays as it entrains ambient water.
    const core = random()
    p.down = v * (.43 + .55 * core)
    p.drag = Math.exp(-dt / (.13 + (.12 + .21 * core) * supply))
    p.outX = dx * speed * .49
    p.outZ = dz * speed * .49
    p.air = .88 + core * .64
    // Most of the resolved pockets are millimetric. The occasional
    // larger pocket rises faster and flattens on the return path.
    p.radius = .00092 + .0058 * random() ** 4.3
    p.slip = .11 + 2.31 * sqrt(p.radius)
    p.life = .09 + .36 * random()
    p.age = p.depth = 0
    p.bottom = Infinity
    live.push(p)
  }

  function move(p, fraction, current, obstacles) {
    const wet = creek.poolCell(p.x, p.z)
    if (!wet) return false
    let vx = wet.vx * fraction, vz = wet.vz * fraction
    let down = p.down, updraft = 0, follow = 0
    // A horizontal-only current must not inherit the previous sample.
    drift.downFlux = 0
    drift.bedX = drift.bedZ = 0
    drift.updraft = wet.updraft ?? 0
    const clearance = p.bottom - p.depth
    if (current && current(p.x, p.z, drift, !p.age, clearance < .22)) {
      const scale = 1 / sqrt(1 + 3 * (drift.x ** 2 + drift.z ** 2))
      if (!p.age && (drift.bedX || drift.bedZ)) {
        // Near the gravel the wall jet replaces the surface impulse
        // and part of the random spread. Use the last terrain contact
        // so the current fades as the bubble clears the bed.
        const near = 1 - smooth(0, min(.22, .48 * p.bottom), clearance)
        follow = near * smooth(0, .04, drift.bedX ** 2 + drift.bedZ ** 2)
        vx += follow * drift.bedX
        vz += follow * drift.bedZ
      }
      vx += (1 - follow) * drift.x * scale
      vz += (1 - follow) * drift.z * scale
      if (!p.age) {
        // A fresh jet crossing a rising pocket can sweep it under again.
        // Mixing slows the carrier as it spreads with depth. Its velocity
        // replaces a slower dive, never adding the first impact twice.
        const carrier = min(1.6, .64 * sqrt(drift.downFlux)) / (1 + 3 * p.depth)
        down = max(down, carrier)
        updraft = drift.updraft
      }
    }
    // At the turn, the sinking core pushes neighbouring parcels
    // sideways. The upward pressure gradient carries the dispersed
    // fringe back through a slower column before it joins the surface.
    const lift = !p.age ? max(0, 1 - p.down / (.85 + p.slip)) : 0
    vx += p.outX * lift * (1 - follow)
    vz += p.outZ * lift * (1 - follow)
    const relax = p.age ? .13 : .053 + .077 * follow
    p.vx += (vx - p.vx) * relax
    p.vz += (vz - p.vz) * relax
    p.x += p.vx * dt
    p.z += p.vz * dt
    if (!p.age) {
      // The rising column picks up pockets only after they turn out
      // of the jet. Buoyant slip continues after the surge dissipates.
      const rise = lift * (.095 + .52 * updraft)
      p.depth = max(0, p.depth + (down - p.slip - rise) * dt)
      p.down *= p.drag
      p.air *= 1 - .008 * lift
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
    // The 9 cm pressure stencil smooths the sharp turn up into the
    // foot of a slab. Resolve that last contact on the actual terrain.
    const floor = creek.poolBed(p.x, p.z)
    const bottom = y - p.radius - .009
    const bed = bottom - p.depth < floor + .09 ? max(floor, land(p.x, p.z)) : floor
    const limit = bottom - bed
    if (limit <= 0) return false
    p.bottom = limit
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
    const supply = sqrt(fraction)
    let weight = random()
    for (const e of jets) {
      if (e.secondary || e.vy >= -.52 || !creek.inPool(e.x, e.z)) continue
      weight += e.volume * (-e.vy - .52) * (.45 + e.rough) * 2400
      while (weight >= 1 && live.length < pocketCapacity) {
        emit(e, -e.vy, supply, random)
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
        const flatten = radius * min(48, 12 + 11 / (p.down + .25))
        const wide = 1 / sqrt(1 - flatten)
        air.add(x, y - depth, z, radius, wide, min(1 - flatten, depth / radius), wide, min(depth, p.air))
        // Fast parcels spend the least time in the entry layers. Their
        // turbulent wake carries much more fine air than the slow return.
        volume.scatter(x, z, depth, radius, p.air * (.72 + 1.65 * p.down))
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
