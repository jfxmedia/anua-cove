import * as T from 'three'
import { first } from './atmosphere.js'
import { rate } from './cascade.js'
import { rng } from './coast.js'
import { changedItems } from './dynamic-attributes.js'
import { ledgeFront, ledgeHeight, ledgeWall } from './falls-rock.js'
import { sheetReliefGLSL } from './foam-relief.js'
import { creekAt, falls, landing, pool } from './jungle-creek.js'
import { rippleLookups } from './material-arrays.js'
import { waterShelterGLSL } from './reflection.js'
import { sprayLightGLSL } from './spray-light.js'

const { abs, min, max, cos, sin, hypot } = Math
const capacity = 320, dt = 1 / rate
const vertex = waterShelterGLSL + `
attribute vec4 parcel,shape;
uniform vec2 size;
varying vec3 point,local,gradient,shelter;
varying float seed,coverage;
void main(){
 local=position*parcel.w;
 point=parcel.xyz+shape.xyz*local;
 gradient=position/max(shape.xyz,vec3(.001));
 shelter=waterShelter(parcel.xyz);
 seed=shape.w;
 gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
 float pixels=size.y*projectionMatrix[1][1]*parcel.w/max(.02,gl_Position.w);
 coverage=smoothstep(.12,1.24,pixels);
}`

// The small films on the merged volumes use the island's bubble atlas.
// Detached air has a clear centre and a bright curved perimeter. It is
// seen through the refracting pool, before the opaque depth is available.
function fragment(submerged) {
  return first + sprayLightGLSL + (submerged ? '' :
    'uniform highp sampler2DArray shoreBubbles;' + rippleLookups('shoreBubbles') +
    sheetReliefGLSL + 'uniform sampler2D depth;\n') + `
uniform float foamAmount;
varying vec3 point,local,gradient,shelter;
varying float seed,coverage;
void main(){
 vec3 n=normalize(gradient),eye=normalize(cameraPosition-point);
 float facing=sat(dot(n,eye));
 float access=skyAccess(shelter,vec2(0.));
 bool visible=coverage>.005 && foamAmount>0.;
 ${submerged ? '' : 'visible=visible && gl_FragCoord.z<=texelFetch(depth,ivec2(gl_FragCoord.xy),0).r;'}
 float lit=visible?visibility(point,vec3(0.,1.,0.),access):0.;
 vec3 diffuse=ambient*sprayFill(shelter,n)+direct*lit*(.13+.66*sat(dot(n,sun)));
 float glint=pow(sat(dot(reflect(-eye,n),sun)),55.);
 float rim=1.-smoothstep(.06,.78,facing);
 float alpha=.09+.72*rim+.54*glint*lit;
 vec3 color=diffuse*(.44+.52*rim)+direct*lit*glint;
 ${submerged ? '' : `
 // Lock the microstructure to the parcel, including on vertical faces.
 vec2 uv=local.xz+local.y*vec2(.53,-.7)+seed*vec2(.62,1.17);
 vec3 caps=sheetRelief(point,uv,.91,visible && seed>0.,lit);
 if(!visible)discard;
 if(seed>0.){
   float pile=.27+.29*seed;
   alpha=mix(caps.x,1.,pile)*smoothstep(.01,.5,facing);
   color=diffuse*caps.y*(.83+.13*seed)+direct*lit*(.71*caps.z+.22*glint);
 }`}
 alpha=sat(alpha)*sat(foamAmount)*coverage;
 if(alpha<.02)discard;
 gl_FragColor=vec4(storeLight(mist(color,point)),alpha);
}`
}

