import { creekPath, pool, falls } from './jungle-creek.js'
import { islandWaves, fieldWidth } from './island-waves.js'
import { shorePagesGLSL } from './shore-pages.js'
import { supportsTileBatches } from './visibility.js'
import * as T from 'three'
import { waveletGLSL } from './wavelets.js'
import { uniform } from './atmosphere.js'
import { projectorWavesGLSL } from './surf.js'
import { land } from './coast.js'
import { rayGrid, rayTiles } from './ray-grid.js'
import { shaftDepth, shaftRange } from './immersion.js'
import { effectScales } from './resolution.js'
import { causticSpectrumGLSL, rippleLensGLSL } from './caustic-spectrum.js'

export const shoalLensGLSL = `
// The component running down a free-surface gradient gains kinetic
// energy. A cross-current, a level pool and a dry lip give zero.
float surgeFace(vec2 velocity,vec2 grade,float column,float solved){
 float pressureRun=max(0.,-dot(velocity,grade));
 return solved*smoothstep(.009,.098,pressureRun)*
        smoothstep(.012,.079,column)*(1.-smoothstep(.42,.95,column));
}
// The wind lens attenuates short waves on a shallow bed. Restore the
// resolved face of a bore in both views of the interface (sun and eye).
// Avoid the artificial slope down to a dry cell at the last few mm.
vec2 shoalLens(vec2 lens,vec2 grade,float column,float solved){
 float face=solved*smoothstep(.012,.079,column)*smoothstep(.0016,.036,dot(grade,grade));
 return mix(lens,grade,.87*face);
}
`

// The same short gravity waves tilt the visible surface and bend the sun.
// The two solved ripple fields carry disturbances across both passes.
export const facetsGLSL =
  waveletGLSL +
  `
uniform vec4 events[7];
${causticSpectrumGLSL}
${rippleLensGLSL}
vec2 lensSlope(vec2 wind,vec2 slope,float depth){
 float s=smoothstep(0.,.38,depth);
 return slope*mix(.42,.94,s)+wind*mix(.17,.91,s);
}
${shoalLensGLSL}
`
export const solarFluxGLSL = `
float solarFlux(vec3 n,vec3 light,float cover,float churn,float path){
 // Sources span horizontal area. Project sunlight onto the tilted
 // facet and allow for glancing rays reflected back into the air.
 float cosI=max(0.,dot(n,light));
 float facing=clamp(cosI/max(.12,n.y*max(.20,light.y)),0.,1.65);
 float graze=1.-min(1.,cosI);
 facing*=1.-graze*graze*graze*graze*graze;
 return facing*(1.-.76*max(cover,.79*churn))*(1.-.12*min(1.,path));
}
`
// The lower pool's blue chart channel is the surveyed column below
// still water. Keep its floor fixed as the strike and wake pass above.
// Fade out before the winding outlet and the separate upper shelf.
export const poolBedGLSL = `
float poolDatum(vec2 p){
 vec2 q=(p-vec2(${pool.x},${pool.z}.))/vec2(${pool.rx},${pool.rz});
 float basin=1.-smoothstep(1.,1.32,dot(q,q));
 return basin*smoothstep(19.7,20.9,p.y)*(1.-smoothstep(${falls.x}-.2,${falls.x},p.x));
}
float poolBed(float column){
 return ${falls.y}-(3.2*column-.52);
}
`

