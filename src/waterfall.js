import * as T from 'three'
import { waterShelterGLSL } from './reflection.js'
import { sprayLightGLSL } from './spray-light.js'
import { first } from './atmosphere.js'
import { sheetReliefGLSL } from './foam-relief.js'
import { falls, flight, pool } from './jungle-creek.js'
import { columns, lanes, rows, rate, trajectory } from './cascade.js'
import { seaDefines, seaMapsGLSL } from './material-arrays.js'
import { cornerGLSL, meshGLSL } from './water-layers.js'

const fanRows = 4, maxFans = 32
const { min, max } = Math

// Reconstruct a connected surface through the airborne particles. The
// index buffer stays fixed. Only the live portion of the attributes moves.
function skin() {
  const geometry = new T.BufferGeometry()
  const count = columns * ((rows + 1) * lanes + (fanRows + 1) * maxFans)
  const position = new T.BufferAttribute(new Float32Array(3 * count), 3)
  const path = new T.BufferAttribute(new Float32Array(4 * count), 4)
  const flux = new T.BufferAttribute(new Float32Array(4 * count), 4)
  geometry.setAttribute('position', position)
  geometry.setAttribute('path', path)
  geometry.setAttribute('flux', flux)
  const indices = []
  let start = 0
  function strip(n) {
    for (let j = 1; j <= n; j++)
      for (let i = 1; i < columns; i++) {
        const k = start + j * columns + i
        indices.push(k - columns - 1, k - 1, k - columns, k - 1, k, k - columns)
      }
    start += (n + 1) * columns
  }
  for (let i = 0; i < lanes; i++) strip(rows)
  const curtain = indices.length
  for (let i = 0; i < maxFans; i++) strip(fanRows)
  geometry.setIndex(indices)
  geometry.setDrawRange(0, 0)
  geometry.boundingSphere = new T.Sphere(new T.Vector3(falls.x - .7, falls.y + .8, falls.z), 2.1)
  const point = {}
  function update(t, flow, spray) {
    let v = 0
    const now = flow.tick
    // Pin the top edge to the feeder. The next row moves continuously
    // even on displays that show two frames between particle launches.
    for (let lane = 0; lane < lanes; lane++) {
      for (let j = 0; j <= rows; j++) {
        const i = now - max(0, j - 1)
        const age = j ? max(0, t - i / rate) : 0
        const layer = flow.row(i)
        for (let k = 0; k < columns; k++) {
          const p = layer[lane * columns + k]
          trajectory(point, p, age)
          position.setXYZ(v, point.x + (j ? 0 : .027), max(falls.y - .065, point.y), point.z)
          path.setXYZW(v, p.side, age / flight, p.across, t - age)
          flux.setXYZW(v++, p.load, p.rough, p.vy - 9.81 * age, p.vx)
        }
      }
    }
    // A fresh impact lifts a local arc of thin film. Its broken tips
    // share the momentum of the launched spray and fall under gravity.
    const fans = spray ? min(flow.crowns.length, maxFans) : 0
    for (let i = 0; i < fans; i++) {
      const c = flow.crowns[i], age = max(0, t - c.t)
      const life = min(1, age * 4.905 / c.lift)
      for (let j = 0; j <= fanRows; j++) {
        const u = j / fanRows, out = age * (.64 + .36 * u)
        for (let k = 0; k < columns; k++) {
          const side = 2 * k / (columns - 1) - 1
          const bend = c.width * side
          const tip = c.lift * (1 - .31 * side * side + .26 * c.bias * side)
          const up = age * (tip - 4.905 * age)
          position.setXYZ(v, c.x + out * (c.vx - c.vz * bend),
            c.y + u * up - .016 * (1 - u), c.z + out * (c.vz + c.vx * bend))
          path.setXYZW(v, side, 2 + u, c.z + .11 * side, c.t - .13 * u)
          flux.setXYZW(v++, 1 - life, .5 + .5 * u, 0, 1)
        }
      }
    }
    geometry.setDrawRange(0, curtain + 6 * fans * fanRows * (columns - 1))
    for (const a of [position, path, flux]) {
      a.clearUpdateRanges()
      a.addUpdateRange(0, v * a.itemSize)
      a.needsUpdate = true
    }
  }
  return { geometry, update }
}

const vertex = cornerGLSL + waterShelterGLSL + `
attribute vec4 path;
attribute vec4 flux;
varying vec3 point,shelter;
varying vec4 sheet;
varying vec4 load;
void main(){
 corner=cornerLabel(gl_VertexIndex,${columns});
 point=position;
 shelter=waterShelter(point);
 sheet=path;
 load=flux;
 gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
}`

