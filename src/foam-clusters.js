import * as T from 'three'
import { first } from './atmosphere.js'
import { smooth } from './coast.js'
import { changedItems } from './dynamic-attributes.js'
import { sheetReliefGLSL } from './foam-relief.js'
import { rippleLookups } from './material-arrays.js'

const minCapPixels = 0.8

// The two halves of a rolling volume reach towards separate neighbours.
// The unresolved air within the volume diffuses light. At the edge, use
// individual millimetre-scale beads with positions on the turning volume.
const vertex = `
attribute vec4 parcel,roll,foam,leftArm,rightArm;
uniform vec2 size;
varying vec3 point,local,gradient;
varying vec2 cell;
varying float density,seed;
void main(){
  seed=roll.w;
  bool bead=position.z>1.5;
  if(foam.w>0.){
    // One resolved dome on a wet strand. Deform its footprint at fixed
    // area with the same strain tensor as the surrounding film.
    vec2 e=.63*roll.xy;
    float r=parcel.w;
    float inv=inversesqrt(1.-dot(e,e));
    mat2 shape=mat2(1.+e.x,e.y,e.y,1.-e.x)*inv;
    vec3 q=position;
    float radius=r;
    if(bead){
      float angle=.897598*position.z+6.283185*seed;
      radius*=.16+.25*fract(seed*16.2+.618034*position.z);
      q=vec3(cos(angle),0.,sin(angle))*(1.+.71*radius/r);
    }
    vec2 d=shape*q.xz;
    point=parcel.xyz+r*vec3(d.x,foam.w*q.y,d.y);
    gradient=vec3(2.*inv*q.x-d.x,q.y/foam.w,2.*inv*q.z-d.y);
    local=q;
    cell=bead?position.xy:vec2(-2.);
    vec4 p=projectionMatrix*viewMatrix*vec4(point,1.);
    float width=size.y*projectionMatrix[1][1]*radius/max(.02,p.w);
    density=foam.x*smoothstep(.07,.32,p.w)*smoothstep(${minCapPixels},2.5,width);
    if(bead)p.xy+=cell*min(width,17.)*p.w/size;
    gl_Position=bead && density<.008?vec4(2.,2.,2.,1.):p;
    return;
  }
  vec2 forward=roll.xy;
  vec2 lateral=vec2(-forward.y,forward.x);
  float angle=roll.z+6.283185*seed;
  float c=cos(angle),s=sin(angle);
  vec3 axis=vec3(forward.x,0.,forward.y);
  vec3 up=vec3(0.,1.,0.);
  mat3 turn=mat3(c*axis-s*up,s*axis+c*up,vec3(lateral.x,0.,lateral.y));
  float radius=parcel.w;
  vec3 scale=vec3(1.04,.58+.31*seed,1.18-.33*seed);
  // A rapidly rolling packet stretches in one direction and contracts
  // across it. Preserve volume as the packet tips over and comes apart.
  float stretch=1.+foam.y*(.58*seed-.22);
  scale.x*=stretch;
  scale.z/=stretch;
  vec3 q=position;
  float drop=0.;
  if(bead){
    // The seed travels with the same parcel even if its neighbours tear.
    vec3 r=fract(seed*vec3(17.2,31.7,47.1)+position.z*vec3(.618034,.414214,.732051));
    q=normalize(r-.5+vec3(.001,0.,0.))*(.89+.44*r.x+foam.y*.39*r.z);
    drop=(.0015+.0041*r.y*r.y)*(.78+.45*foam.y);
  }
  // Shear each half along its live 3D edge. The two halves have a common
  // equator. Contract its area by the mean extension so the two half
  // volumes together keep their original volume. Detached caps have no
  // extension. Carry the fringe and local material through the same map.
  vec3 tangent=turn[2];
  float span=radius*scale.z;
  vec2 along=vec2(dot(leftArm.xyz,tangent),dot(rightArm.xyz,tangent));
  vec2 extra=max(vec2(0.),(.76/span)*along-1.);
  vec2 hold=vec2(leftArm.w,rightArm.w)*min(vec2(1.),1.25/max(extra,vec2(.001)));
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
  cell=bead?position.xy:vec2(2.);
  density=foam.x*smoothstep(-.004,.006,foam.z+offset.y);
  vec4 p=projectionMatrix*viewMatrix*vec4(point,1.);
  density*=smoothstep(.07,.32,p.w);
  if(bead){
    float width=size.y*projectionMatrix[1][1]*drop/max(.02,p.w);
    density*=smoothstep(.23,1.32,width);
    p.xy+=cell*clamp(width,1.25,17.)*p.w/size;
    if(density<.008)p=vec4(2.,2.,2.,1.);
  }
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
varying vec2 cell;
varying float density,seed;
void main(){
  float alpha=density*sat(foamAmount);
  if(alpha<.018 || gl_FragCoord.z>texelFetch(depth,ivec2(gl_FragCoord.xy),0).r)discard;
  vec3 ray=normalize(cameraPosition-point);
  vec3 n=normalize(gradient);
  float scatter,flash;
  if(cell.x< -1.5){
    // A translucent window above the water with a strongly scattering
    // contact ring. Allow direct sun to shine even on the clear centre.
    float wall=1.-smoothstep(.05,.63,local.y);
    flash=pow(max(0.,dot(reflect(-ray,n),sun)),48.);
    scatter=.55+.43*wall;
    alpha*=max(.055+.8*wall,.9*flash);
  }else if(cell.x<1.5){
    float d=dot(cell,cell);
    if(d>=1.)discard;
    n=transpose(mat3(viewMatrix))*vec3(cell,sqrt(1.-d));
    float rim=smoothstep(.24,.79,d);
    flash=pow(max(0.,dot(reflect(-ray,n),sun)),26.);
    scatter=.61+.38*rim;
    alpha*=(.51+.41*rim+.24*flash)*(1.-smoothstep(.74,1.,d));
  }else{
    // Keep fine cells locked to the tumbling water. Average the rims
    // once a pixel covers several bubbles, including distant breaks.
    vec2 uv=local.xy+vec2(.56,-.71)*local.z+seed*vec2(.73,1.14);
    float filmAlpha=alpha*(smoothstep(.01,.61,abs(dot(n,ray)))*.77);
    vec3 caps=sheetRelief(point,uv,sat(alpha),filmAlpha>=.02);
    scatter=(.81+.17*seed)*caps.y;
    flash=caps.z;
    alpha=filmAlpha*caps.x;
  }
  if(alpha<.02)discard;
  float light=visibility(point,vec3(0.,1.,0.));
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
  for (let i = 2; i < 9; i++) {
    const j = positions.length / 3
    positions.push(-1, -1, i, 1, -1, i, -1, 1, i, 1, 1, i)
    indices.push(j, j + 1, j + 2, j + 2, j + 1, j + 3)
  }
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
  // Include the full stretched arm, both half volumes and the bead fringe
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
      const cap = foam.getW(i) > 0
      if (cap) {
        // Match the horizontal fade of frothHeight and faceOffset in
        // water.js even when the camera moves on a frozen wave.
        const { x, z } = bounds.center
        const distance2 = pixels ? (x - eyeX) ** 2 + (z - eyeZ) ** 2 : 0
        const near = 1 - smooth(25, 100, distance2)
        bounds.center.y -= foam.getZ(i) * (1 - amount * near)
      }
      // A strained cap and its bead fringe fit within 2.5 radii. Use
      // its nearest possible point so the shader can finish its fade.
      bounds.radius = cap ? 2.5 * parcel.getW(i) : 0.5
      if (view && !view.intersectsSphere(bounds)) continue
      if (cap && pixels) {
        const { x, y, z } = bounds.center
        const m = worldToClip.elements
        const depth = x * m[3] + y * m[7] + z * m[11] + m[15]
        if (pixels * parcel.getW(i) < minCapPixels * (depth - bounds.radius)) continue
      }
      for (let k = 0; k < fields.length; k++) {
        const { source, attr } = fields[k]
        attr.copyAt(visible, source, i)
      }
      if (cap) geometry.attributes.parcel.setY(visible, bounds.center.y)
      visible++
    }
    mesh.visible = visible > 0
    geometry.instanceCount = visible
    for (const { attr } of fields) changedItems(attr, visible)
  }
  draw(0)
  return { parcel, roll, left, right, foam, draw }
}
