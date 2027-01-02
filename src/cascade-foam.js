import * as T from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { first } from './atmosphere.js'
import { activeCascade, maxLiveTicks, rate, warmTicks } from './cascade.js'
import { bodySection, insideBody } from './cascade-contact.js'
import { rng } from './coast.js'
import { creekDensityGLSL } from './creek-water.js'
import { changedItems } from './dynamic-attributes.js'
import { ledgeFront, ledgeHeight, ledgeWall, poolWallBound } from './falls-rock.js'
import { sheetReliefGLSL } from './foam-relief.js'
import { creekAt, falls, landing } from './jungle-creek.js'
import { flowFraction } from './rain-cycle.js'
import { plungeAir, pocketCapacity } from './plunge-air.js'
import { rippleLookups } from './material-arrays.js'
import { waterShelterGLSL } from './reflection.js'
import { sprayLightGLSL } from './spray-light.js'

const { abs, min, max, cos, sin, hypot } = Math
const capacity = 320, dt = 1 / rate
const capsPerPatch = 7
const vertex = waterShelterGLSL + `
attribute vec4 parcel,shape;
uniform vec2 size;
varying vec3 point,gradient,shelter;
varying vec2 capPixel;
#ifdef SUBMERGED
varying vec3 bubbleEye,bubbleAxes;
#endif
#ifdef FILM
attribute vec4 span;
varying vec2 filmCoord,patchCoord;
varying float wet;
#endif
void main(){
 #ifdef SUBMERGED
 // Enclose a unit ellipsoid. The pixel shader intersects it exactly
 // so a pocket by the lens has a round contour even on the coarse mesh.
 bubbleAxes=max(shape.xyz,vec3(.001));
 bubbleEye=(cameraPosition-parcel.xyz)/(max(.00001,parcel.w)*bubbleAxes);
 gradient=1.18*position;
 point=parcel.xyz+bubbleAxes*gradient*parcel.w;
 float radius=parcel.w;
 #elif defined(SUDS)
 // Pool caps carry positive height, ledge caps negative. Turn the
 // hemisphere onto the measured ripple or the draining film.
 vec3 up=shape.xyz;
 vec3 tangent=vec3(position.x,0.,position.z);
 tangent-=(up+vec3(0.,1.,0.))*(dot(tangent,up)/(1.+up.y));
 float radius=parcel.w;
 float height=abs(shape.w);
 point=parcel.xyz+radius*(tangent+up*(position.y*height));
 gradient=tangent*height+up*position.y;
 #else
 // Keep the parent's metadata for timing/contact inspection, but never
 // render a moving textured card on the pool. Individual cap geometry
 // is the complete visible free-surface foam; ledge runoff still has
 // an adhering thin film with no second copy below the pool cap.
 if(shape.w<0.){
   gl_Position=vec4(2.,2.,2.,1.);
   point=parcel.xyz; gradient=vec3(0.,1.,0.); shelter=vec3(0.);
   capPixel=vec2(0.); filmCoord=patchCoord=vec2(0.); wet=0.;
   return;
 }
 // Two tangent vectors carry a shallow, bowed patch over the surface.
 // Its tail trails upstream. The centreline bends with the strand.
 vec3 along=shape.xyz,across=span.xyz;
 float radius=length(across);
 vec3 outward=normalize(cross(along,across));
 float u=position.x,v=position.y;
 float taper=1.-.39*u*u+.21*u;
 float bend=u*(1.-u)*(.5-abs(shape.w));
 float crest=(1.-v*v)*(1.-.57*u*u);
 float lift=min(.0045,.23*radius)*(.35+.65*span.w);
 point=parcel.xyz+along*u+across*(v*taper+bend)+outward*(.0004+lift*crest);
 gradient=outward+.31*v*normalize(across)+.08*u*normalize(along);
 patchCoord=position.xy;
 filmCoord=vec2(u*length(along),v*radius)+abs(shape.w)*vec2(.62,1.17);
 wet=span.w;
 #endif
 shelter=waterShelter(parcel.xyz);
 gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
 float pixels=size.y*projectionMatrix[1][1]*radius/max(.02,gl_Position.w);
 capPixel=vec2(smoothstep(.12,1.24,pixels),0.);
 #ifndef FILM
 // The reflected direction of a round cap turns roughly twice as
 // fast as the normal. Add the pixel's box variance to the lobe in
 // angle space. Do this on the little mesh, not across the whole pool.
 #ifdef SUDS
 const float power=74.;
 #else
 const float power=55.;
 #endif
 float area=3.*pixels*pixels;
 capPixel.y=max(3.,power*area/(area+power));
 #endif
}`

