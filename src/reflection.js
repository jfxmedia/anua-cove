import { stageDrop } from './upper-grade.js'
import { course } from './upper-course.js'
import { creekAt, falls } from './jungle-creek.js'
import * as T from 'three'
import { channelWeight, ease, head, hollow } from './spring-layout.js'
import { islandLayout } from './probe-layout.js'

// Use one planar view. Keep its elevation quiet during individual waves
// and when orbiting. On the banks, blend gradually back to the sea plane.
export function mirrorHeight(x, z, look, supply = 1) {
  const weight = channelWeight(x, z)
  if (z <= -2) return 0
  const base = weight ? head(z) * weight * (1 - ease(1.15, 3.1, Math.abs(hollow(x, z)))) : 0
  const inland = z > 16.4 && creekAt(x, z)
  if (!inland) return base
  const stage = inland.s == null ? inland.level : inland.level - stageDrop(inland.level, supply)
  // The upper bed can be 22 m above the sea. Dropping the mirror even
  // a small fraction of that on a nearby bank loses the entire stream.
  if (inland.s != null && x > 20 && z > 19) {
    const near = ease(20, 23, x)
    let plane = stage
    if (look && inland.bank < 2.8) {
      // Follow the reach in front of the eye on sloping riffles.
      // Fade the correction before looking across or beyond a bank.
      const distance = 2.4 / Math.max(.72, 1 - .68 * look.y)
      const ahead = creekAt(x + distance * look.x, z + distance * look.z)
      if (ahead?.s != null) {
        const bias = (1 - ease(.05, .85, ahead.bank)) * (1 - ease(1.7, 2.8, inland.bank))
        const next = ahead.level - stageDrop(ahead.level, supply)
        plane += near * bias * .35 * Math.tanh((next - plane) / .48)
      }
    }
    return plane * (1 - ease(.65 + 1.95 * near, 3.9 + 1.05 * near, inland.bank))
  }
  const surface = stage * (1 - ease(.65, 3.9, inland.bank))
  return base + (surface - base) * ease(16.4, 17.5, z)
}

// Both the visibility query and the actual render must use the reflected lens,
// not the main lens (or a screen-space estimate of the visible water).
export function reflectedLens() {
  const eye = new T.Vector3(), dir = new T.Vector3()
  return (source, target, height) => {
    eye.copy(source.position)
    eye.y = 2 * height - eye.y
    source.getWorldDirection(dir)
    dir.y *= -1
    target.position.copy(eye)
    target.up.set(0, -1, 0)
    target.lookAt(dir.add(eye))
    target.projectionMatrix.copy(source.projectionMatrix)
    target.projectionMatrixInverse.copy(source.projectionMatrixInverse)
    target.updateMatrixWorld()
  }
}

// Preserve the moving actor override for both cached pixels that need
// erasing and the current hull/rope entering the proposed mirror view.
export const boatNeedsMirror = (near, reducedPhone, wasVisible, isVisible) =>
  near && (!reducedPhone || wasVisible || isVisible)

// At phone frame rates a full shore step and a fresh mirror often fall
// on the same frame. Reproject on those busy frames. Prefer a quiet
// frame for the next draw. After a missed frame at a stationary lens, allow
// two 25 Hz intervals so a long update needn't trigger another double draw.
export function refreshMirror(
  adaptive,
  shoreStep,
  age,
  distanceSq,
  rotationDelta,
  actor,
  detail = 2,
  stagger = false,
  phoneReuse = false,
) {
  if (age < 0 || distanceSq > 0.49 || rotationDelta > 0.001) return true
  if (detail === 1) return age > 0.064
  if (age <= 0.022) return false
  // A 30 Hz phone can be on a quiet frame every time the 22 ms clock
  // expires. Reproject small lens moves between shore updates too. The
  // displacement is measured from the last draw, so it cannot accumulate.
  if (
    adaptive && phoneReuse && !actor &&
    age <= 0.039 && distanceSq <= 0.1 ** 2 && rotationDelta <= 0.00008
  ) return false
  // 15 cm and about 2 degrees of camera rotation. Moving actors and
  // thrown stones need their fresh reflection even with a still camera.
  const still = stagger && distanceSq < 0.01 ** 2 && rotationDelta < 1e-8
  return (
    !adaptive ||
    !shoreStep ||
    actor ||
    age > (still ? 0.08 : 0.055) ||
    distanceSq > 0.15 ** 2 ||
    rotationDelta > 0.00015
  )
}

