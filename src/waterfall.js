import * as T from 'three'
import { first } from './atmosphere.js'
import { rng } from './coast.js'
import { sheetReliefGLSL } from './foam-relief.js'
import { falls, jet, edges, speeds, flight } from './jungle-creek.js'
import { seaDefines, seaMapsGLSL } from './material-arrays.js'
import { cornerGLSL, meshGLSL } from './water-layers.js'

const { sin, cos } = Math
const gravity = 9.81
const strike = gravity * flight
const columns = 13

// Precompute both flights as one indexed draw. The same launch time
// follows each ridge over the lip and back up through the splash fan.
function sheets() {
  const positions = [], paths = [], index = []
  function strip(rows, sample) {
    const base = positions.length / 3
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i < columns; i++) {
        const side = 2 * i / (columns - 1) - 1
        sample(side, j / rows)
        if (j && i) {
          const k = base + j * columns + i
          index.push(k - columns - 1, k - 1, k - columns, k - 1, k, k - columns)
        }
      }
    }
  }
  for (let lane = 0; lane < speeds.length; lane++) {
    strip(24, (side, u) => {
      const age = flight * u
      const p = jet(lane, side, age)
      // Overlap the upstream surface and stay buried through a trough.
      positions.push(p.x + (u === 0 ? 0.028 : 0), p.y - (u === 1 ? 0.05 : 0), p.z)
      paths.push(side, u, p.across, age)
    })
    strip(9, (side, u) => {
      const p = jet(lane, side, flight)
      const lift = strike * (0.232 + 0.056 * sin(34 * p.across) + 0.026 * cos(61 * p.across))
      const age = 2 * lift * u / gravity
      positions.push(
        p.x - p.speed * age * (0.68 + 0.24 * cos(31 * p.across)),
        falls.y - 0.025 + (lift - 0.5 * gravity * age) * age,
        p.z + side * age * 0.34,
      )
      paths.push(side, 2 + u, p.across, flight + age)
    })
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('path', new T.Float32BufferAttribute(paths, 4))
  geometry.setIndex(index)
  geometry.computeBoundingSphere()
  geometry.boundingSphere.radius += 0.1 // include moving creases
  return geometry
}

const vertex = cornerGLSL + `
uniform float t;
attribute vec4 path;
varying vec3 point;
varying vec4 sheet;
void main(){
 corner=cornerLabel(gl_VertexIndex,${columns});
 point=position;
 sheet=path;
 float launch=t-path.w;
 float fold=sin(14.7*launch+23.*path.z)+.47*sin(34.*launch-49.*path.z);
 float stretch=min(1.,path.y);
 point.x+=.022*stretch*fold;
 point.z+=.013*stretch*sin(18.*launch+12.*path.z);
 if(path.y>1.)point.y+=.042*fold*sin(3.14159*(path.y-2.));
 gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
}`