// The atlas records the convergence of rays on the bed. Continue the
// mean transmitted ray from an elevated receiver down to that plane.
// This preserves the resolved folds without painting a vertical strip
// up every side of a stone. The horizontal irradiance of a flat surface
// is unchanged when the beam bends toward the vertical.
export const poolReceiverGLSL = `
vec3 poolLightDir(vec3 light){
 return -refract(-light,vec3(0.,1.,0.),1./1.333);
}
vec2 poolRayOffset(vec3 toward,float height){
 return -toward.xz*(max(0.,height)/toward.y);
}
float poolIncidence(vec3 n,vec3 toward,float sunY){
 return max(0.,dot(n,toward))*max(0.,sunY)/toward.y;
}
`
// The offshore bathymetry saturates at +1 m. For the inland strip
// recover the real bed from its own chart instead of projecting through
// several metres of imaginary water.
const vertex =
  shorePagesGLSL +
  projectorWavesGLSL +
  facetsGLSL +
  solarFluxGLSL +
  poolBedGLSL +
  `
uniform vec3 sun;
uniform float t;
uniform highp sampler2DArray shoreMap;
uniform vec2 causticCenter;
attribute vec2 bedSlope;
varying vec2 source;
varying float flux;
varying vec2 ripplePoint;
varying vec3 fineTravel;
float rayBed(vec2 p){
 if(inCreekChart(p)){
   vec4 chart=creekCell(p);
   if(chart.r>0.){
     float bed=creekHeight(chart,p)-(chart.b*3.2-.52);
     // The survey column is relative to the undisturbed spring level.
     float run=p.x-${falls.x};
     if(run>=0. && run<.64 && abs(p.y-${falls.z}.)<1.)bed-=brinkLift(run);
     return mix(bed,poolBed(chart.b),poolDatum(p));
   }
 }
 return islandPath(p).a*7.-6.;
}
void main(){
 vec2 p=position.xz+causticCenter;
 float bed=position.y;
 vec2 tilt=bedSlope;
 if(any(notEqual(causticCenter,vec2(0.)))){
   vec2 dx=vec2(1./3.,0.);
   bed=rayBed(p);
   tilt=(vec2(rayBed(p+dx),rayBed(p+dx.yx))-vec2(rayBed(p-dx),rayBed(p-dx.yx)))*1.5;
 }
 float creek,salinity;
 vec3 film;
 vec3 wave=projectorWave(p,t,true,film,creek,salinity);
 vec4 secondary=rippleAt(p);
 float local=smoothstep(.006,.084,wave.x-bed);
 float column=max(0.,wave.x-bed+secondary.z*local);
 vec2 gradient=projectorGradient(p,t);
 vec4 wake=wakeMotion(p);
 float surface=smoothstep(.002,.032,column);
 float churn=clamp(max(secondary.w,wake.z+.66*wake.w)*surface,0.,1.);
 vec2 windPoint=windPointAt(p,wake.xy);
 vec2 wind=windSlope(windPoint,t,ripplePoint);
 vec2 slope=shoalLens(lensSlope(wind,gradient,column),gradient,column,film.z);
 if(creek>.0){
   float chop=mix(.48,.13,smoothstep(16.4,17.5,p.y));
   // A resting wake has identical coordinates in both light fields.
   // Keep the exact two slopes when a current has displaced the pattern.
   vec2 unused;
   vec2 creekWind=all(equal(floatBitsToUint(windPoint),floatBitsToUint(p)))?wind:windSlope(p,t,unused);
   slope=mix(slope,gradient+chop*creekWind,creek*salinity*.81);
 }
 slope+=secondary.xy*surface;
 vec3 n=normalize(vec3(-slope.x,1.,-slope.y));
 vec3 ray=refract(-sun,n,1./1.333);
 // Intersection with the local tangent plane of the surveyed seabed.
 float path=column/max(.36,-ray.y+dot(ray.xz,tilt));
 vec2 hit=p+ray.xz*path;
 vec3 st=shoreUV(p);
 // Sand resolves the moving foam at much finer resolution than this
 // grid. Hand off gradually, retaining clear-water refraction and wakes.
 float resolved=sandy(p)?film.z*(1.-smoothstep(.14,.42,column)):0.;
 float foam=film.x;
 // The atlas contribution already includes its join weight.
 if(film.z<1.)foam+=shoreRead(shoreMap,p,0.).g*shoreMask(st)*(1.-film.z);
 float broken=max(breakerStrength(wave,column,bed),film.y);
 float air=max(foam,broken);
 float cover=air*(1.-resolved);
 flux=solarFlux(n,sun,cover,churn,path);
 // Even where the finer sand pass owns the shadow, air disperses light.
 float strength=rippleStrength(column,max(air,churn),seaWind.x,creek);
 fineTravel=rippleTravel(n,sun,ray,path,strength);
 source=p;
 gl_Position=vec4((hit-causticCenter+vec2(0.,1.))/vec2(16.,20.),0.,1.);
}`
const fragment = `
${rippleLensGLSL}
varying vec2 source;
varying float flux;
varying vec2 ripplePoint;
varying vec3 fineTravel;
uniform float pixelsPerMetre,t;
void main(){
 vec2 x=dFdx(source)*pixelsPerMetre,y=dFdy(source)*pixelsPerMetre;
 vec2 dx=dFdx(ripplePoint),dy=dFdy(ripplePoint);
 // Inverse Jacobian of the ray mapping, including focus, shear and folds.
 float density=abs(x.x*y.y-x.y*y.x);
 if(fineTravel.x>0.)density*=rippleFocus(ripplePoint,t,rippleWeights(dx,dy),fineTravel);
 gl_FragColor=vec4(min(5.8,density)*flux/6.,0.,0.,1.);
}`
export const receiveGLSL = `
uniform sampler2D causticMap;
uniform vec2 causticCenter;
uniform float causticQuality,causticBias;
float solarFocus(vec3 p,float d,float facing){
 if(causticQuality<.5||d<=.003||facing<=.001)return 1.;
 // Beyond the waterfall shelf the projector only knows the marine
 // bathymetry. The upper water pass focuses sunlight at its own bed.
 if(p.x>17.1 && p.z>19. && p.y>1.5)return 1.;
 vec2 uv=(p.xz-causticCenter+vec2(16.,21.))/vec2(32.,40.);
 vec2 edge=min(uv,1.-uv)*vec2(32.,40.);
 // Let disturbed water defocus the sun in a centimetre-deep sheet.
 // Ease in with depth to avoid tracing the waterline on the dry bank.
 float focus=.58*smoothstep(.003,.052,d)+.42*smoothstep(.052,.29,d);
 float amount=focus*(1.-smoothstep(2.2,5.5,d))*smoothstep(.10,.43,sun.y);
 amount*=smoothstep(.06,1.7,min(edge.x,edge.y));
 if(amount==0.)return 1.;
 // Broaden the footprint with optical path and viewing distance.
 // Roll off peak brightness across overlapping, unresolved ray folds.
 float range=length(p-cameraPosition);
 float spread=mix(-.12,.18,smoothstep(1.5,5.,range))+.94*smoothstep(.35,2.75,d);
 float lod=clamp(log2(max(1.,range*.21))+spread,0.,3.5);
 float radiance=textureLod(causticMap,uv,lod+.32+causticBias).r*6.;
 float excess=max(.0,radiance-1.);
 return mix(1.,max(.24,radiance-.29*excess*excess/(.59+excess)),amount*.83);
}`