function batch(scene, uniforms, submerged) {
  const sphere = new T.SphereGeometry(1, 7, 5)
  const g = new T.InstancedBufferGeometry()
  g.setAttribute('position', sphere.attributes.position)
  g.setAttribute('uv', sphere.attributes.uv)
  g.setIndex(sphere.index)
  function attribute(name) {
    const a = new T.InstancedBufferAttribute(new Float32Array(capacity * 4 * 4), 4)
    g.setAttribute(name, a.setUsage(T.DynamicDrawUsage))
    return a
  }
  const parcel = attribute('parcel'), shape = attribute('shape')
  const mesh = new T.Mesh(g, new T.ShaderMaterial({
    uniforms,
    vertexShader: vertex,
    fragmentShader: fragment(submerged),
    transparent: true,
    depthWrite: !submerged,
  }))
  mesh.name = submerged ? 'Plunge pool air' : 'Cascade foam'
  mesh.renderOrder = 1
  // Every instance is in world coordinates, including the receding tail.
  g.boundingSphere = new T.Sphere(new T.Vector3(landing, 1, falls.z), 3.6)
  scene.add(mesh)
  let count = 0
  function add(x, y, z, r, sx, sy, sz, seed) {
    parcel.setXYZW(count, x, y, z, r)
    shape.setXYZW(count++, sx, sy, sz, seed)
  }
  function publish() {
    mesh.visible = count > 0
    g.instanceCount = count
    changedItems(parcel, count)
    changedItems(shape, count)
    count = 0
  }
  return { mesh, add, publish }
}

