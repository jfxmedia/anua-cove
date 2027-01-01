import { creekGLSL } from './creek-water.js'
import { upperWakeChart, upperWakeGLSL } from './upper-wake.js'
import { activeCascade } from './cascade.js'
import { plungeRipples } from './plunge-ripples.js'
import { flowFraction } from './rain-cycle.js'
import { shorePagesGLSL } from './shore-pages.js'
import { minRise, fullRise } from './rock-contact.js'
// Local wave propagation over the scanned shore. The two most recent
// displacements are signed fixed point, so the solver works on WebGL 2
// without a float framebuffer or float blending on the phone.
import * as T from 'three'
import { WakeInput, cavity } from './wake-input.js'
import { markAtlas } from './shore-atlas.js'
import { wakeSolve, wakeSample } from './wake-field.js'
import { uniform } from './atmosphere.js'

const hz = 60,
  dt = 1 / hz
const screen = `void main(){gl_Position=vec4(position.xy,0.,1.);}`
const common = `
uniform sampler2D state;
uniform float density;
const ivec2 X=ivec2(1,0),Z=ivec2(0,1);
const float precisionScale=320000.;
vec2 storeHeight(float h){
 float v=floor(clamp(h*precisionScale+32768.5,256.,65535.));
 return vec2(floor(v/256.),mod(v,256.))/255.;
}
float readHeight(vec2 bytes){
 return (dot(bytes,vec2(65280.,255.))-32768.)/precisionScale;
}
// Reserved first byte tells rock (blue) from shore (black).
float neighbour(vec4 pixel,float center){
 return pixel.r==0.?center:readHeight(pixel.rg);
}
float rock(vec4 pixel){
 return pixel.r==0. && pixel.b>.5?1.:0.;
}
// Dry rock has no previous wave height. Its spare byte records how far
// the top is exposed so that a passing crest can overtop a low stone.
float exposureAt(vec4 v){return rock(v)*v.a;}
// Finite-depth gravity-wave dispersion for the dominant wavelength of
// each grid. Phase speed approaches sqrt(g*h) over a shoal and stays
// bounded offshore. The nine-point stencil sums crossing wave trains.
float courantSquared(float depth,float k,float stepsPerMetre){
 return (9.81/k)*tanh(k*depth)*stepsPerMetre*stepsPerMetre;
}
`
const propagate =
  common +
  `
${shorePagesGLSL}
uniform sampler2D survey,kicks,poolMap;
${creekGLSL}
${upperWakeGLSL}
uniform float creekScale;
bool upperColumn(vec2 p,inout float level,inout float depth,out bool reach,out vec2 velocity){
 reach=inUpperReach(p);
 velocity=vec2(0.);
 if(reach){
   vec3 cell=upperWakeCell(p,creekScale);
   velocity=cell.xy;
   depth=cell.z;
   return true;
 }
 if(!inCreekChart(p))return false;
 vec4 cell=creekCell(p);
 if(cell.r<=0.)return false;
 level=creekHeight(cell,p);
 depth=cell.b*3.2-.52;
 return true;
}
uniform highp sampler2DArray sea;
uniform vec2 surveyOrigin,rippleOrigin;
uniform ivec2 shift;
uniform float t,dt;
uniform bool firstStep,emit,adaptiveWater;
// Reflect both time levels at blocked links, including closed corners.
const vec4 atRest=vec4(128./255.,0.,128./255.,0.);
vec4 connected(vec4 v,vec4 center){return v.r==0.?center:v;}
vec2 waveCurvature(ivec2 p,vec4 c,vec4 e,vec4 w,vec4 n,vec4 s){
 // Apply the isotropic nine-point stencil before unpacking. Constant
 // byte offsets cancel, and BA gives velocity curvature at no extra taps.
 vec4 axial=connected(e,c)+connected(w,c)+connected(n,c)+connected(s,c)-4.*c;
 vec4 corners=(e.r*n.r>0.?connected(texelFetch(state,p+X+Z,0),c):c)
             +(w.r*n.r>0.?connected(texelFetch(state,p-X+Z,0),c):c)
             +(e.r*s.r>0.?connected(texelFetch(state,p+X-Z,0),c):c)
             +(w.r*s.r>0.?connected(texelFetch(state,p-X-Z,0),c):c)-4.*c;
 vec4 lap=(4.*axial+corners)/6.;
 vec2 units=vec2(65280.,255.)/precisionScale;
 float height=dot(lap.rg,units);
 return vec2(height,height-dot(lap.ba,units));
}
float rippleStep(float speed,float losses,vec2 curvature,float courant2,float cells){
 // Effective turbulent diffusion in m²/s. Short, steep disturbances lose
 // energy faster than the long wake. Scale by dt / dx² on either grid.
 return (.991-losses)*speed+dot(curvature,vec2(courant2,.0016*dt*cells*cells));
}
${wakeSolve}

void main(){
 ivec2 at=ivec2(gl_FragCoord.xy);
 int width=textureSize(kicks,0).x;
 if(at.x>=width){gl_FragColor=localWater(at-ivec2(width,0),width);return;}
 vec2 localPoint=gl_FragCoord.xy/density;
 vec2 p=localPoint+rippleOrigin;
 vec2 margin=min(localPoint,vec2(32.,14.)-localPoint);
 float border=min(margin.x,margin.y);
 // On the creek the coastal survey is only needed beside a wall.
 // Elsewhere keep its blended depth and reuse the same contact sample.
 float level=0.,column=0.;
 bool reach;
 vec2 drift;
 bool forest=upperColumn(p,level,column,reach,drift);
 if(reach && column<.004){
   gl_FragColor=vec4(0.,0.,column<0.?1.:0.,0.);
   return;
 }
 vec2 wallLoad=vec2(0.);
 if(!forest){
   vec3 uv=shoreUV(p);
   vec4 signal=shoreRead(sea,p,0.);
   level=(signal.r*255.-128.)/312.;
   column=shoreMask(uv)<.001?2.:level-(signal.b*1.12-.66);
   wallLoad=signal.ga;
 }
 ivec2 stone=ivec2(floor((p-surveyOrigin)*density));
 vec2 interval=vec2(-.51);
 if(!reach && all(greaterThanEqual(stone,ivec2(0)))&&all(lessThan(stone,textureSize(survey,0))))
   interval=(texelFetch(survey,stone,0).rg*255.-128.)/254.;
 float hit=step(interval.x,level)*step(level,interval.y);
 if(border<1./density||column<.004||hit>.5){
  gl_FragColor=vec4(0.,0.,hit,hit*smoothstep(.0,.035,interval.y-level));
  return;
 }
 at+=shift;
 if(firstStep||any(lessThan(at,ivec2(1)))||any(greaterThanEqual(at,textureSize(kicks,0)-1))){gl_FragColor=vec4(storeHeight(0.),storeHeight(0.));return;}
 vec4 local=connected(texelFetch(state,at,0),atRest);
 vec4 E=texelFetch(state,at+X,0), W=texelFetch(state,at-X,0);
 vec4 N=texelFetch(state,at+Z,0), S=texelFetch(state,at-Z,0);
 float h=readHeight(local.rg);
 float previous=readHeight(local.ba);
 // Zero normal flux on the scanned wall. A neighboring wet cell
 // contributes to the Laplacian only if it is connected by water.
 vec2 curvature=waveCurvature(at,local,E,W,N,S);
 float front=rock(N)-rock(S), side=rock(E)-rock(W);
 float area=abs(front)+abs(side);
 // The nine-point stencil includes incoming diagonals. Only an exactly
 // stationary, unforced cell with no wall source can skip dispersion.
 // Still write both wet time levels, including newly flooded dry cells.
 if(adaptiveWater && !emit && h==0. && previous==0. && all(equal(curvature,vec2(0.))) && area==0.){
  gl_FragColor=vec4(storeHeight(0.),storeHeight(0.));
  return;
 }
 float shallow=smoothstep(.008,.155,column);
 // 80 cm waves offshore. At 24 texels/m and 60 Hz, Courant <= .448.
 float courant2=courantSquared(column,7.85,density*dt);
 float sponge=smoothstep(.04,1.24,border);
 float losses=(1.-shallow)*.084+(1.-sponge)*.39;
 float velocity=rippleStep(h-previous,losses,curvature,courant2,density);
 // An advancing contact line drives the exposed face. Unforced
 // boundaries just reflect waves arriving from either side.
 // The upper survey already supplies the mean stagnation head.
 if(area>0. && !reach){
  // Sample outside the cells that already turn the current along the wall.
  // Only the incoming normal component can generate stagnation head.
  vec2 inward=normalize(vec2(side,front));
  vec2 approach=(shoreRead(currents,p-.23*inward,0.).rg*255.-128.)/80.;
  float speed=max(.0,dot(approach,inward));
  float exposed=max(max(exposureAt(E),exposureAt(W)),max(exposureAt(N),exposureAt(S)));
  if(forest)wallLoad=shoreRead(sea,p,0.).ga;
  float rise=(wallLoad.y*255.-128.)/252.;
  float load=exposed*smoothstep(.004,.026,column)*smoothstep(.24,.34,speed)*
             smoothstep(${minRise},${fullRise},rise);
  float head=min(min(.048,.54*column),.84*speed*speed/19.62);
  // Damped approach to a bounded height. A steady current must not add
  // another impulse on every tick. The existing wave step spreads the rise.
  float response=.14+.095*wallLoad.x*smoothstep(.035,.36,rise);
  velocity+=load*(response*(head-h)-.31*velocity);
 }
 if(emit){
  // A height impulse with a raised rim has nearly zero volume. Add it
  // to both states so it doesn't leave a spurious permanent current.
  h+=(texelFetch(kicks,at,0).r*255.-128.)*.00032;
 }
 float damping=(.9987-.034*(1.-shallow)-.13*(1.-sponge));
 float next=(h+velocity)*damping;
 next/=1.+4.6*max(0.,abs(next)-.031);
 gl_FragColor=vec4(storeHeight(next),storeHeight(h));
}
`
const gradient =
  common +
  `
uniform float blend;
uniform vec4 wakeRegion;
float surface(vec4 v,float center){
 return v.r==0.?center:mix(readHeight(v.ba),readHeight(v.rg),blend);
}
void main(){
 ivec2 at=ivec2(gl_FragCoord.xy);
 int edge=textureSize(state,0).x-int(wakeRegion.z);
 bool nearField=at.x>=edge;
 if(nearField && at.y>=int(wakeRegion.z)){
   gl_FragColor=texelFetch(state,at,0);
   return;
 }
 float ppm=nearField?wakeRegion.z*.125:density;
 vec4 here=texelFetch(state,at,0);
 if(here.r==0. && (nearField||here.b<.5)){gl_FragColor=vec4(vec3(128./255.),0.);return;}
 // Wet cells always have a one-texel border. A rock on that border
 // must not read outside its own tile when extending the surface.
 if(here.r==0. && (at.x==0||at.x==edge-1||at.y==0||at.y==textureSize(state,0).y-1)){
   gl_FragColor=vec4(vec3(128./255.),0.);
   return;
 }
 vec4 E=texelFetch(state,at+X,0),W=texelFetch(state,at-X,0);
 vec4 N=texelFetch(state,at+Z,0),S=texelFetch(state,at-Z,0);
 float h=surface(here,0.);
 float e=surface(E,h),w=surface(W,h),n=surface(N,h),s=surface(S,h);
 // Continue the positive contact height one sample under the mesh to
 // keep bilinear filtering from pulling the water down at the wall.
 if(here.r==0.){
   h=max(.0,max(max(e,w),max(n,s)));
   gl_FragColor=vec4((128.+vec3(0.,0.,h*1770.))/255.,smoothstep(.001,.016,h));
   return;
 }
 vec2 slope=.5*ppm*vec2(e-w,n-s);
 float focus=max(0.,4.*h-e-w-n-s)*ppm;
 float wall=max(max(rock(E),rock(W)),max(rock(N),rock(S)));
 float foam=wall*smoothstep(.001,.016,h);
 gl_FragColor=vec4((128.+vec3(slope*142.,h*1770.))/255.,max(foam,min(1.,focus*3.4)));
}
`