const fragment = meshGLSL + first + seaMapsGLSL + sheetReliefGLSL + `
uniform sampler2D depth;
uniform vec2 size;
uniform float foamAmount;
uniform bool particleEffects;
varying vec3 point;
varying vec4 sheet;
void main(){
 float ink=meshLine();
 bool splash=sheet.y>1.;
 bool visible=(!splash || particleEffects) && gl_FragCoord.z<=textureLod(depth,gl_FragCoord.xy/size,0.).r;
 if(!showSurface){
   if(!visible)discard;
   gl_FragColor=wireOnly(ink);
   return;
 }
 // Texture follows the launch coordinate. A short patch stretches
 // vertically as it accelerates, then folds up on the returning arc.
 vec2 st=vec2(sheet.z,sheet.w-t);
 vec2 fold=chopAt(st*vec2(1.43,.69)).rg-.5;
 vec3 pores=foamAt(st*vec2(1.87,.73)+fold*.058).rgb;
 float rim=smoothstep(.54,1.,abs(sheet.x));
 float stretch=smoothstep(.1,1.,sheet.y);
 float rough=smoothstep(.22,.78,pores.g+.24*pores.b+.13*fold.x);
 float lace=smoothstep(.16,.52,rough+.32*pores.r);
 float cover=mix(1.,lace,stretch*(.28+.69*rim));
 if(splash)cover=lace*(1.-smoothstep(2.36,3.,sheet.y));
 float airFill=sat(foamAmount*(.08+.65*stretch+.24*rim)*(rough+.28*rim));
 if(splash)airFill=max(airFill,sat(.58*foamAmount));
 vec3 n=normalize(cross(dFdx(point),dFdy(point)));
 n=normalize(n+vec3(fold.x,.33*fold.y,pores.g-.5)*(.28+.49*stretch));
 visible=visible && cover>=.025;
 float lit=visible?visibility(point,vec3(0.,1.,0.)):0.;
 vec3 caps=sheetRelief(point,st,airFill,visible,lit);
 if(!visible)discard;
 vec3 eye=normalize(cameraPosition-point);
 float fres=pow(1.-sat(abs(dot(n,eye))),4.);
 float glint=pow(sat(dot(reflect(-eye,n),sun)),96.);
 vec3 beam=direct*lit;
 vec3 clearWater=(ambient+.21*beam)*vec3(.39,.76,.71);
 vec3 film=mix(clearWater,horizon,.57*fres);
 vec3 white=(ambient*.84+beam*(.33+.38*abs(n.y)))*caps.y+beam*caps.z;
 float bubbles=airFill*caps.x;
 vec3 color=mix(film,white,bubbles)+beam*glint*(1.84-.86*bubbles);
 float alpha=cover*sat(.16+.57*bubbles+.31*fres+.52*glint*lit);
 gl_FragColor=vec4(meshTint(storeLight(mist(color,point)),ink),alpha);
}`

export function waterfall(scene, params) {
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
  const mesh = new T.Mesh(sheets(), material)
  mesh.name = 'Spring waterfall'
  mesh.renderOrder = 1
  scene.add(mesh)

  // Sample the impact on a fixed clock. Returning droplets enter the same
  // collision and wake path as player spray. Bound work after a camera cut.
  let last = null
  function reset() {
    last = null
  }
  function step(t, player, emit, haze, air) {
    if (!emit || (player.x - falls.x) ** 2 + (player.z - falls.z) ** 2 > 22 ** 2) return reset()
    const tick = Math.floor(t * 120)
    if (last === null || last > tick) last = tick - 1
    for (let i = Math.max(tick - 23, last + 1); i <= tick; i++) {
      const at = i / 120
      const hash = Math.imul(i + 1, 0x9e3779b1)
      const random = rng(hash ^ (hash >>> 15))
      const lateral = random() - 0.5
      let lane = 0
      while (lateral > edges[lane + 1]) lane++
      const side = 2 * (lateral - edges[lane]) / (edges[lane + 1] - edges[lane]) - 1
      // A few beads shed from each thinning margin before touchdown.
      // Keep their accumulated downward velocity as they leave the sheet.
      if (i % 5 === 1) {
        const age = flight * (0.36 + 0.51 * random())
        const sign = Math.sign(side)
        const { x, y, z, speed } = jet(lane, sign, age)
        emit({
          x, y, z, t: at, fresh: true,
          vx: -speed - random() * 0.29, vy: -gravity * age,
          vz: sign * random() * 0.37, r: 0.0018 + random() * 0.0037,
        })
        continue
      }
      const { x, y, z, speed } = jet(lane, side, flight)
      const angle = 2 * Math.PI * random()
      const kick = speed * (0.13 + random() * 0.74)
      emit({
        x, y: y + 0.032, z, t: at, fresh: true,
        vx: -0.39 * speed + kick * cos(angle), vz: kick * sin(angle),
        vy: strike * (0.12 + random() ** 2 * 0.33), r: 0.0016 + random() ** 2 * 0.0041,
      })
      if (i % 15 === 0) air?.burst(x, y, z, at, 0.45, -speed, 0)
      if (i % 43 === 0) haze.burst(x, y, z, at, 0.76)
    }
    last = tick
  }
  return { mesh, step, reset }
}
