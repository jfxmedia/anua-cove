import * as T from 'three'
import { first } from './atmosphere.js'
import { smooth } from './coast.js'
import { changedItems } from './dynamic-attributes.js'
import { sheetReliefGLSL } from './foam-relief.js'
import { rippleLookups } from './material-arrays.js'

const minCapPixels = 0.8

// The two halves of a rolling volume reach towards separate neighbours.
// The dome and the linked volume use the same indexed shell. Surface
// relief supplies the small bubbles without camera-facing particles.
const vertex = `
attribute vec4 parcel,roll,foam,leftArm,rightArm;
uniform vec2 size;
varying vec3 point,local,gradient;
varying float density,seed,dome;
varying vec2 bank;
void main(){
  seed=roll.w;
  dome=foam.w;
  bank=vec2(0.);
  if(dome< -2.5){
    // Use the local extension tensor at constant footprint area.
    // A translating bank stays round. The inverse shapes the normal.
    vec2 e=roll.xy;
    float inv=inversesqrt(1.-dot(e,e));
    mat2 shape=mat2(1.+e.x,e.y,e.y,1.-e.x)*inv;
    float r=parcel.w, h=max(.001,.65*foam.y);
    vec2 d=shape*position.xz;
    vec3 offset=vec3(d.x*r,position.y*h,d.y*r);
    // A cap on the flank follows the shared slope. Limit the tilt
    // of a thin margin so its lower edge still reaches the water.
    vec2 slope=leftArm.zw;
    slope*=min(1.,.65*h/max(.0001,r*length(slope)));
    offset.y+=dot(offset.xz,slope);
    point=parcel.xyz+offset;
    vec2 tilt=(2.*inv*position.xz-d)/r;
    gradient=vec3(tilt.x,position.y/h,tilt.y);
    gradient.xz-=slope*gradient.y;
    local=vec3(offset.x,position.y*parcel.w,offset.z);
    vec4 p=projectionMatrix*viewMatrix*vec4(point,1.);
    density=foam.x*smoothstep(.07,.32,p.w);
    bank=leftArm.xy;
    gl_Position=p;
    return;
  }
  if(dome< -1.5){
    // The rim follows the live parcel separation, including its
    // vertical component. Keep the volume as the ligament stretches.
    vec3 axis=roll.xyz;
    vec3 tangent=normalize(cross(abs(axis.y)>.9?vec3(1.,0.,0.):vec3(0.,1.,0.),axis));
    vec3 end=axis*position.y;
    vec3 across=tangent*position.x+cross(tangent,axis)*position.z;
    float r=parcel.w, stretch=foam.z>0. ? .45 : foam.y;
    vec3 shape=end*stretch+across;
    point=parcel.xyz+r*shape;
    gradient=end/stretch+across;
    local=shape*r;
    vec4 p=projectionMatrix*viewMatrix*vec4(point,1.);
    density=foam.x*smoothstep(.07,.32,p.w);
    gl_Position=p;
    return;
  }
  if(foam.w>0.){
    // A cap recovers its shape faster than its supporting strand.
    bank=leftArm.xy;
    vec2 e=.63*roll.xy;
    float r=parcel.w;
    float inv=inversesqrt(1.-dot(e,e));
    mat2 shape=mat2(1.+e.x,e.y,e.y,1.-e.x)*inv;
    vec3 q=position;
    vec2 d=shape*q.xz;
    point=parcel.xyz+r*vec3(d.x,foam.w*q.y,d.y);
    gradient=vec3(2.*inv*q.x-d.x,q.y/foam.w,2.*inv*q.z-d.y);
    local=q;
    vec4 p=projectionMatrix*viewMatrix*vec4(point,1.);
    float width=size.y*projectionMatrix[1][1]*r/max(.02,p.w);
    density=foam.x*smoothstep(.07,.32,p.w)*smoothstep(${minCapPixels},2.5,width);
    gl_Position=p;
    return;
  }
  vec2 forward=roll.xy;
  vec2 lateral=vec2(-forward.y,forward.x);
  // The small bubbles tumble fastest while they are being fed. The
  // exposed film stretches along the surviving links and loses spin.
  float angle=roll.z/(1.+.31*abs(roll.z))+6.283185*seed;
  float c=cos(angle),s=sin(angle);
  vec3 axis=vec3(forward.x,0.,forward.y);
  vec3 up=vec3(0.,1.,0.);
  mat3 turn=mat3(c*axis-s*up,s*axis+c*up,vec3(lateral.x,0.,lateral.y));
  float radius=parcel.w;
  float joined=max(leftArm.w,rightArm.w);
  float drawn=smoothstep(.008,.068,foam.z);
  vec3 scale=vec3(.92-.33*drawn,.47+.26*seed-.19*drawn,.84+.14*joined-.22*seed);
  // A rapidly rolling packet stretches in one direction and contracts
  // across it. Preserve volume as the packet tips over and comes apart.
  float stretch=1.+foam.y*(.36*seed-.22);
  scale.x*=stretch;
  scale.z/=stretch;
  vec3 q=position;
  // Shear each half along its live 3D edge. The two halves have a common
  // equator. Contract its area by the mean extension so the two half
  // volumes together keep their original volume. Detached caps have no
  // extension.
  vec3 tangent=turn[2];
  float span=radius*scale.z;
  vec2 along=vec2(dot(leftArm.xyz,tangent),dot(rightArm.xyz,tangent));
  vec2 extra=max(vec2(0.),(.76/span)*along-1.);
  vec2 hold=vec2(leftArm.w,rightArm.w)*min(vec2(1.),.73/max(extra,vec2(.001)));
  scale.xy*=inversesqrt(1.+.5*dot(hold,extra));
  vec3 edge=q.z<0.?leftArm.xyz:rightArm.xyz;
  float weight=q.z<0.?hold.x:hold.y;
  float reach=dot(edge,tangent);
  vec3 arm=tangent*span+weight*(.76*edge-tangent*min(span,.76*reach));
  vec3 offset=turn[0]*(q.x*scale.x*radius)+turn[1]*(q.y*scale.y*radius)+arm*q.z;
  point=parcel.xyz+offset;
  local=q*radius;
  // Inverse transpose of the sheared basis, up to a common scale.
  gradient=turn[0]*(q.x/scale.x)+turn[1]*(q.y/scale.y);
  gradient+=tangent*((radius*q.z-dot(gradient,arm))/dot(tangent,arm));
  density=foam.x*smoothstep(-.004,.006,foam.z+offset.y);
  vec4 p=projectionMatrix*viewMatrix*vec4(point,1.);
  density*=smoothstep(.07,.32,p.w);
  gl_Position=p;
}`

