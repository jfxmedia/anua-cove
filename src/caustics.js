import { creekPath, pool, falls } from './jungle-creek.js'
import { islandWaves, fieldWidth } from './island-waves.js'
import { shorePagesGLSL } from './shore-pages.js'
import { supportsTileBatches } from './visibility.js'
import * as T from 'three'
import { waveletGLSL } from './wavelets.js'
import { uniform } from './atmosphere.js'
import { wavesGLSL } from './surf.js'
import { land } from './coast.js'
import { rayGrid, rayTiles } from './ray-grid.js'
import { causticSpectrumGLSL } from './caustic-spectrum.js'

// The same short gravity waves tilt the visible surface and bend the sun.
// The impact terms let a moving ring briefly interrupt the light pattern.
export const facetsGLSL =
  waveletGLSL +
  `
uniform vec4 events[7];
${causticSpectrumGLSL}
vec2 wakeSlope(vec2 delta,float age,float power,out float rings){
 // Even the fastest ring travels only 42.2 cm before handoff. Beyond
 // 1.3 m both envelopes are below 1e-8. Skip the trig on distant water
 // and on the rest of the sunlight grid when a foot hits the surface.
 rings=0.;
 if(dot(delta,delta)>1.69)return vec2(0.);
 float r=length(delta),q=r-1.24*age,tail=r-.83*age;
 // Only keep sub-grid capillary detail at the actual point of entry.
 // The two propagation grids carry the longer, reflected waves.
 power*=.49*(1.-smoothstep(.075,.34,age));
 float shape=exp(-24.01*q*q)*(1.-smoothstep(.03,2.65,age))*power;
 float ripple=exp(-37.21*tail*tail)*(1.-smoothstep(.04,1.74,age))*power;
 rings=(shape*.41+ripple*.14)*(1.-.88*smoothstep(.32,1.19,age));
 // Near-field crown. The propagated field takes over and sees obstacles.
 return (1.-.86*smoothstep(.26,.97,age))*delta/(.001+r)*(sin(32.*q)*shape*.31+sin(56.*tail)*ripple*.103);
}
vec2 lensSlope(vec2 p,vec2 slope,float depth,float tm){
 float s=smoothstep(0.,.38,depth);
 return slope*mix(.42,.94,s)+windSlope(p,tm)*mix(.17,.91,s);
}
`
// The offshore bathymetry saturates at +1 m. For the inland strip
// recover the real bed from its own chart instead of projecting through
// several metres of imaginary water.
const vertex =
  shorePagesGLSL +
  wavesGLSL +
  facetsGLSL +
  `
uniform vec3 sun;
uniform float t;
uniform highp sampler2DArray shoreMap;
uniform vec2 causticCenter;
attribute vec2 bedSlope;
varying vec2 source;
varying float flux;
float rayBed(vec2 p){
 if(inCreekChart(p)){
   vec4 chart=creekCell(p);
   if(chart.r>0.)return creekHeight(chart,p)-(chart.b*3.2-.52);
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
 float arrival;
 vec3 film;
 vec3 wave=waveSample(p,t,arrival,true,film);
 vec4 secondary=rippleAt(p);
 float local=smoothstep(.006,.084,wave.x-bed);
 float column=max(0.,wave.x-bed+secondary.z*local);
 vec2 gradient=seaGradient(p,t);
 vec4 wake=wakeMotion(p);
 float surface=smoothstep(.002,.032,column);
 float churn=clamp(max(secondary.w,wake.z+.66*wake.w)*surface,0.,1.);
 vec2 slope=lensSlope(p-.076*wake.xy,gradient,column,t);
 float creek=channelMix(p);
 if(creek>.0){
   float chop=mix(.48,.13,smoothstep(16.4,17.5,p.y));
   slope=mix(slope,gradient+chop*windSlope(p,t),creek*springAt(p).b*.81);
 }
 slope+=secondary.xy*surface;
 for(int i=0;i<7;i++){
  vec4 e=events[i];float age=t-e.z;
  if(age<.0||age>.34)continue;
  float ring;
  slope+=wakeSlope(p-e.xy,age,e.w,ring);
 }
 vec3 n=normalize(vec3(-slope.x,1.,-slope.y));
 vec3 ray=refract(-sun,n,1./1.333);
 // Intersection with the local tangent plane of the surveyed seabed.
 float path=column/max(.36,-ray.y+dot(ray.xz,tilt));
 vec2 hit=p+ray.xz*path;
 vec3 st=shoreUV(p);
 // Sand resolves the moving foam at much finer resolution than this
 // grid. Hand off gradually, retaining clear-water refraction and wakes.
 float resolved=film.z*(1.-smoothstep(.14,.42,column));
 float foam=film.x;
 if(film.z<1.)foam=mix(shoreRead(shoreMap,p,0.).g*shoreMask(st),film.x,film.z);
 float broken=max(breakerStrength(wave,column,bed),film.y);
 float cover=max(foam,broken)*(1.-resolved);
 float facing=clamp(dot(n,sun)/max(.20,sun.y),0.,1.35);
 flux=facing*(1.-.76*max(cover,.79*churn))*(1.-.12*min(1.,path));
 source=p;
 gl_Position=vec4((hit-causticCenter+vec2(0.,1.))/vec2(16.,20.),0.,1.);
}`
const fragment = `
varying vec2 source;
varying float flux;
uniform float pixelsPerMetre;
void main(){
 vec2 x=dFdx(source)*pixelsPerMetre,y=dFdy(source)*pixelsPerMetre;
 // Inverse Jacobian of the ray mapping, including focus, shear and folds.
 float density=abs(x.x*y.y-x.y*y.x);
 gl_FragColor=vec4(min(5.8,density)*flux/6.,0.,0.,1.);
}`
export const receiveGLSL = `
uniform sampler2D causticMap;
uniform vec2 causticCenter;
uniform float causticQuality,causticBias;
float solarFocus(vec3 p,float d,float facing){
 if(causticQuality<.5||d<=.003||facing<=.001)return 1.;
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
 float spread=.18+.94*smoothstep(.35,2.75,d);
 float lod=clamp(log2(max(1.,length(p-cameraPosition)*.21))+spread,0.,3.5);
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

export function causticProjector(u) {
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
    mirror = receiverView()
  let full, sunY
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
        (full || eye.intersects(tile.box, tile.reach) || mirror.intersects(tile.box, tile.reach))
      )
    },
  }
  function render(renderer, visibility, player, projectorWidth = 1280, stagger = false, reserve = null) {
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
    // Submerged volume lighting samples along refracted eye rays.
    full = u.eyeDepth.value >= -0.028 || !visibility
    // Round down so the bound stays conservative between light updates.
    sunY = Math.floor(u.sun.value.y * 128) / 128
    if (!full) {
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