// Detached air keeps a clear centre and curved perimeter. Surface foam
// shares the existing bubble atlas and the drainage ranks in grit.a.
const fragment = first + sprayLightGLSL + `
uniform float foamAmount;
varying vec3 point,gradient,shelter;
varying vec2 capPixel;
#ifdef SUBMERGED
varying vec3 bubbleEye,bubbleAxes;
#endif
#ifndef FILM
// Keep the cosine-power integral constant as the highlight widens.
float capFlash(float alignment,float power){
 float lobe=capPixel.y;
 return pow(sat(alignment),lobe)*((lobe+1.)/(power+1.));
}
#endif
#ifdef FILM
uniform highp sampler2DArray shoreBubbles;
` + rippleLookups('shoreBubbles') + sheetReliefGLSL + `
varying vec2 filmCoord,patchCoord;
varying float wet;
#endif
#ifndef SUBMERGED
uniform sampler2D depth;
#endif
void main(){
 vec3 n=normalize(gradient);
 float access=skyAccess(shelter,vec2(0.));
 float coverage=capPixel.x;
 bool visible=coverage>.005 && foamAmount>0.;
 #ifdef SUBMERGED
 vec3 direction=normalize(gradient-bubbleEye);
 vec3 closest=gradient-direction*dot(gradient,direction);
 float span=1.-dot(closest,closest);
 float edge=max(.0001,fwidth(span));
 if(span<-.5*edge)discard;
 coverage*=smoothstep(-.5*edge,.5*edge,span);
 n=normalize((closest-direction*sqrt(max(0.,span)))/bubbleAxes);
 vec3 eye=normalize(cameraPosition-point);
 float lit=visible?visibility(point,vec3(0.,1.,0.),access):0.;
 vec3 diffuse=ambient*sprayFill(shelter,n)+direct*lit*(.13+.66*sat(dot(n,sun)));
 float glint=capFlash(dot(reflect(-eye,n),sun),55.);
 // Looking from water into air, reflection becomes total beyond
 // the critical angle. A bright broken arc faces the surface while
 // the lower rim reflects the darker gravel.
 float cosine=sat(dot(n,eye));
 float rim=1.-smoothstep(.51,.76,cosine);
 float sky=smoothstep(.21,.94,reflect(-eye,n).y);
 float alpha=.065+.76*rim+.48*glint*lit+.34*sky;
 vec3 color=diffuse*(.34+.43*rim)+direct*lit*glint;
 color+=ambient*rim*(.18+1.44*sat(n.y))*vec3(.79,1.,.93);
 color+=ambient*sky*(1.26+access);
 #elif defined(SUDS)
 if(!visible || gl_FragCoord.z>texelFetch(depth,ivec2(gl_FragCoord.xy),0).r)discard;
 vec3 eye=normalize(cameraPosition-point);
 float lit=visibility(point,n,access);
 float rim=1.-smoothstep(.05,.73,sat(dot(n,eye)));
 vec3 ray=reflect(-eye,n);
 float sky=smoothstep(.08,.88,ray.y)*skyAccess(shelter,ray.xz);
 float glint=capFlash(dot(ray,sun),74.)*lit;
 // A thin clear window, a shaded shoulder and a narrow reflected
 // sky arc. Keep overlapping bubbles in the shade of the canopy.
 // Neighbouring caps share thicker white walls. A shallow cap keeps
 // a clear centre even where the film below it is still churning.
 float wall=rim*rim;
 float alpha=.075+.37*rim+.29*wall+.4*sky+.49*glint;
 vec3 scatter=sprayFill(shelter,mix(n,vec3(0.,1.,0.),rim));
 vec3 color=ambient*(scatter*(.51+.49*rim)+.76*sky)
           +direct*(lit*(.41*sat(dot(n,sun))+.15*wall)+glint);
 // The underside of a curved wall sees the pale upwelling beneath it.
 color+=ambient*wall*(.83+1.2*sky);
 #else
 // Gaps open between the finer walls as the film drains. Keep this
 // envelope when the individual dome relief becomes subpixel.
 vec4 cells=texture2D(grit,filmCoord*vec2(1.63,3.28));
 vec2 edge=abs(patchCoord);
 float taper=(1.-smoothstep(.34,1.,edge.x))*(1.-smoothstep(.21,1.,edge.y));
 float lace=smoothstep(.49,.82,cells.a+.22*cells.g+.19*wet);
 float layer=wet*taper*(.14+.86*lace);
 visible=visible && layer>.024 && gl_FragCoord.z<=texelFetch(depth,ivec2(gl_FragCoord.xy),0).r;
 float lit=visible?visibility(point,n,access):0.;
 // The coarse domes sit on a finer film. Give the small pockets a
 // round footprint in the patch's moving frame, including on the pool.
 vec3 caps=sheetRelief(point,filmCoord,layer,visible,lit);
 if(!visible)discard;
 float alpha=layer*(.15+.61*caps.x);
 vec3 diffuse=ambient*sprayFill(shelter,n)*(.57+.22*access);
 vec3 beam=direct*lit;
 vec3 color=(diffuse+beam*(.06+.47*sat(dot(n,sun))))*caps.y+.32*beam*caps.z;
 #endif
 alpha=sat(alpha)*sat(foamAmount)*coverage;
 if(alpha<.02)discard;
 gl_FragColor=vec4(storeLight(mist(color,point)),alpha);
}`