// Conservative bound for the same bilinear bathymetry used by the
// projector. Only revisit it when the player crosses a 4 m tile boundary.
function minimumBed(box) {
  const map = islandWaves()
  const x0 = Math.floor((box.min.x + 64) * 3 - 0.5),
    x1 = Math.ceil((box.max.x + 64) * 3 - 0.5)
  const z0 = Math.floor((box.min.z + 44) * 3 - 0.5),
    z1 = Math.ceil((box.max.z + 44) * 3 - 0.5)
  if (x0 < 0 || z0 < 0 || x1 >= fieldWidth || z1 >= fieldWidth) return -6
  let least = 255
  for (let j = z0; j <= z1; j++)
    for (let i = x0; i <= x1; i++) least = Math.min(least, map[4 * (i + j * fieldWidth) + 3])
  return (least * 7) / 255 - 6
}

// Only reuse a completed, world-anchored projection on fast frames.
// The 72 cm tile margin covers sub-centimetre motion. A turn, dive,
// mirror refresh with missing coverage, impact or time jump forces work.
export function projectorHistory() {
  let last = -Infinity,
    width,
    x,
    z,
    mirror,
    originX,
    originZ,
    launch,
    quality
  const previous = new T.Frustum(),
    reflected = new T.Frustum(),
    sun = new T.Vector3()
  const steady = (plane, old) => (
    plane.normal.distanceToSquared(old.normal) < 1e-8 &&
    Math.abs(plane.constant - old.constant) < 0.012
  )
  const steadyEye = (plane, i) => steady(plane, previous.planes[i])
  const steadyMirror = (plane, i) => steady(plane, reflected.planes[i])
  return {
    invalidate() {
      last = -Infinity
    },
    reuse(u, view, pixels, stagger = false, reserve = null) {
      const t = u.t.value,
        center = u.causticCenter.value,
        origin = u.surfOrigin?.value,
        wave = u.bigWave?.value.x
      if (!view || u.eyeDepth.value >= -0.028) {
        last = -Infinity
        return false
      }
      if (
        t > last &&
        // On eligible frames the reduced presets may carry
        // the projection across one 30 Hz interval at a steady lens.
        t - last < (stagger ? 0.034 : 0.019) &&
        pixels === width &&
        u.causticQuality.value === quality &&
        center.x === x &&
        center.y === z &&
        origin?.x === originX && origin?.y === originZ && wave === launch &&
        (!view.mirror || (mirror && view.mirror.planes.every(steadyMirror))) &&
        sun.distanceToSquared(u.sun.value) < 1e-9 &&
        view.eye.planes.every(steadyEye) &&
        !u.events.value.some((e) => e.z <= t && t - e.z < 0.34)
      )
        return true
      last = t
      x = center.x
      z = center.y
      quality = u.causticQuality.value
      width = pixels
      originX = origin?.x
      originZ = origin?.y
      launch = wave
      // Reserve reflected receivers only on a redraw we already owe.
      // A cached projection needs to cover just the lenses drawn this frame.
      const coverage = view.mirror ?? reserve
      mirror = !!coverage
      if (coverage) reflected.copy(coverage)
      previous.copy(view.eye)
      sun.copy(u.sun.value)
      return false
    },
  }
}