// Only the broad shelter and the horizontal direction of openings are
// needed outside the mirror. Use the same metre probes as wet ground,
// sampled once per vertex on both the base grid and the refined shore.
const { origin, pitch, nx, nz, ny } = islandLayout
// Keep local names distinct from mesh attributes. A local 'uv' would
// make the WebGPU port bind an unused input on every spray and foam draw.
export const waterShelterGLSL = `
uniform highp sampler3D islandSky;
vec3 waterShelter(vec3 p){
 vec3 at=(p.xzy+vec3(0.,0.,.17)-vec3(${origin.join(',')}))/${pitch.toFixed(1)};
 vec3 skyCoord=(at+.5)/vec3(${nx}.,${nz}.,${ny}.);
 vec2 edge=abs(2.*skyCoord.xy-1.);
 float support=1.-smoothstep(.87,1.,max(edge.x,edge.y));
 if(support<=0.)return vec3(0.);
 vec3 sky=textureLod(islandSky,skyCoord,0.).rgb;
 // Complement of the wet film's directional sky access. Fade out
 // in open water where the missing rays already have a sky horizon.
 float enclosed=1.-smoothstep(.32,.68,sky.r);
 return support*enclosed*vec3(.94*(1.-sky.r),vec2(128./255.)-sky.gb);
}
`

export const reflectionGLSL = `
uniform float mirrorConfidence;
// The mirror's otherwise unused alpha stores z / (z + 8). Sky has a=1.
// Start at the actual surface and project the reflected world ray in
// the same camera that rendered the cached mirror. A near rock moves
// less than a distant treetop. Smooth depth across thin leaf silhouettes.
// The resolved single mirror cannot establish a perturbed-ray hit at
// an occlusion boundary. Its filtered origin is still the reflection
// from the resting plane. In the shallow handheld film, fade toward that
// valid origin when the estimated hit has incompatible encoded depth.
// Reuse both RGBA reads; preserve the ray path in consistent water, and
// return confidence separately so each surface can fill the mirror border.
vec4 coastReflection(sampler2D source,mat4 vp,vec3 p,vec3 ray,float lod,float guard){
 vec4 start=vp*vec4(p,1.);
 vec4 dir=vp*vec4(ray,0.);
 vec2 origin=.5+.5*start.xy/max(.01,start.w);
 vec4 originSample=textureLod(source,clamp(origin,.002,.998),1.65);
 float a=originSample.a;
 float sceneZ=8.*a/max(.03,1.-a);
 float travel=clamp((sceneZ-start.w)/max(.33,dir.w),.035,24.);
 vec4 hit=start+dir*travel;
 vec2 uv=.5+.5*hit.xy/max(.01,hit.w);
 float edge=max(abs(uv.x-.5),abs(uv.y-.5));
 float valid=(1.-smoothstep(.498,.55,edge))*smoothstep(.01,.17,hit.w);
 if(valid<=0.)return vec4(0.);
 float blur=2.4*smoothstep(.487,.536,edge);
 vec4 hitSample=textureLod(source,clamp(uv,.002,.998),max(lod,blur));
 vec3 rgb=readLight(hitSample.rgb);
 if(guard>0.){
   float originEdge=max(abs(origin.x-.5),abs(origin.y-.5));
   float originValid=(1.-smoothstep(.498,.55,originEdge))*smoothstep(.01,.17,start.w);
   // Depth is eye distance / (eye distance + 8); this continuous
   // confidence ramp rejects a large near/far mismatch, not fine waves.
   float uncertain=smoothstep(.02,.12,abs(hitSample.a-a));
   rgb=mix(rgb,readLight(originSample.rgb),guard*uncertain*originValid);
 }
 return vec4(rgb,valid*mirrorConfidence);
}

// Air to water. Share the transmitted cosine between Snell and both
// polarisations of the Fresnel term (there is no critical angle here).
float waterFresnel(float c,out float ct){
 const float ior=1.333;
 ct=sqrt(1.-(1.-c*c)/(ior*ior));
 vec2 i=vec2(c,c*ior),j=vec2(ior*ct,ct);
 vec2 f=(i-j)/(i+j);
 return .5*dot(f,f);
}
`