function batch(scene, uniforms, kind, name, base, perPatch = 1) {
  const g = new T.InstancedBufferGeometry()
  g.setAttribute('position', base.attributes.position)
  g.setIndex(base.index)
  function attribute(name) {
    const count = capacity * perPatch + (kind === 'FILM' ? 0 : pocketCapacity)
    const a = new T.InstancedBufferAttribute(new Float32Array(count * 4), 4)
    g.setAttribute(name, a.setUsage(T.DynamicDrawUsage))
    return a
  }
  const parcel = attribute('parcel'), shape = attribute('shape')
  const span = kind === 'FILM' ? attribute('span') : null
  const mesh = new T.Mesh(g, new T.ShaderMaterial({
    uniforms,
    defines: { [kind]: 1 },
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
  }))
  mesh.name = name
  mesh.renderOrder = 1
  // Every instance is in world coordinates, including the receding tail.
  g.boundingSphere = new T.Sphere(new T.Vector3(landing, 1, falls.z), 3.6)
  scene.add(mesh)
  let count = 0
  function add(x, y, z, r, sx, sy, sz, seed, across, wet) {
    parcel.setXYZW(count, x, y, z, r)
    if (span) span.setXYZW(count, across.x, across.y, across.z, wet)
    shape.setXYZW(count++, sx, sy, sz, seed)
  }
  function publish() {
    mesh.visible = count > 0
    g.instanceCount = count
    changedItems(parcel, count)
    changedItems(shape, count)
    if (span) changedItems(span, count)
    count = 0
  }
  return { mesh, add, publish }
}

// The shader derives both the cap gradient and film coordinates from
// position. UV seams and per-wedge poles need no separate vertex work.
function bubbleGeometry(sides, rings, arc = Math.PI) {
  const g = new T.SphereGeometry(1, sides, rings, 0, 2 * Math.PI, 0, arc)
  return mergeVertices(g.deleteAttribute('uv').deleteAttribute('normal'))
}

// Each entrained parcel carries smaller pockets below the resolution
// of the gas grid. Share the centre buffers with the resolved spheres.
// The children spread in 3D and keep their identity across compaction.
function fineAir(world, waterScene, uniforms, air) {
  const g = new T.InstancedBufferGeometry()
  const positions = [], indices = []
  for (let i = 0; i < 30; i++) {
    const a = 4 * i
    positions.push(-1,-1,i, 1,-1,i, 1,1,i, -1,1,i)
    indices.push(a, a + 1, a + 2, a, a + 2, a + 3)
  }
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  g.setIndex(indices)
  for (const name of ['parcel', 'shape']) g.setAttribute(name, air.geometry.attributes[name])
  g.boundingSphere = air.geometry.boundingSphere
  const optics = {
    uniforms, transparent: true, depthWrite: false,
    vertexShader: `
      attribute vec4 parcel,shape;
      uniform vec2 size;
      #ifdef SUBMERGED
      uniform sampler2D poolMap;
      uniform float eyeDepth,foamAmount;
      ${creekDensityGLSL}
      #endif
      varying vec2 corner;
      varying float coverage;
      void main(){
        float seed=parcel.w*4917.+position.z;
        vec3 key=fract(vec3(.1031,.11369,.13787)*seed);
        key+=dot(key,key.yzx+19.19);
        vec3 q=fract((key.xxy+key.yzz)*key.zyx);
        float radius=.00046+.00107*fract(dot(q,vec3(13.1,7.8,3.7)));
        vec3 delta=q-.5;
        // The packet fans out and shears with submergence. Use its
        // depth, so children freeze with the particle on pause.
        float spread=min(.11+.18*shape.w,.76*shape.w+.012);
        delta.xz+=shape.w*.39*vec2(delta.y,-delta.x);
        vec3 p=parcel.xyz+delta*vec3(1.,1.21,1.)*spread;
        vec4 clip=projectionMatrix*viewMatrix*vec4(p,1.);
        float pixels=radius*size.y*projectionMatrix[1][1]/max(.01,clip.w);
        coverage=min(1.,pixels*pixels*.51)*smoothstep(.009,.055,shape.w);
        #ifdef SUBMERGED
        // Stop extinction at this bead. The full ray to the gravel
        // would hide even the nearest glints in a dense column.
        if(coverage>.008){
          float level=cameraPosition.y+eyeDepth;
          vec3 stepRay=(p-cameraPosition)/3.;
          float air=0.;
          for(int i=0;i<3;i++)
            air+=plungeDensity(cameraPosition+(float(i)+.5)*stepRay,level);
          coverage*=exp(-length(stepRay)*(.65+10.*air*min(1.,foamAmount)));
        }
        #endif
        corner=position.xy;
        clip.xy+=corner*max(1.42,pixels)*clip.w/size;
        gl_Position=coverage>.008?clip:vec4(2.,2.,2.,1.);
      }`,
    fragmentShader: first + `
      uniform float foamAmount;
      #ifdef SUBMERGED
      uniform sampler2D depth;
      #endif
      varying vec2 corner;
      varying float coverage;
      void main(){
        float rr=dot(corner,corner);
        float alpha=coverage*sat(foamAmount)*(1.-smoothstep(.55,1.,rr));
        if(alpha<.018)discard;
        #ifdef SUBMERGED
        if(gl_FragCoord.z>texelFetch(depth,ivec2(gl_FragCoord.xy),0).r)discard;
        #endif
        float light=.12+.68*rr+5.3*smoothstep(-.24,.42,corner.y);
        gl_FragColor=vec4(storeLight(ambient*light),alpha*(.68+.28*rr));
      }`,
  }
  // Above water the interface must refract the bubbles. Below water
  // composite them over the volume, still depth-tested against rock.
  // One draw per eye, sharing both instance and vertex buffers.
  const fine = new T.Mesh(g, new T.ShaderMaterial(optics))
  const immersed = new T.Mesh(g, new T.ShaderMaterial({ ...optics, defines: { SUBMERGED: 1 } }))
  fine.name = 'Entrained fine bubbles'
  immersed.name = 'Fine bubbles seen underwater'
  fine.renderOrder = immersed.renderOrder = 1
  world.add(fine)
  waterScene.add(immersed)
  return { fine, immersed }
}