const fragment = meshGLSL + first + sprayLightGLSL + seaMapsGLSL + sheetReliefGLSL + `
uniform sampler2D depth;
uniform vec2 size;
uniform float foamAmount;
uniform bool particleEffects;
varying vec3 point,shelter;
varying vec4 sheet;
varying vec4 load;
void main(){
 float ink=meshLine();
 // A trough can keep a parcel airborne beyond its still-water flight.
 bool splash=sheet.y>=2.;
 bool visible=(!splash || particleEffects) && gl_FragCoord.z<=textureLod(depth,gl_FragCoord.xy/size,0.).r;
 if(!showSurface){
   if(!visible)discard;
   gl_FragColor=wireOnly(ink);
   return;
 }
 // Material coordinates are attached to a parcel at birth. Stretching
 // lengthens the highlights and opens transparent gaps between threads.
 vec2 st=vec2(sheet.z,-sheet.w*1.35);
 vec2 fold=chopAt(st*vec2(1.87,.55)).rg-.5;
 vec3 pores=foamAt(st*vec2(2.74,.89)+fold*.069).rgb;
 float rim=smoothstep(.57,1.,abs(sheet.x));
 float stretch=smoothstep(.12,1.,sheet.y);
 float thread=smoothstep(.18,.84,pores.g+.28*pores.b+.24*fold.x);
 float mass=sat(load.x*(.83+.44*thread));
 float fray=smoothstep(.06,.45,mass+.36*thread-.31*rim);
 float cover=mix(1.,fray,stretch);
 if(splash)cover=fray*sat(load.x*2.8)*(1.-smoothstep(2.68,3.12,sheet.y));
 float entrain=sat((.12+.59*load.y+.32*rim)*(.22+.95*thread));
 // Clear, fast water near the lip breaks into intermittent ropes.
 float airFill=sat(foamAmount*(splash?.57+.24*thread:entrain*(.015+.74*stretch*stretch)));
 vec3 face=cross(dFdx(point),dFdy(point));
 vec3 n=face/max(length(face),1.e-10);
 // The velocity tangent supplies a smooth longitudinal normal through
 // adjacent triangles. Let the transported folds take over at the rim.
 if(!splash){
   vec3 axis=normalize(vec3(load.zw,0.));
   n=normalize(mix(axis,dot(n,axis)<0.?-n:n,.23+.33*stretch+.16*rim));
 }
 vec3 eye=normalize(cameraPosition-point);
 if(dot(n,eye)<0.)n=-n;
 // Calm water rolls over the lip as one surface. The anisotropic
 // capillary slopes pick up the light as the column thins and tears.
 vec3 ripple=vec3(fold.x,.36*fold.y,pores.g-.5);
 n=normalize(n+(ripple-n*dot(ripple,n))*(.21+.47*stretch+.32*load.y));
 visible=visible && cover>=.025;
 float openSky=skyAccess(shelter,vec2(0.));
 float lit=visible?visibility(point,n,openSky):0.;
 vec3 caps=sheetRelief(point,st,airFill,visible,lit);
 if(!visible)discard;
 vec3 ray=reflect(-eye,n);
 float fres=.0204+.9796*pow(1.-sat(dot(n,eye)),5.);
 float glint=lit*pow(sat(dot(ray,sun)),mix(228.,72.,airFill));
 vec3 beam=direct*lit;
 vec3 fill=ambient*sprayFill(shelter,vec3(0.,1.,0.));
 vec3 bank=fill*vec3(.14,.21,.105);
 float window=skyAccess(shelter,ray.xz)*smoothstep(.0,.46,ray.y);
 vec3 reflected=mix(bank,skyColor(ray,0.),window);
 float back=pow(sat(dot(-eye,sun)),4.);
 vec3 film=ambient*sprayFill(shelter,n)*vec3(.39,.58,.5);
 film+=beam*vec3(.32,.7,.61)*back*(1.-.64*mass)*.24;
 // Multiple scattering gives the frothy portions a softly lit core.
 // Distinguish the broad sky opening from a direct patch of sunlight.
 float incident=abs(dot(n,sun));
 float shadow=1.-.24*mass*stretch;
 vec3 white=(fill*.88+beam*(.065+.58*incident+.14*back))*caps.y*shadow+beam*caps.z;
 float bubbles=sat(airFill*caps.x);
 // Composite each contribution once. The uncovered fraction transmits
 // the actual lit rock or pool behind the sheet at this exact pixel.
 float specular=(1.-bubbles)*mix(fres,1.,glint);
 float body=(1.-bubbles-specular)*(.046+.14*mass);
 float alpha=bubbles+specular+body;
 vec3 color=(white*bubbles+film*body+reflected*specular+direct*glint*(1.-.8*bubbles))/max(.001,alpha);
 gl_FragColor=vec4(meshTint(storeLight(mist(color,point)),ink),cover*alpha);
}`

export function waterfall(scene, params, flow) {
  const { geometry, update } = skin()
  const material = new T.ShaderMaterial({
    defines: seaDefines(params),
    uniforms: params,
    vertexShader: vertex,
    fragmentShader: fragment,
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
  })
  material.forceSinglePass = true
  const mesh = new T.Mesh(geometry, material)
  mesh.name = 'Spring waterfall'
  mesh.renderOrder = 1
  scene.add(mesh)

  let last
  function reset() {
    last = undefined
    geometry.setDrawRange(0, 0)
  }
  function step(t, player, emit, haze, air) {
    if (flow.tick === undefined || (player.x - pool.x) ** 2 + (player.z - pool.z) ** 2 > 16 ** 2)
      return reset()
    update(t, flow, !!emit)
    // Simulation owns collision timing. Rendering may see several
    // arrivals in a frame or the same tick twice on a fast display.
    // On entry the simulation has already primed the landing. Include
    // the bounded tail at its original ages, once, on the first draw.
    if (last === undefined || last > flow.tick) last = -Infinity
    if (emit) for (const e of flow.events) {
      if (e.i <= last) continue
      const { x, y, z, t, vx, vy, vz, r } = e
      emit({ x, y, z, t, vx, vy, vz, r, fresh: true })
      if (e.plume) air?.burst(x, y - .014, z, t, .26 + .12 * vy, vx, vz)
      // Only a rough impact that ejected fast beads qualified in the
      // solver. Pass its momentum to the mist without a second surf gate.
      if (e.mist) haze.burst(x, y, z, t, min(1, vy / 3.1), e)
    }
    last = flow.tick
  }
  return { mesh, step, reset }
}