// With air-to-water refraction the extra normal term always points
// downwards, so -ray.y >= sun.y / 1.333 for every upward-facing facet.
// A tilted bed can reduce the intersection denominator by at most
// |ray.xz| * |tilt|. Fall back to the shader clamp for uncharted slopes.
export function rayReach(sunY, tilt = Infinity) {
  const down = Math.max(0, sunY) / 1.333
  const horizontal = Math.sqrt(1 - down * down)
  return horizontal / Math.max(0.36, down - horizontal * tilt)
}

// Project the horizontal ray disc onto each frustum plane. Expanding
// X and Z independently also keeps the unreachable diagonal corners.
export function receiverView() {
  const horizontal = new Float64Array(6)
  let planes
  return {
    set(frustum) {
      planes = frustum?.planes
      if (!planes) return
      for (let i = 0; i < 6; i++) {
        const n = planes[i].normal
        horizontal[i] = Math.sqrt(n.x * n.x + n.z * n.z)
      }
    },
    intersects(box, reach) {
      if (!planes) return false
      const { min, max } = box
      for (let i = 0; i < 6; i++) {
        const { normal: n, constant } = planes[i]
        const farthest =
          constant +
          n.x * (n.x > 0 ? max.x : min.x) +
          n.y * (n.y > 0 ? max.y : min.y) +
          n.z * (n.z > 0 ? max.z : min.z)
        if (farthest < -reach * horizontal[i]) return false
      }
      return true
    },
  }
}

// In open water submergedScene samples a sight ray up to shaftRange,
// shifting each sample horizontally along the refracted sun. Substitute
// point.xz = focus - slope * max(0, y + shaftDepth) in each eye plane.
// The vertical term is piecewise linear: its maximum is at an endpoint
// or the bend. The result bounds all shaft samples on the projector, even
// those outside the ordinary bed frustum. Keep the near-eye segment too.
export function shaftFootprint(out, eye, eyeY, sun) {
  const lo = eyeY - shaftRange, hi = eyeY + shaftRange
  const down = Math.sqrt(1.333 ** 2 - sun.x ** 2 - sun.z ** 2)
  for (let i = 0; i < 6; i++) {
    const { normal: n, constant } = eye.planes[i]
    const shift = (n.x * sun.x + n.z * sun.z) / down
    let support = Math.max(n.y * lo + shift * Math.max(0, lo + shaftDepth),
      n.y * hi + shift * Math.max(0, hi + shaftDepth))
    if (lo < -shaftDepth && hi > -shaftDepth) support = Math.max(support, -n.y * shaftDepth)
    // 10 cm covers the 3.5 cm near clip and reconstruction roundoff.
    out.planes[i].setComponents(n.x, 0, n.z, constant + support + .1)
  }
  return out
}