export function cascadeFoam(world, waterScene, params, creek) {
  const foam = batch(waterScene, params, false), air = batch(world, params, true)
  const live = [], jets = []
  const stats = { surface: 0, attached: 0, clinging: 0, submerged: 0, dives: 0, returns: 0 }
  let last

  function reset() {
    last = undefined
    live.length = jets.length = 0
    stats.surface = stats.attached = stats.clinging = stats.submerged = stats.dives = stats.returns = 0
    foam.publish()
    air.publish()
  }

  // Air production follows the incoming normal momentum. A broken,
  // corrugated jet carries more pockets than a smooth stream.
  function strike(e, random) {
    // A midair collision on the last descent is still above the pool.
    const obstacle = e.obstacle
    const poolHit = !obstacle && e.stage === 2
    const normal = max(0, e.speed ?? -e.vy)
    const impulse = e.volume * normal * (.45 + e.rough)
    // Returning drops raise tiny, short-lived caps. A grazing bead
    // joins the film without entraining air or driving a pool jet.
    const fine = e.secondary
    const shelfHit = !poolHit && !obstacle
    const yieldRate = fine ? 1520 * min(1, max(0, (normal - .52) / 1.5)) : shelfHit ? 290 : 205
    if (poolHit && (!fine || normal > .52)) jets.push(e)
    if (random() >= impulse * yieldRate || live.length >= capacity) return
    const a = 2 * Math.PI * random()
    // A small part of the radial splash turns back into the recess at
    // the foot. Entrained air can then stick to this wall too.
    const backwash = poolHit && !fine && cos(a) > .79 && random() < .34 + .33 * e.rough
    const spread = fine ? .26 : shelfHit ? .66 : 1
    const speed = backwash ? -.51 * e.vy : spread * (.15 + .19 * e.rough) * (1 + random())
    const seed = random()
    const offset = poolHit ? .034 * spread : 0
    const x = e.x + offset * cos(a), z = e.z + offset * sin(a)
    const p = {
      stage: e.stage, x, y: e.y, z, seed, a, fine,
      vx: (poolHit ? .16 : .55) * e.vx + speed * cos(a),
      vz: .42 * e.vz + speed * sin(a),
      currentX: -.62 - .14 * e.rough, currentZ: .16 * e.vz, bed: 0,
      r: (.018 + .031 * random()) * (.84 + .27 * e.rough) * (fine ? .38 : shelfHit ? .88 : 1),
      age: 0, emerged: 0, spin: 0,
      life: fine ? .28 + .39 * random() : poolHit ? 1.25 + 1.15 * random() : .46 + .61 * random(),
      attached: !!e.wall, depth: 0, down: e.wall ? .29 : 0, pressure: 0, bend: e.wall ? 1 : 0,
    }
    if (poolHit) enterPool(p)
    if (obstacle) {
      // Store contact on the unit sphere of the solid, independent of
      // its translation. Water loses most of its speed at the boundary.
      p.stage = -1
      p.obstacle = obstacle
      p.attached = true
      p.life += .72
      const u = e.nx * obstacle.rx, v = e.ny * obstacle.ry, w = e.nz * obstacle.rz
      const scale = 1 / max(.0001, hypot(u, v, w))
      p.u = u * scale
      p.v = v * scale
      p.w = w * scale
      p.vx *= .57
      p.vz *= .57
      p.down = -.22 * e.vy
    }
    live.push(p)
  }

  // Project the draining velocity onto the tangent plane of the wet
  // ellipsoid. The inverse radii convert its local point to a world normal.
  function slide(p, body, lag) {
    const { rx, ry, rz } = body
    const x = p.u / rx, y = p.v / ry, z = p.w / rz
    const inv = 1 / hypot(x, y, z)
    const nx = x * inv, ny = y * inv, nz = z * inv
    p.down += 9.81 * dt
    const normal = p.vx * nx - p.down * ny + p.vz * nz
    const drag = .71 + .12 * p.seed
    p.vx = (p.vx - normal * nx) * drag
    p.vz = (p.vz - normal * nz) * drag
    p.down = (p.down + normal * ny) * drag
    const u = p.u + dt * p.vx / rx
    const v = p.v - dt * p.down / ry
    const w = p.w + dt * p.vz / rz
    const scale = 1 / hypot(u, v, w)
    p.u = u * scale
    p.v = v * scale
    p.w = w * scale
    const offset = .16 * p.r
    p.x = body.x - (body.dx ?? 0) * lag + rx * p.u + offset * nx
    p.y = body.y - (body.dy ?? 0) * lag + ry * p.v + offset * ny
    p.z = body.z - (body.dz ?? 0) * lag + rz * p.w + offset * nz
    p.bend = abs(nx)
    // Surface adhesion fails around the underside. Keep the tangential
    // velocity as the foam leaves the solid and falls to the next surface.
    p.attached = ny > -.14 - .26 * p.seed
  }

  function drain(p, obstacles, lag) {
    let body
    if (p.attached) {
      for (const candidate of obstacles) {
        if (candidate === p.obstacle || (candidate.id != null && candidate.id === p.obstacle.id)) {
          body = candidate
          break
        }
      }
    }
    if (body) slide(p, body, lag)
    else {
      p.attached = false
      p.bend *= .8
      p.x += p.vx * dt
      p.z += p.vz * dt
      p.y -= dt * (p.down + 4.905 * dt)
      p.down += 9.81 * dt
    }
    // Test the actual receiving surface, since an obstacle can deflect
    // foam past a step or disappear entirely while the water is falling.
    const { x, y, z } = p
    for (let stage = 0; stage < 2; stage++) {
      if (abs(z - falls.z) > 1.21 || x < ledgeFront(stage, z)) continue
      if (y > ledgeHeight(stage, x, z) + .019) return
      p.stage = stage
      break
    }
    if (p.stage < 0) {
      if (y > creek.level(x, z, falls.y)) return
      enterPool(p)
    }
    p.attached = false
    p.obstacle = null
    p.down = p.bend = 0
    if (p.stage < 2) shelf(p, 0)
  }

  function enterPool(p) {
    const current = creekAt(p.x, p.z)
    p.stage = 2
    p.currentX = current.vx
    p.currentZ = current.vz
    p.bed = max(.02, current.depth - .056)
    p.down = p.bend = 0
  }

  // A stone entering the flow can cover foam emitted a few ticks ago.
  // Push these patches out to its wet perimeter at their present height.
  function displace(p, obstacles, lag) {
    const y = p.stage === 2 ? creek.level(p.x, p.z, falls.y) - p.depth : p.y
    for (const b of obstacles) {
      const dx = p.x - b.x + (b.dx ?? 0) * lag
      if (abs(dx) >= b.rx) continue
      const dy = (y - b.y + (b.dy ?? 0) * lag) / b.ry
      if (abs(dy) >= 1) continue
      const dz = p.z - b.z + (b.dz ?? 0) * lag
      const rr = (dx / b.rx) ** 2 + (dz / b.rz) ** 2
      if (rr >= 1 - dy * dy) continue
      if (rr < 1e-8) p.x -= b.rx * Math.sqrt(1 - dy * dy)
      else {
        const scale = Math.sqrt((1 - dy * dy) / rr) - 1
        p.x += dx * scale
        p.z += dz * scale
      }
    }
  }

  function shelf(p, step) {
    const { stage, x, y, z } = p
    if (!p.attached) {
      // Sample the same cross grade as the current. Slow bubbles
      // converge in a groove and leave the high shoulders clear.
      const slope = (ledgeHeight(stage, x, z + .026) - ledgeHeight(stage, x, z - .026)) / .052
      p.vx += .09 * (p.currentX - p.vx)
      p.vz += .12 * (p.currentZ - p.vz) - .042 * max(-.83, min(.83, slope))
      p.x += p.vx * step
      p.z += p.vz * step
      const edge = ledgeFront(stage, p.z)
      const lip = p.x <= edge
      const top = ledgeHeight(stage, max(edge, p.x), p.z)
      // A fracture may put an entirely different crown underneath
      // the patch. Let it collect against the joint and drain there.
      if (abs(top - y) > .065 || edge > x + .018) {
        p.x = x
        p.z = z
        p.vz *= -.25
        p.life = min(p.life, p.age + .24)
        return
      }
      const cover = min(1, max(0, (.68 - abs(p.z - falls.z)) / .22))
      p.y = top + cover * min(lip ? .006 : .024, .62 * p.r)
      if (!lip) return
      p.attached = true
      p.down = .55
      p.x = edge
      p.vz *= .55
    }
    // On a rough face keep the patch on the same piece of stone.
    // The foremost wall can switch by tens of cm at a narrow crack.
    p.down += (.04 + .17 * p.seed - p.down) * .14
    p.bend = min(1, p.bend + dt * 8)
    const nextY = p.y - p.down * dt
    const left = ledgeWall(stage, nextY, p.z - .012), right = ledgeWall(stage, nextY, p.z + .012)
    const slope = (right - left) / .024
    // Follow the draining film toward a recess. Projecting onto the
    // face reduces lateral motion where the wall turns sharply.
    p.vz = .88 * p.vz + .018 * slope / (1 + slope * slope)
    const nextZ = p.z + p.vz * dt
    const nextX = ledgeWall(stage, nextY, nextZ) - .13 * p.r
    if (abs(nextX - p.x) < .036) {
      p.x = nextX
      p.z = nextZ
    } else {
      p.vz = 0
      const here = ledgeWall(stage, nextY, p.z) - .13 * p.r
      if (abs(here - p.x) > .036) {
        p.life = min(p.life, p.age + .16)
        return
      }
      p.x = here
    }
    p.y = nextY
    // Foam can now form deep on the lower face. Hand it to the
    // current where the moving waterline meets the rock.
    if (p.y < falls.y + .18 && p.y <= creek.level(p.x, p.z, falls.y)) enterPool(p)
  }

  function plunge(p) {
    if (p.depth > 0) {
      // Drag arrests the plunge. The larger pockets then rise faster.
      p.down += (-.12 - 2.9 * p.r - p.down) * .116
      p.depth += p.down * dt
      if (p.depth > p.bed) {
        p.depth = p.bed
        p.down = 0
      }
      if (p.depth <= 0) {
        p.depth = 0
        p.r *= .68
        p.emerged = p.age
        stats.returns++
      }
      return
    }
    // Only the actual footprints of subsequent impacts can drag an
    // existing patch under. A near miss instead pushes the edges apart.
    let hit = false
    p.pressure *= .79
    for (const e of jets) {
      const dx = p.x - e.x, dz = p.z - e.z
      const weight = 1 - (dx * dx + dz * dz) / (e.secondary ? .005 : .021)
      if (weight <= 0) continue
      const kick = weight * e.volume * max(0, e.speed ?? -e.vy) * (.45 + e.rough) * 250
      hit = true
      p.pressure += kick * weight
      // The edge of the jet can turn and eject a patch. Near the
      // centre the plume holds it down against the lateral current.
      const side = kick / (1 + p.pressure)
      p.spin += 12 * side * (dx * e.vz - dz * e.vx)
      p.vx += dx * side * 1.75
      p.vz += dz * side * 1.75
    }
    if (hit && p.age > 2 * dt && p.pressure > .42 + .61 * p.seed) {
      p.down = min(1.85, .85 + .86 * p.pressure)
      p.depth = min(p.bed, p.down * dt)
      p.pressure = 0
      p.vx = min(-.22, p.vx)
      stats.dives++
    }
  }

  function advance(tick, start, { strikes: hits, obstacles = [], tick: end }) {
    // A display frame can contain several swept obstacle positions.
    const lag = end - tick
    jets.length = 0
    const random = rng(Math.imul(tick, 0x9e3779b1))
    // Secondary events must not resample the main jets.
    const drops = rng(Math.imul(tick, 0x85ebca6b) ^ 0xc2b2ae35)
    while (start < hits.length && hits[start].i <= tick) {
      const e = hits[start++]
      if (e.i === tick) strike(e, e.secondary ? drops : random)
    }
    let n = 0
    for (const p of live) {
      p.age += dt
      if (p.age >= p.life) continue
      if (p.stage < 0) {
        drain(p, obstacles, lag)
        if (obstacles.length) displace(p, obstacles, lag)
        live[n++] = p
        continue
      }
      if (p.stage === 2) {
        p.vx += (p.currentX - p.vx) * .035
        p.vz += (p.currentZ - p.vz) * .035
        p.x += p.vx * dt
        p.z += p.vz * dt
        plunge(p)
        p.spin *= .95
        p.a += p.spin * dt
        // Pockets swept back towards the foot of the fall slide along
        // the submerged rock instead of disappearing through the wall.
        const wall = ledgeWall(1, falls.y - p.depth, p.z)
        p.attached = p.x > wall - (p.attached ? .7 : .45) * p.r
        if (p.attached) {
          p.x = wall - .45 * p.r
          p.vx = p.depth ? min(0, p.vx) : 0
        }
      } else {
        shelf(p, dt)
      }
      if (obstacles.length) displace(p, obstacles, lag)
      live[n++] = p
    }
    live.length = n
    return start
  }

  function publish() {
    stats.surface = stats.attached = stats.clinging = stats.submerged = 0
    for (const p of live) {
      const { x, z, seed, a, depth } = p
      const y = p.stage === 2 ? creek.level(x, z, falls.y) - depth : p.y
      const r = p.r * min(1, 17 * (p.age - p.emerged + dt), 6 * (p.life - p.age))
      const dx = cos(a), dz = sin(a)
      if (depth > 0) {
        stats.submerged++
        // A pulled-down patch separates into smaller pockets in the
        // water column, gathering back together at the surface.
        const span = min(1.5 * depth, .43 * r + .2 * depth)
        const radius = min(.43 * depth, .32 * r)
        air.add(x, y, z, radius, 1, .84, 1, -1)
        air.add(x + span * dx, y, z + span * dz, radius * .68, 1, .92, 1, -1)
        air.add(x - span * dz, y + span * .3, z + span * dx, radius * .46, 1, 1, 1, -1)
        air.add(x - span * dx, y - span * .36, z - span * dz, radius * .39, 1, 1, 1, -1)
      } else {
        stats.surface++
        if (p.attached) {
          stats.attached++
          if (p.obstacle) stats.clinging++
        }
        // A flattened core and an overlapping shoulder share a neck.
        // Smaller clear domes sit partly embedded in the crown and rim.
        const flatten = min(.31, .36 * p.pressure)
        const wide = .79 + .42 * seed + .45 * flatten
        const half = (.4 + .23 * seed) * (1 - flatten)
        const sx = wide + (half - wide) * p.bend
        const sy = half + (wide - half) * p.bend
        const side = p.bend, up = 1 - side
        const rx = sx * r, ry = sy * r
        const pile = p.fine ? .31 : 1
        foam.add(x, y, z, r, sx, sy, 1, pile * (.1 + .9 * seed))
        foam.add(x + up * dx * rx, y + side * dx * ry, z + dz * r, (.48 + .31 * seed) * r, sx, sy, 1, pile * (1 - seed))
        foam.add(x - (.52 * dx * up + .74 * side) * rx, y + (.74 * up - .52 * side * dx) * ry,
          z - .52 * dz * r, (.22 + .19 * seed) * r, 1, .9, 1, -1)
        foam.add(x - (.9 * dz * up + .32 * side) * rx, y + (.32 * up - .9 * side * dz) * ry,
          z + .9 * dx * r, (.23 - .08 * seed) * r, 1, 1, 1, -1)
      }
    }
    foam.publish()
    air.publish()
  }

  function step(t, player, enabled, flow = creek.cascade) {
    const tick = flow.tick
    if (!enabled || tick === undefined || (player.x - pool.x) ** 2 + (player.z - pool.z) ** 2 > 16 ** 2) {
      if (last !== undefined) reset()
      return
    }
    if (tick === last) return
    if (last === undefined || tick < last || tick - last > 8) {
      reset()
      last = tick - 8
    }
    let start = 0
    while (last < tick) start = advance(++last, start, flow)
    publish()
  }

  reset()
  return { step, reset, surface: foam.mesh, bubbles: air.mesh, stats }
}