// A negative depth test belongs to one lens and one short interval only.
// Wind can uncover distant water even with a motionless camera.
export function mirrorVisibility(create) {
  let probe,
    next = -Infinity,
    until = -Infinity,
    generation = 0
  let pose
  // The depth hint only rules out receivers below 1.5 m. Do not use it
  // if an elevated reach could be in view, including from the ridge.
  const upper = new T.Box3(
    new T.Vector3(falls.x - 1, 1.45, falls.z - 2),
    new T.Vector3(falls.x + 2, falls.y + falls.drop + .5, falls.z + 2),
  )
  const valley = []
  for (let i = 0; i < course.length; i += 80) {
    const box = new T.Box3()
    for (const p of course.slice(i, i + 81)) {
      box.expandByPoint(new T.Vector3(p.x, p.level, p.z))
    }
    valley.push(box.expandByVector(new T.Vector3(1.5, .18, 1.5)))
  }
  const frustum = new T.Frustum(), matrix = new T.Matrix4()
  function aboveCreek(camera, height) {
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    frustum.setFromProjectionMatrix(matrix)
    return frustum.intersectsBox(upper) || valley.some(box =>
      (height == null || (height >= box.min.y - .52 && height <= box.max.y + .52)) && frustum.intersectsBox(box))
  }
  // A second scan can still be in flight while the first hint is valid.
  // Keep that hint tied to the lens that actually produced it.
  const accepted = { p: new T.Vector3(), q: new T.Quaternion() }
  function moved(camera, lens) {
    return (
      camera.zoom !== lens.zoom ||
      camera.position.distanceToSquared(lens.p) > 0.0025 ||
      1 - Math.abs(camera.quaternion.dot(lens.q)) > 0.00002
    )
  }
  function reset() {
    generation++
    next = until = -Infinity
    pose = null
  }
  function remember(camera, time) {
    pose ??= { p: new T.Vector3(), q: new T.Quaternion() }
    pose.p.copy(camera.position)
    pose.q.copy(camera.quaternion)
    pose.zoom = camera.zoom
    pose.time = time
  }
  return {
    reset,
    hidden(camera, time, enabled, height) {
      if (!enabled || camera.position.y < 2.6 || !create || (pose && aboveCreek(camera, height))) {
        if (pose) reset()
        return false
      }
      if (pose && time < pose.time) reset()
      if (pose && (moved(camera, pose) || (time < until && moved(camera, accepted)))) {
        // Invalidate immediately. While walking or turning, wait for a
        // stable view before spending another full depth scan on a hint.
        generation++
        until = -Infinity
        next = time + 0.045
        remember(camera, time)
      }
      return time < until
    },
    sample(camera, time, depth, inverse, height) {
      if (!create || camera.position.y < 2.6 || time < next || aboveCreek(camera, height)) return
      probe ??= create()
      // A busy asynchronous probe has not accepted a new lens or job.
      // Leave the real in-flight answer eligible until its normal expiry.
      if (probe.available === false) return
      remember(camera, time)
      const id = ++generation
      next = time + 0.16
      probe.sample(depth, inverse, (empty) => {
        if (generation !== id) return
        until = empty ? time + 0.32 : -Infinity
        if (empty) {
          accepted.p.copy(pose.p)
          accepted.q.copy(pose.q)
          accepted.zoom = pose.zoom
        }
      })
    },
    dispose() {
      reset()
      probe?.dispose()
    },
  }
}