export function cascadeFoam(world, waterScene, params, creek) {
  const foam = batch(waterScene, params, 'FILM', 'Cascade foam', new T.PlaneGeometry(2, 2, 4, 4))
  const air = batch(world, params, 'SUBMERGED', 'Plunge pool air', bubbleGeometry(7, 5), 4)
  const { fine, immersed } = fineAir(world, waterScene, params, air.mesh)
  const suds = batch(waterScene, params, 'SUDS', 'Cascade and pool suds',
    bubbleGeometry(9, 3, Math.PI / 2), capsPerPatch)
  const live = [], jets = [], near = []
  const pockets = plungeAir(creek)
  const stats = { surface: 0, attached: 0, clinging: 0, submerged: 0, dives: 0, returns: 0 }
  let last, underwater = false

  function setUnderwater(value) {
    underwater = value
    fine.visible = stats.entrained > 0 && !underwater
    immersed.visible = stats.entrained > 0 && underwater
  }

  function reset() {
    creek.foamSteps?.delete(intermediate)
    last = undefined
    live.length = jets.length = near.length = 0
    stats.surface = stats.attached = stats.clinging = stats.submerged = stats.dives = stats.returns = 0
    stats.entrained = stats.surfaced = 0
    pockets.reset()
    setUnderwater(false)
    fine.geometry.instanceCount = 0
    foam.publish()
    air.publish()
    suds.publish()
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
    // Stone entries carry the actual volume of a single bead or strip.
    // Cascade particles each represent a much larger group of drops.
    const yieldRate = fine ? (e.returning ? 69000 : 1520) * min(1, max(0, (normal - .52) / 1.5))
      : shelfHit ? 290 : 205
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
      age: 0, emerged: 0, edgeAge: 0, spin: 0, slope: 0,
      life: fine ? .28 + .39 * random() : poolHit ? 1.25 + 1.15 * random() : .46 + .61 * random(),
      attached: !!e.wall, depth: 0, down: e.wall ? .29 : 0, pressure: 0, bend: e.wall ? 1 : 0,
    }
    if (poolHit) enterPool(p)
    if (obstacle) {
      // Store contact on the unit sphere of the solid, independent of
      // its translation. Water loses most of its speed at the boundary.
      p.stage = -1
      p.obstacle = obstacle
      if (obstacle.limb) p.contactLag = e.t == null ? 0 : max(0, min(1, e.i - e.t * rate))
      p.attached = true
      // Thin strands wash off the swimmer before the next full stroke.
      p.life = obstacle.limb ? .18 + .19 * seed : p.life + .72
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
  function slide(p, body, lag, limb) {
    const { rx, ry, rz } = body
    const x = p.u / rx, y = p.v / ry, z = p.w / rz
    const inv = 1 / hypot(x, y, z)
    let nx = x * inv, ny = y * inv, nz = z * inv
    p.down += 9.81 * dt
    const normal = p.vx * nx - p.down * ny + p.vz * nz
    const drag = .71 + .12 * p.seed
    p.vx = (p.vx - normal * nx) * drag
    p.vz = (p.vz - normal * nz) * drag
    p.down = (p.down + normal * ny) * drag
    let u = p.u + dt * p.vx / rx
    let v = p.v - dt * p.down / ry
    let w = p.w + dt * p.vz / rz
    if (limb) {
      // A strike records the section at the end of its own tick. Move
      // the patch along the shaft before projecting onto the capsule:
      // axial travel is not part of the new wet normal.
      const back = p.age === dt ? 0 : lag
      const px = body.x - (body.dx ?? 0) * back + rx * u
      const py = body.y - (body.dy ?? 0) * back + ry * v
      const pz = body.z - (body.dz ?? 0) * back + rz * w
      body = bodySection(limb, px, py, pz, lag)
      u = (px - body.x + body.dx * lag) / rx
      v = (py - body.y + body.dy * lag) / ry
      w = (pz - body.z + body.dz * lag) / rz
    }
    // A reversing segment can collapse to a point and then extend
    // through the old patch. On its axis there is no contact normal;
    // release the water for ordinary displacement instead of pinning it.
    const length = hypot(u, v, w)
    if (!(length > .00001)) {
      p.attached = false
      return
    }
    const scale = 1 / length
    p.u = u * scale
    p.v = v * scale
    p.w = w * scale
    if (limb) {
      nx = p.u
      ny = p.v
      nz = p.w
    }
    const offset = min(.09 * p.r, .04 * min(rx, ry, rz))
    p.x = body.x - (body.dx ?? 0) * lag + rx * p.u + offset * nx
    p.y = body.y - (body.dy ?? 0) * lag + ry * p.v + offset * ny
    p.z = body.z - (body.dz ?? 0) * lag + rz * p.w + offset * nz
    p.bend = abs(nx)
    // Surface adhesion fails around the underside. Keep the tangential
    // velocity as the foam leaves the solid and falls to the next surface.
    p.attached = ny > -.14 - .26 * p.seed
  }

  // At the previous pose the nearest bone section is the material
  // point carrying the water. Match it before moving the limb: finding
  // the nearest section in the next pose would leave foam behind.
  const radial = new T.Vector3(), before = new T.Vector3(), after = new T.Vector3()
  const rotation = new T.Quaternion()
  function carry(p, limb, lag) {
    const fresh = p.age === dt
    const previous = lag + (fresh ? p.contactLag : 1)
    const body = fresh ? p.obstacle : bodySection(limb, p.x, p.y, p.z, previous)
    radial.set(p.u, p.v, p.w)
    if (limb.dhx || limb.dhy || limb.dhz) {
      const { hx, hy, hz, dhx, dhy, dhz } = limb
      before.set(hx - previous * dhx, hy - previous * dhy, hz - previous * dhz)
      after.set(hx - lag * dhx, hy - lag * dhy, hz - lag * dhz)
      if (before.lengthSq() && after.lengthSq())
        radial.applyQuaternion(rotation.setFromUnitVectors(before.normalize(), after.normalize()))
    }
    p.u = radial.x
    p.v = radial.y
    p.w = radial.z
    slide(p, body, lag, limb)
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
    if (body?.limb) carry(p, body, lag)
    else if (body) slide(p, body, lag)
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

  // Births have independent positions and lifetimes. The old seven
  // caps lay on a ring and all rotated with a parent texture, so a
  // stalled patch looked like a patterned wheel pinned to the rock.
  // Local air pockets instead follow the surface parcel plus transient
  // relative current, packing and drainage. Offsets are in parent
  // radii, so they follow the returning column's actual smaller volume.
  function seedCaps(p) {
    const random = rng(p.seed * 4294967296)
    p.caps = []
    for (let i = 0; i < capsPerPatch; i++) {
      const size = random(), timing = random(), spacing = random()
      const angle = 2 * Math.PI * random()
      const start = i ? .19 * timing * timing : 0
      const end = start + (.24 + .86 * random()) * (p.fine ? .44 : 1)
      const scale = i ? .14 + .23 * size : .36 + .23 * size
      const offset = i ? .20 + .72 * Math.sqrt(spacing) : .38 * spacing
      const x = offset * cos(angle), z = offset * sin(angle)
      p.caps.push({ size, timing, start, end, scale, x, z, vx: .35*x, vz: .35*z })
    }
  }

  function moveCaps(p, turn) {
    const age = p.age - p.emerged
    if (p.depth > 0) return
    const speed = hypot(p.vx, p.vz)
    const ux = speed > .01 ? p.vx / speed : 0, uz = speed > .01 ? p.vz / speed : 0
    const strain = min(1.4, speed + .35 * p.pressure)
    // Local shear distorts the pockets; it never rotates an entire
    // rigid texture. Unlike a static UV transform, neighbouring caps
    // also push apart and drift at slightly different speeds.
    const shear = max(-1.5, min(1.5, .4 * turn + .12 * p.spin))
    for (const c of p.caps) {
      if (age < c.start || age >= c.end) continue
      const along = c.x * ux + c.z * uz
      const lateral = -c.x * uz + c.z * ux
      const scatter = (.21+.35*c.timing)*min(1, age*6)
      c.vx = .91 * c.vx + dt * (strain * (.8*along*ux + .32*lateral*uz) + shear*lateral*ux + scatter*c.x)
      c.vz = .91 * c.vz + dt * (strain * (.8*along*uz - .32*lateral*ux) + shear*lateral*uz + scatter*c.z)
    }
    // Small overlapping pockets press one another apart along their
    // shared meniscus. A bounded local solve, with no global neighbour
    // graph or additional draw, keeps the little groups deformable.
    for (let i = 0; i < p.caps.length; i++) {
      const a=p.caps[i]
      if (age < a.start || age >= a.end) continue
      for (let j = i+1; j < p.caps.length; j++) {
        const b=p.caps[j]
        if (age < b.start || age >= b.end) continue
        const x=b.x-a.x, z=b.z-a.z, d2=x*x+z*z
        const reach=.82*(a.scale+b.scale)
        if (d2>=reach*reach || d2<1e-8) continue
        const d=Math.sqrt(d2), push=min(.18,(reach-d)*.6)/d
        a.vx-=x*push; a.vz-=z*push
        b.vx+=x*push; b.vz+=z*push
      }
    }
    for (const c of p.caps) {
      if (age < c.start || age >= c.end) continue
      c.x+=dt*c.vx; c.z+=dt*c.vz
      const d2=c.x*c.x+c.z*c.z
      if (d2>1.15**2) {
        const bound=1.15/Math.sqrt(d2)
        c.x*=bound; c.z*=bound; c.vx*=.3; c.vz*=.3
      }
    }
  }

  function enterPool(p) {
    const current = creekAt(p.x, p.z)
    p.stage = 2
    seedCaps(p)
    // Runoff can reach the pool long after the initial shelf impact.
    p.emerged = p.age
    p.currentX = current.vx
    p.currentZ = current.vz
    p.bed = max(.02, current.depth - .056)
    p.down = p.bend = 0
  }

  // A stone entering the flow can cover foam emitted a few ticks ago.
  // Push these patches out to its wet perimeter at their present height.
  function displace(p, obstacles, lag) {
    let y
    for (const solid of obstacles) {
      // Cull on the swept extent before finding the local arm or leg
      // section. A rotating limb may have been wider a few ticks ago.
      if (abs(p.x - solid.x + (solid.dx ?? 0) * lag) >= solid.rx + abs(solid.dhx ?? 0) * lag) continue
      if (abs(p.z - solid.z + (solid.dz ?? 0) * lag) >= solid.rz + abs(solid.dhz ?? 0) * lag) continue
      y ??= p.stage === 2 ? creek.level(p.x, p.z, falls.y) - p.depth : p.y
      const b = bodySection(solid, p.x, y, p.z, lag)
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
      p.slope = -max(-.83, min(.83, slope))
      p.vx += .09 * (p.currentX - p.vx)
      p.vz += .12 * (p.currentZ - p.vz) + .042 * p.slope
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
      p.y = top + cover * min(lip ? .003 : .007, .31 * p.r)
      if (!lip) {
        // Froth gathers as the wet patch reaches the last few cm of
        // its own shelf. Backing away from the edge drains this supply.
        p.edgeAge = max(0, p.edgeAge + step * (p.x - edge < 1.4 * p.r ? 1 : -2))
        return
      }
      p.attached = true
      p.down = .55
      p.x = edge
      p.vz *= .55
    }
    // On a rough face keep the patch on the same piece of stone.
    // The foremost wall can switch by tens of cm at a narrow crack.
    p.edgeAge += step
    p.down += (.04 + .17 * p.seed - p.down) * .14
    p.bend = min(1, p.bend + dt * 8)
    const nextY = p.y - p.down * dt
    const left = ledgeWall(stage, nextY, p.z - .012), right = ledgeWall(stage, nextY, p.z + .012)
    const slope = (right - left) / .024
    // Follow the draining film toward a recess. Projecting onto the
    // face reduces lateral motion where the wall turns sharply.
    p.slope = max(-.83, min(.83, slope))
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
        seedCaps(p)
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

  const drift = { x: 0, z: 0, spin: 0 }
  function advance(tick, start, flow) {
    const { strikes: hits, obstacles = [], tick: end } = flow
    // A display frame can contain several swept obstacle positions.
    const lag = end - tick
    // Live intermediate steps receive their own completed pool field.
    // Never replay a later current on a startup archive or paused survey.
    const current = !lag && flow === creek.cascade && creek.jetDrift
    const fraction = flowFraction(tick / rate)
    jets.length = 0
    const random = rng(Math.imul(tick, 0x9e3779b1))
    // Secondary events must not resample the main jets.
    const drops = rng(Math.imul(tick, 0x85ebca6b) ^ 0xc2b2ae35)
    while (start < hits.length && hits[start].i <= tick) {
      const e = hits[start++]
      if (e.i === tick) strike(e, e.secondary ? drops : random)
    }
    pockets.advance(tick, jets, fraction, current, obstacles)
    let n = 0
    for (const p of live) {
      p.age += dt
      if (p.age >= p.life) continue
      if (p.stage < 0) {
        drain(p, obstacles, lag)
        // An arm crossing a wet patch hides it in the depth test.
        // Don't eject it sideways onto a different bone, then snap back.
        if (obstacles.length && !(p.attached && p.obstacle?.limb)) displace(p, obstacles, lag)
        live[n++] = p
        continue
      }
      if (p.stage === 2) {
        let vx = p.currentX * fraction, vz = p.currentZ * fraction, turn = 0
        if (current && current(p.x, p.z, drift)) {
          // Relax toward the flow rather than adding its momentum each
          // tick. Limit entrainment from a concentrated, shallow strike.
          const gain = 1 / Math.sqrt(1 + 4 * (drift.x * drift.x + drift.z * drift.z))
          vx += gain * drift.x
          vz += gain * drift.z
          turn = max(-3, min(3, gain * drift.spin))
        }
        p.vx += (vx - p.vx) * .035
        p.vz += (vz - p.vz) * .035
        p.x += p.vx * dt
        p.z += p.vz * dt
        plunge(p)
        p.spin *= .95
        p.a += (p.spin + turn) * dt
        moveCaps(p, turn)
        // Pockets swept back towards the foot of the fall slide along
        // the submerged rock instead of disappearing through the wall.
        const reach = (p.attached ? .7 : .45) * p.r
        const wall = p.x > poolWallBound(p.z) - reach ? ledgeWall(1, falls.y - p.depth, p.z) : Infinity
        p.attached = p.x > wall - reach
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

  const support = {}, pocket = { x: 0, y: 0, z: 0 }
  function covered(x, y, z) {
    for (const b of near) if (insideBody(b, x, y, z)) return true
    return false
  }
  const normal = new T.Vector3(), along = new T.Vector3(), across = new T.Vector3()
  // A patch carries a mixture of pockets up to the free surface. Keep
  // their sizes, positions and rupture times stable across display rates
  // without consuming random numbers from either impact stream.
  function surfaceBubbles(p, r, age, retained, obstacles) {
    // Filter the full pose once for the footprint of all seven caps.
    let n = 0
    if (obstacles?.length) {
      for (const b of obstacles) {
        if (abs(b.x - p.x) <= b.rx + 1.3 * r && abs(b.z - p.z) <= b.rz + 1.3 * r) near[n++] = b
      }
    }
    if (n !== near.length) near.length = n
    const boil = creek.boil?.(p.x, p.z) ?? 0
    const squeeze = 1 / (1 + .8 * p.pressure)
    for (const cap of p.caps) {
      const {size,timing,start,end,scale}=cap
      const rise = min(1, (age - start) * (13 + 16 * size), (end - age) * 26)
      if (rise <= 0) continue
      const radius = min(.019, r * scale * (1 + .72 * boil)) * (.52 + .48 * rise)
      if (radius < .0014) continue
      let z = p.z + r * cap.z
      let x = p.x + r * cap.x, y = creek.level(x, z, falls.y)
      if (n && covered(x, y, z)) {
        // Follow the same wet perimeter as the parent film. A small
        // setback keeps the cap clear after resampling the ripple.
        pocket.x = x
        pocket.y = y
        pocket.z = z
        displace(pocket, near, 0)
        if (pocket.x !== x || pocket.z !== z) {
          const dx = pocket.x - x, dz = pocket.z - z
          const skin = min(1, .45 * radius / hypot(dx, dz))
          x = pocket.x + dx * skin
          z = pocket.z + dz * skin
          if ((x - p.x) ** 2 + (z - p.z) ** 2 > (1.3 * r) ** 2) continue
          y = creek.level(x, z, falls.y)
        }
      }
      // A patch can be clear of the wall while one of its drifting
      // pockets enters a projecting toe. Seat that cap on the wet edge,
      // never the dry lip, and don't drag it across a deep fracture.
      if (x + radius + .0027 > poolWallBound(z)) {
        const limit = max(x, p.x) - 1.3 * r
        // A steep ripple can change the local wall at the new height.
        let pass = 0
        for (; pass < 3; pass++) {
          const edge = ledgeWall(1, y, z, support) - .45 * radius
          if (!support.block) break
          if (x <= edge) {
            // A meniscus already close to the rock can bridge the
            // capillary-scale gap and pin temporarily, not jump to
            // the opposite side of a large fracture.
            if ((!p.attached && p.vx+r*cap.vx<=0) || edge-x > radius+.0027 || pass) break
          }
          x = edge
          if (x < limit) break
          y = creek.level(x, z, falls.y)
        }
        if (x < limit) continue
        // A third correction can cross another triangle. If the cap
        // still has no water beneath it, stop rather than oscillate.
        if (pass === 3 && x > ledgeWall(1, y, z, support) && support.block) continue
      }
      // At a pinched gap (e.g. between a hand and the toe), no free
      // surface remains to hold the cap, even after projection.
      if (n && covered(x, y, z)) continue
      const height = rise * min(.98, .52 + .39 * timing + .42 * boil) * (.48 + .52 * retained) * squeeze
      suds.add(x, y, z, radius, normal.x, normal.y, normal.z, height)
    }
  }

  // Seat a few larger pockets on the same bowed film as the fine foam.
  // Their local coordinates stay with the patch as it turns over a lip.
  // Each has a different drainage time. Never grow caps on free spray.
  function ledgeBubbles(p, width, wet) {
    const lift = min(.0045, .23 * width) * (.35 + .65 * wet)
    const edge = p.stage >= 0 && p.edgeAge > 0
    const count = edge && !p.fine ? capsPerPatch : 3
    for (let i = 0; i < count; i++) {
      const seed = (p.seed * (7 + 10 * i)) % 1
      const small = i >= 3 || p.fine
      // Fresh wall strikes and the turn over the lip can carry a
      // second group of small caps. Each opens at its own film thickness.
      const timing = (p.seed * (31 + 8 * i)) % 1
      const growth = small ? 24 * p.edgeAge - 1.7 * timing : 21 * p.age - .52 * i
      const left = wet - (small ? .17 + .27 * seed : .20 + .29 * seed)
      if (growth <= 0 || left <= 0) continue
      const life = min(1, growth, (edge ? 28 : 5) * left)
      const scale = small ? .14 + .15 * timing : .17 + .22 * seed
      const radius = min(.009, width * scale) * life
      if (radius < .0014) continue
      const angle = p.a + 2.4 * i + .52 * seed
      const u = (small ? .22 + .05 * seed : .10 + .08 * i) * cos(angle)
      const v = (small ? .44 + .13 * timing : .14 + .13 * i) * sin(angle)
      const side = v * (1 - .39 * u * u + .21 * u) + u * (1 - u) * (.5 - p.seed)
      const h = .0004 + lift * (1 - v * v) * (1 - .57 * u * u)
      suds.add(p.x + along.x * u + across.x * side + normal.x * h,
        p.y + along.y * u + across.y * side + normal.y * h,
        p.z + along.z * u + across.z * side + normal.z * h,
        radius, normal.x, normal.y, normal.z, -life * (.43 + .38 * seed))
    }
  }

  function patch(p, y, r, obstacles) {
    const { x, z, seed, stage, bend } = p
    if (stage === 2) {
      // Tilt into the disturbed pool instead of floating over its ripples.
      const h = .024
      normal.set(y - creek.level(x + h, z, falls.y), h, y - creek.level(x, z + h, falls.y))
      along.set(p.vx, 0, p.vz)
    } else if (stage < 0) {
      const b = p.obstacle
      if (p.attached) {
        // A tangent patch wider than the contact would stand clear of
        // the curved surface at its ends, especially on a hand or pebble.
        r = min(r, .26 * min(b.rx, b.ry, b.rz))
        normal.set(p.u / b.rx, p.v / b.ry, p.w / b.rz)
      } else normal.set(-1, 0, 0)
      along.set(p.vx, -p.down, p.vz)
    } else {
      // The same cross slope drives advection and orients the patch as
      // it folds over the lip. Limit the tilt at a deep fissure.
      normal.set(-bend, 1 - bend, p.slope)
      along.set(p.vx * (1 - bend), -p.down, p.vz)
    }
    normal.normalize()
    along.addScaledVector(normal, -along.dot(normal))
    const speed = along.length()
    if (speed < .001) {
      if (abs(normal.z) < .9) along.set(-normal.y, normal.x, 0)
      else along.set(0, -normal.z, normal.y)
    }
    // Fresh air feeds a denser seam. Old foam opens gradually from
    // within, then contracts. A returning bubble starts a smaller film.
    const age = p.age - p.emerged
    const retained = Math.exp(-1.85 * age / p.life)
    const wet = retained * (p.fine ? .54 : .83 + .17 * seed)
    const stretch = min(1, 1.26 * speed)
    const width = r * (.53 + .2 * seed + min(.18, .16 * p.pressure)) * (.64 + .36 * retained)
    along.setLength(r * (1.37 + .9 * stretch))
    across.crossVectors(normal, along).setLength(width)
    // Negative seed retains parent metadata for the inspector; the
    // vertex stage clips the pool film before rasterizing it.
    const inPool = stage === 2
    foam.add(x, y, z, r, along.x, along.y, along.z, inPool ? -max(.000001, seed) : seed, across, wet)
    if (inPool) surfaceBubbles(p, r, age, retained, obstacles)
    else {
      // Fine spray needs a wet rock face. Larger patches can also
      // travel over a shelf or cling to a moving obstacle.
      const supported = p.fine ? stage >= 0 && p.attached : stage >= 0 || p.attached
      if (supported) ledgeBubbles(p, width, wet)
    }
  }

  function publish(obstacles) {
    stats.surface = stats.attached = stats.clinging = stats.submerged = 0
    for (const p of live) {
      const { x, z, a, depth } = p
      const y = p.stage === 2 ? creek.level(x, z, falls.y) - depth : p.y
      const r = p.r * min(1, 17 * (p.age - p.emerged + dt), 6 * (p.life - p.age))
      if (depth > 0) {
        const dx = cos(a), dz = sin(a)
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
        patch(p, y, r, obstacles)
      }
    }
    pockets.publish(air, suds, stats)
    foam.publish()
    air.publish()
    setUnderwater(underwater)
    fine.geometry.instanceCount = air.mesh.geometry.instanceCount
    suds.publish()
  }

  function catchUp(flow) {
    // The strike archive holds fifteen ticks. Usually only the newest
    // one is needed, even when the display spans multiple water steps.
    const { strikes, tick } = flow
    let start = strikes.length
    while (start && strikes[start - 1].i > last) start--
    while (last < tick) start = advance(++last, start, flow)
  }

  function intermediate(flow) {
    if (last + 1 === flow.tick) catchUp(flow)
  }

  function step(t, player, enabled, flow = creek.cascade) {
    const tick = flow.tick
    if (!enabled || !activeCascade(flow, player)) {
      if (last !== undefined) reset()
      return
    }
    // A paused flyover uses a separate, frozen cascade. Even on the
    // same tick it cannot supply live foam after resume or a creek reset.
    const liveFlow = flow === creek.cascade
    if (last !== undefined && creek.foamSteps && creek.foamSteps.has(intermediate) !== liveFlow) reset()
    if (tick === last) return
    // The cascade retains strikes for the entire live frame. Replaying
    // only the startup window here would discard older foam on a hitch.
    if (last === undefined || tick < last || tick - last > maxLiveTicks) {
      reset()
      last = tick - warmTicks
    }
    if (liveFlow) creek.foamSteps?.add(intermediate)
    catchUp(flow)
    publish(flow.obstacles)
  }

  reset()
  return { step, reset, setUnderwater, surface: foam.mesh, bubbles: air.mesh, fine, immersed, suds: suds.mesh, stats }
}