export function causticProjector(u, lens = null) {
  const history = projectorHistory()
  const target = new T.WebGLRenderTarget(1, 1, {
    format: T.RedFormat,
    depthBuffer: false,
    minFilter: T.LinearMipmapLinearFilter,
    magFilter: T.LinearFilter,
    generateMipmaps: true,
  })
  // solarFocus reaches 3.5 + .32. The underwater volume reads level 2.
  target.texture.userData.maxSampleLod = 3.5 + 0.32
  const density = uniform(0)
  const shader = new T.ShaderMaterial({
    uniforms: { ...u, pixelsPerMetre: density },
    vertexShader: vertex,
    fragmentShader: fragment,
    side: T.DoubleSide,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    forceSinglePass: true,
    blending: T.CustomBlending,
    blendEquation: T.AddEquation,
    blendSrc: T.OneFactor,
    blendDst: T.OneFactor,
  })
  const scene = new T.Scene(),
    camera = new T.Camera()
  let tiles,
    grid = null,
    passes = 0
  const center = u.causticCenter.value
  const eye = receiverView(),
    mirror = receiverView(),
    shafts = receiverView(),
    footprint = new T.Frustum()
  let full, volume, sunY
  const bounds = {
    intersectsBox: (tile) => {
      const moved = tile.cx !== center.x || tile.cz !== center.y
      if (moved || tile.sunY !== sunY) {
        tile.sunY = sunY
        const b = tile.box.copy(tile).translate(tile.offset.set(center.x, 0, center.y))
        const home = !center.x && !center.y
        if (moved) {
          tile.cx = center.x
          tile.cz = center.y
          // Only retest the reach when the projector changes tiles.
          const near = (x,z,r) => x+r>b.min.x && x-r<b.max.x && z+r>b.min.z && z-r<b.max.z
          tile.creek = b.max.z>16 && b.min.z<28 && b.max.x>4 && b.min.x<21 &&
            (near(pool.x,pool.z,7.6) || creekPath.some(p => near(p.x,p.z,p.width+.55)))
          const bottom = home ? b.min.y : minimumBed(b)
          tile.dry = !tile.creek && (bottom > 0.72 || (home && b.min.z > 4 && (b.max.x < 1.7 || b.min.x > 12.9)))
          tile.column = Math.max(tile.creek ? 2.8 : 0, 1.1 - bottom)
        }
        tile.reach = tile.column * rayReach(sunY, home ? tile.tilt : Infinity)
        // The mip filter still has a square footprint, independent of ray travel.
        b.min.y = -6.7
        b.max.y = tile.creek ? falls.y + falls.drop + .4 : 1.1
        b.min.x -= 0.72
        b.max.x += 0.72
        b.min.z -= 0.72
        b.max.z += 0.72
      }
      return (
        !tile.dry &&
        (full || eye.intersects(tile.box, tile.reach) || mirror.intersects(tile.box, tile.reach) ||
          (volume && shafts.intersects(tile.box, tile.reach)))
      )
    },
  }
  function render(renderer, visibility, player, projectorWidth = effectScales.full.caustics, stagger = false, reserve = null) {
    const x = player?.x || 0,
      z = player?.z || 0
    if (Math.abs(x) < 10 && z >= -13 && z < 15) center.set(0, 0)
    else center.set(Math.round(x / 4) * 4, Math.round(z / 4) * 4)

    const quality = u.causticQuality.value
    // Below solarFocus's fade only submergedScene can see the map.
    // Keep the full projection through its waterline transition.
    if (!quality || (u.sun.value.y <= 0.1 && u.eyeDepth.value < -0.028)) {
      history.invalidate()
      u.causticMap.value = null
      return
    }
    const width = quality === 2 ? projectorWidth : 640
    if (history.reuse(u, visibility, width, stagger, reserve)) return
    if (target.width !== width) {
      if (grid) {
        scene.remove(grid)
        tiles.dispose(grid.geometry)
        grid.geometry.dispose()
      }
      grid = new T.Mesh(rayGrid(width / 2, land), shader)
      // An oblique refracted ray can land in a different tile. Bound
      // its full travel at the shader denominator limit plus the coarsest
      // sampled mip footprint. Keep deep receivers through the full fade.
      tiles = rayTiles(
        grid.geometry,
        width / 2,
        (b, indices, start, count) => {
          // Only the home grid uses these surveyed vertex slopes. Away
          // from home the shader samples the moving bathymetry instead.
          const slopes = grid.geometry.attributes.bedSlope
          let maxSquared = 0
          for (let i = start; i < start + count; i++) {
            const index = indices[i]
            maxSquared = Math.max(maxSquared, slopes.getX(index) ** 2 + slopes.getY(index) ** 2)
          }
          b.tilt = Math.sqrt(maxSquared)
          b.box = new T.Box3()
          b.offset = new T.Vector3()
          return b
        },
        supportsTileBatches(renderer) ? grid : null,
      )
      grid.frustumCulled = false
      scene.add(grid)
      density.value = width / 32
      target.setSize(width, width * 1.25)
    }
    // A grid centred at z <= -4 ends at z <= 15, before the raised
    // creek chart. Keep full coverage at the pool and on mixed grids.
    const submerged = u.eyeDepth.value >= -0.028
    volume = submerged && center.y <= -4 && lens?.isPerspectiveCamera && lens.position.z <= 0
    full = !visibility || (submerged && !volume)
    // Round down so the bound stays conservative between light updates.
    sunY = Math.floor(u.sun.value.y * 128) / 128
    if (!full) {
      if (volume) shafts.set(shaftFootprint(footprint, visibility.eye, lens.position.y, u.sun.value))
      eye.set(visibility.eye)
      mirror.set(visibility.mirror ?? reserve)
    }
    tiles.select(bounds)
    renderer.setRenderTarget(target)
    renderer.render(scene, camera)
    u.causticMap.value = target.texture
    passes++
  }
  return {
    render,
    target,
    invalidate: history.invalidate,
    get passes() {
      return passes
    },
    dispose() {
      tiles?.dispose(grid.geometry)
      grid?.geometry.dispose()
      shader.dispose()
      target.dispose()
    },
  }
}