const fragment =
  first +
  'uniform highp sampler2DArray shoreBubbles;\n' +
  rippleLookups('shoreBubbles') +
  sheetReliefGLSL +
  `
uniform sampler2D depth;
uniform float foamAmount;
varying vec3 point,local,gradient;
varying float density,seed,dome;
varying vec2 bank;
void main(){
  float alpha=density*sat(foamAmount);
  if(alpha<.018 || gl_FragCoord.z>texelFetch(depth,ivec2(gl_FragCoord.xy),0).r)discard;
  vec3 ray=normalize(cameraPosition-point);
  vec3 n=normalize(gradient);
  // Skip the shadow filter on the hidden side of a raised bank.
  // Keep these lanes alive through the cap derivatives below.
  float taper=dome< -2.5?.88*smoothstep(.06,.78,dot(n,ray)):1.;
  float light=(dome>= -2.5 || alpha*taper>=.02)?visibility(point,vec3(0.,1.,0.)):0.;
  float scatter,flash;
  if(dome< -2.5){
    vec2 uv=local.xz+vec2(.36,-.62)*local.y+seed*vec2(1.32,.73);
    // Blend two fixed sizes across the dome. The centre carries grouped
    // caps, while the thinning perimeter resolves into finer bubbles.
    float core=bubbleGroup(alpha,alpha,seed)*smoothstep(.04,.8,n.y);
    vec3 caps=sheetRelief(point,1.48*uv,alpha,true,light);
    vec3 broad=sheetRelief(point,.72*uv,alpha,core>.002,light);
    caps=mix(caps,broad,core);
    // Deeper wet layers scatter through the openings of the top film.
    // Dry margins reveal single cap walls, then transparent water.
    float wet=smoothstep(.025,.2,bank.y);
    float fill=smoothstep(.13,.93,alpha)*(.46+.28*wet);
    // Taller neighbours screen more sky on the lower, inward flanks.
    // Keep the crown bright without opening dark holes in its centre.
    float skyGap=1./(1.+(.63-.36*max(0.,n.y))*bank.x);
    float cushion=smoothstep(.05,.86,n.y);
    vec2 crown=stackedCaps(caps.xy,vec2(fill,fill*cushion));
    scatter=(.74+.09*seed+.15*cushion)*mix(.55,1.,skyGap)*crown.y;
    flash=caps.z*skyGap;
    alpha*=crown.x*taper;
  }else if(dome>0.){
    // A translucent window above the water with a strongly scattering
    // contact ring. Allow direct sun to shine even on the clear centre.
    float wall=1.-smoothstep(.05,.63,local.y);
    flash=pow(max(0.,dot(reflect(-ray,n),sun)),48.);
    scatter=.55+.43*wall;
    // Shared walls retract toward the edge of contact. The outer arc
    // stays bright until one larger dome replaces the pair.
    float opening=smoothstep(.12,.76,dot(local.xz,bank));
    alpha*=max(.055+.91*wall,.9*flash*light)*(1.-opening);
  }else{
    // Keep fine cells locked to the tumbling water. Average the rims
    // once a pixel covers several bubbles, including distant breaks.
    vec2 uv=local.xy+vec2(.56,-.71)*local.z+seed*vec2(.73,1.14);
    // Use the existing dome atlas at a second scale. The spaces between
    // clusters are real openings, with the same pattern throughout flight.
    vec4 cell=bubbleAt(bubbleUV(.37*uv),bubbleLod(.37*max(length(dFdx(uv)),length(dFdy(uv)))));
    float strand=smoothstep(.24,.55,cell.a+.09*alpha-.81*cell.b);
    float facing=abs(dot(n,ray));
    float pile=dome< -1.5?1.:0.;
    float filmAlpha=alpha*mix(strand,.19+.81*strand,pile)*smoothstep(.02,.65,facing)*(.94+.32*pile);
    vec3 caps=sheetRelief(point,uv,sat(alpha),filmAlpha>=.02,light);
    scatter=(.78+.14*seed+.09*strand)*caps.y;
    flash=caps.z;
    alpha=filmAlpha*caps.x;
  }
  if(alpha<.02)discard;
  float sky=.5+.5*n.y;
  vec3 diffuse=ambient*(.64+.35*sky)+direct*light*(.15+.69*max(0.,dot(n,sun)));
  vec3 color=diffuse*scatter+direct*light*flash;
  gl_FragColor=vec4(storeLight(color),sat(alpha));
}`