export const waveletGLSL = wakeSample

export function waveletField(renderer, swash, u, adaptive = false) {
  const { ppm } = swash.rocks,
    w = 32 * ppm,
    h = 14 * ppm
  const wake = new WakeInput(Math.min(160, h / 2))
  const forcing = new T.DataTexture(wake.bytes, wake.n, wake.n)
  forcing.userData.updateRects = new Map()
  const target = () =>
    new T.WebGLRenderTarget(w + wake.n, h, {
      minFilter: T.LinearFilter,
      magFilter: T.LinearFilter,
      depthBuffer: false,
    })
  let src = target(),
    dst = target()
  const resolved = new T.WebGLRenderTarget(w + wake.n, h, { depthBuffer: false })
  u.wavelets.value = resolved.texture
  const kicks = new Uint8Array(w * h).fill(128)
  const plunge = swash.creek?.cascade && plungeRipples(swash.creek, kicks, ppm, w, h)
  let atFalls = false
  const impulses = new T.DataTexture(kicks, w, h, T.RedFormat)
  const upperWake = upperWakeChart()
  const uniforms = {
    upperWake: uniform(upperWake),
    state: uniform(src.texture),
    survey: uniform(swash.rocks.texture),
    surveyOrigin: uniform(new T.Vector2(swash.rocks.left, swash.rocks.south)),
    rippleOrigin: u.rippleOrigin,
    shift: uniform(new T.Vector2()),
    wakeRegion: u.wakeRegion,
    wakeInput: uniform(forcing),
    currents: uniform(swash.currentMap),
    scroll: uniform(new T.Vector2()),
    sea: uniform(swash.contact.forcing),
    poolMap: uniform(swash.atlas),
    kicks: uniform(impulses),
    density: uniform(ppm),
    t: uniform(0),
    creekScale: uniform(1),
    dt: uniform(dt),
    firstStep: uniform(false),
    emit: uniform(false),
    adaptiveWater: uniform(adaptive),
    blend: uniform(1),
  }
  const material = (fragmentShader) =>
    new T.ShaderMaterial({
      uniforms,
      vertexShader: screen,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
    })
  const solve = material(propagate),
    normals = material(gradient)
  const wind = swash.spring?.study?.waves
  wind?.install(normals)
  const mesh = new T.Mesh(new T.PlaneGeometry(2, 2), solve),
    camera = new T.Camera(),
    scene = new T.Scene()
  mesh.frustumCulled = false
  scene.add(mesh)
  let clock = null,
    frameTime = -Infinity,
    firstHit = h,
    endHit = 0,
    lastFirst = h,
    lastEnd = 0
  const stats = {}
  function reset() {
    clock = null
    frameTime = -Infinity
    wake.reset()
    u.rippleOrigin.value.set(-16, -11)
    uniforms.shift.value.set(0, 0)
    u.wakeRegion.value.set(0, 0, wake.n, 0)
    forcing.userData.full = true
    forcing.needsUpdate = true
    kicks.fill(128)
    // The shader uses textureSize(kicks) to locate both wake tiles.
    // Allocate it before the first pressure hit, even on a quiet shore.
    impulses.clearUpdateRanges()
    impulses.needsUpdate = true
    firstHit = lastFirst = h
    endHit = lastEnd = 0
    Object.assign(stats, { steps: 0, drops: 0, impacts: 0 })
  }
  reset()
  function disturb(x, z, power, drop = false) {
    wake.hit(x, z, power, drop)
    const radius = drop ? Math.max(2.5, ppm * 0.134) : ppm * (0.19 + 0.06 * Math.abs(power))
    if (!stamp(x, z, radius, (drop ? 0.0064 : 0.012) * power)) return
    if (drop) stats.drops++
    else stats.impacts++
  }
  function crest(x, z, nx, nz, lift) {
    // Match the contact tile's alongshore spacing on both grids.
    stamp(x, z, ppm * (96 / swash.w), lift, nx, nz)
  }
  function stamp(x, z, radius, gain, nx, nz) {
    const cx = (x - u.rippleOrigin.value.x) * ppm - 0.5,
      cy = (z - u.rippleOrigin.value.y) * ppm - 0.5
    if (cx < 1 || cx >= w - 1 || cy < 1 || cy >= h - 1) return
    const size = Math.ceil(nx === undefined ? radius + 0.5 : radius * 1.5)
    const from = Math.max(1, Math.floor(cy) - size)
    const end = Math.min(h - 1, Math.ceil(cy) + size + 1)
    firstHit = Math.min(firstHit, from)
    endHit = Math.max(endHit, end)
    for (let j = from; j < end; j++) {
      for (let i = Math.max(1, Math.floor(cx) - size); i <= Math.min(w - 2, Math.ceil(cx) + size); i++) {
        const dx = i - cx,
          dz = j - cy
        let delta
        if (nx === undefined) {
          delta = cavity(dx, dz, radius, gain / 0.00032)
        } else {
          // A narrow raised seam with two troughs. The cross-section
          // integrates to zero. Neighbouring segments taper into it.
          const u = ((dx * nx + dz * nz) / (0.19 * ppm)) ** 2
          const v = ((dz * nx - dx * nz) / radius) ** 2
          if (u >= 1 || v >= 1) continue
          delta = Math.round((gain / 0.00032) * (1 - 7 * u) * (1 - u) ** 2 * (1 - v) ** 2)
        }
        const pos = i + j * w
        kicks[pos] = Math.max(1, Math.min(255, kicks[pos] + delta))
      }
    }
    return true
  }
  function pass(time, first, split) {
    if (!first) {
      const { left, top, right, bottom } = wake
      const active = wake.step(time)
      u.wakeRegion.value.set(wake.x / wake.ppm, wake.z / wake.ppm, wake.n, +active)
      uniforms.scroll.value.set(wake.dx, wake.dz)
      if (atFalls) {
        const rows = plunge(time, u.rippleOrigin.value, uniforms.shift.value)
        firstHit = Math.min(firstHit, rows.first)
        endHit = Math.max(endHit, rows.end)
      }
      // Finish earlier readers before either shared texture is replaced.
      if (bottom || wake.bottom || endHit) split?.()
      // Clear the previous footprint and write the new one in a single
      // transfer, including the first empty tick after a disturbance.
      if (bottom || wake.bottom) {
        const x = Math.min(left, wake.left),
          y = Math.min(top, wake.top)
        markAtlas(forcing, x, y, Math.max(right, wake.right) - x, Math.max(bottom, wake.bottom) - y)
      }
    }
    uniforms.state.value = src.texture
    uniforms.t.value = time
    uniforms.creekScale.value = flowFraction(time)
    uniforms.firstStep.value = first
    uniforms.emit.value = endHit > 0 && !first
    if (uniforms.emit.value) {
      // The whole field is sampled on emission. Clear the previous hit
      // on the GPU too, even after quiet ticks or a scrolling grid.
      if (renderer.isAnuaGPU) {
        const start = Math.min(firstHit, lastFirst)
        impulses.addUpdateRange(start * w, (Math.max(endHit, lastEnd) - start) * w)
      }
      impulses.needsUpdate = true
    }
    mesh.material = solve
    renderer.setRenderTarget(dst)
    renderer.render(scene, camera)
    uniforms.shift.value.set(0, 0)
    const tmp = src
    src = dst
    dst = tmp
    if (uniforms.emit.value) {
      kicks.fill(128, firstHit * w, endHit * w)
      lastFirst = firstHit
      lastEnd = endHit
      firstHit = h
      endHit = 0
    }
    if (!first) stats.steps++
  }
  function advance(time, player) {
    if (time === frameTime) return
    if (time < frameTime) reset()
    atFalls = plunge && player && activeCascade(swash.creek.cascade, player)
    wake.follow(player, time)
    // Scroll by whole cells only on solver ticks. The old state is read
    // at its original world coordinates, including across a page crossing.
    if (player && (clock === null || clock + dt <= time + 1e-7)) {
      const origin = u.rippleOrigin.value
      // Anchor only the cove. Inland the entire feeder and plunge pool
      // must stay clear of the absorbing edge from the opposite bank.
      const beach = player.z >= -8 && player.z <= 0.5
      const x = beach && Math.abs(player.x) < 10 ? -16 : Math.round(player.x / 4) * 4 - 16
      const z = beach ? -11 : Math.round(player.z / 2) * 2 - 7
      uniforms.shift.value.set((x - origin.x) * ppm, (z - origin.y) * ppm)
      origin.set(x, z)
    }
    const restore = renderer.getRenderTarget()
    if (clock === null) {
      clock = time - dt
      pass(clock, true)
    }
    frameTime = time
    // Fixed steps with a bounded recovery after a stalled frame.
    clock = Math.max(clock, time - 10 * dt)
    if (renderer.batch && (wind || clock + dt <= time + 1e-7)) renderer.batch(solveFrame)
    else solveFrame()
    renderer.setRenderTarget(restore)
  }
  function solveFrame(split) {
    // Each pass has its own uniforms and reads the last ping-pong target.
    // Display-frame kicks belong to the first tick. The cascade retains
    // its own time-stamped impacts for each intervening solver tick.
    let beforeUpload
    while (clock + dt <= frameTime + 1e-7) {
      clock += dt
      pass(clock, false, beforeUpload)
      beforeUpload = split
    }
    // Only the gradient reads windMap. Encode its 30 Hz producer here,
    // after any wake upload splits and before the texture is sampled.
    wind?.update(frameTime)
    uniforms.state.value = src.texture
    uniforms.blend.value = Math.max(0, Math.min(1, (frameTime - clock) / dt))
    mesh.material = normals
    renderer.setRenderTarget(resolved)
    renderer.render(scene, camera)
  }
  return {
    advance,
    reset,
    disturb,
    crest,
    resolved,
    wake,
    stats,
    get state() {
      return src
    },
    dispose() {
      for (const o of [src, dst, resolved, impulses, forcing, upperWake, mesh.geometry, solve, normals]) o.dispose()
    },
  }
}