export function foamClusters(scene, uniforms, capacity) {
  const geometry = new T.InstancedBufferGeometry()
  const core = new T.IcosahedronGeometry(1, 0)
  const positions = [],
    indices = []
  // Share the twelve core vertices across the smooth normals.
  const corners = new Map()
  const v = new T.Vector3()
  for (let i = 0; i < core.attributes.position.count; i++) {
    v.fromBufferAttribute(core.attributes.position, i)
    const key = v.toArray().join(',')
    if (!corners.has(key)) {
      corners.set(key, positions.length / 3)
      positions.push(v.x, v.y, v.z)
    }
    indices.push(corners.get(key))
  }
  core.dispose()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  // The lens can move on a paused frame. Keep the complete list in
  // simulation order, separate from the visible prefix sent to WebGPU.
  const fields = []
  function field(name) {
    const source = new T.BufferAttribute(new Float32Array(capacity * 4), 4)
    const attr = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
    geometry.setAttribute(name, attr.setUsage(T.DynamicDrawUsage))
    fields.push({ source, attr })
    return source
  }
  const parcel = field('parcel'),
    roll = field('roll'),
    left = field('leftArm'),
    right = field('rightArm'),
    foam = field('foam')
  const material = new T.ShaderMaterial({
    uniforms,
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: true,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.frustumCulled = mesh.visible = false
  mesh.renderOrder = 1
  scene.add(mesh)
  // Include the full stretched arm and both half volumes
  // even on the coarsest (18.75 cm) cells at the edge of the screen.
  const bounds = new T.Sphere(new T.Vector3(), 0.5)
  const worldToClip = new T.Matrix4()
  function draw(count, view) {
    let visible = 0
    // Match the shader's projected diameter, including zoom, portrait
    // FOV and the internal render scale. The second column of inverse
    // view-projection is the camera up vector divided by projection[1][1].
    const lens = uniforms.eyeToWorld?.value
    const height = uniforms.size?.value.y
    const amount = Math.min(1, uniforms.foamAmount?.value ?? 1)
    let pixels = 0, eyeX = 0, eyeZ = 0
    if (count && lens?.elements[11] && height) {
      const m = lens.elements
      pixels = height / Math.hypot(m[4], m[5], m[6])
      worldToClip.copy(lens).invert()
      // In perspective, clip (0, 0, 1, 0) maps to the camera centre.
      eyeX = m[8] / m[11]
      eyeZ = m[10] / m[11]
    }
    for (let i = 0; i < count; i++) {
      bounds.center.fromBufferAttribute(parcel, i)
      const dome = foam.getW(i)
      const cap = dome > 0
      const small = dome !== 0
      const bank = dome < -2.5
      if (cap || bank) {
        // Match the horizontal fade of frothHeight and faceOffset in
        // water.js even when the camera moves on a frozen wave.
        const { x, z } = bounds.center
        const distance2 = pixels ? (x - eyeX) ** 2 + (z - eyeZ) ** 2 : 0
        const near = 1 - smooth(25, 100, distance2)
        bounds.center.y -= foam.getZ(i) * (1 - amount * near)
      }
      // A strained cap fits inside the unstrained culling bound. Use
      // its nearest possible point so the shader can finish its fade.
      const extent = dome < -1.5 ? Math.max(2.5, foam.getY(i)) : 2.5
      bounds.radius = bank ? Math.max(foam.getY(i), 1.5 * parcel.getW(i)) : small ? extent * parcel.getW(i) : 0.5
      if (view && !view.intersectsSphere(bounds)) continue
      if (small && pixels && dome >= -1.5) {
        const { x, y, z } = bounds.center
        const m = worldToClip.elements
        const depth = x * m[3] + y * m[7] + z * m[11] + m[15]
        if (pixels * parcel.getW(i) < minCapPixels * (depth - bounds.radius)) continue
      }
      for (let k = 0; k < fields.length; k++) {
        const { source, attr } = fields[k]
        attr.copyAt(visible, source, i)
      }
      if (cap || bank) geometry.attributes.parcel.setY(visible, bounds.center.y)
      visible++
    }
    mesh.visible = visible > 0
    geometry.instanceCount = visible
    for (const { attr } of fields) changedItems(attr, visible)
  }
  draw(0)
  return { mesh, parcel, roll, left, right, foam, draw }
}
