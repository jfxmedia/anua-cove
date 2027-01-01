import * as T from 'three'
import { first } from './atmosphere.js'
import { receiveGLSL } from './caustics.js'

// A wild Mexican molly. Local +X points toward the upper lip. Dimensionless
// stations run from the rounded caudal margin to the tip of the snout.
function mollyShape() {
  const coords = [], colors = [], uv = [], index = []
  const dark = [0.009, 0.011, 0.009], bronze = [0.21, 0.18, 0.071]
  const silver = [0.355, 0.417, 0.397], gold = [0.79, 0.48, 0.098]
  const tau = 2 * Math.PI
  function point(x, y, z, tint, u = 0, v = -1) {
    coords.push(x, y, z)
    colors.push(...tint)
    uv.push(u, v)
    return coords.length / 3 - 1
  }
  function connect(a, b, loop = true) {
    const n = Math.max(a.length, b.length)
    for (let j = 0; j < (loop ? n : n - 1); j++) {
      const k = (j + 1) % n
      const x = a[j % a.length], y = b[j % b.length]
      if (a.length > 1) index.push(x, a[k], y)
      if (b.length > 1) index.push(a[k % a.length], b[k], y)
    }
  }

  // x, dorsal and ventral contours, lateral radius. A compact, deep
  // belly narrows behind the anal fin and swells again at the tail.
  let prev
  for (const [x, back, belly, breadth] of [
    [-0.317, 0.005, 0.005, 0], [-0.291, 0.058, -0.051, 0.014],
    [-0.23, 0.064, -0.051, 0.023], [-0.14, 0.084, -0.057, 0.031],
    [-0.08, 0.103, -0.081, 0.041], [0.04, 0.124, -0.118, 0.058],
    [0.143, 0.124, -0.133, 0.061], [0.239, 0.111, -0.116, 0.059],
    [0.295, 0.101, -0.088, 0.055], [0.342, 0.093, -0.071, 0.054],
    [0.405, 0.074, -0.036, 0.04], [0.474, 0.05, 0.012, 0.019],
    [0.5, 0.041, 0.041, 0],
  ]) {
    const row = []
    for (let j = 0; j < (breadth ? 12 : 1); j++) {
      const h = Math.cos(j * tau / 12)
      const c = h > 0.8 ? [0.049, 0.081, 0.046] : h > 0.42 ? bronze :
        h < -0.6 ? [0.61, 0.63, 0.52] : x === 0.295 ? [0.19, 0.24, 0.21] : silver
      row.push(point(x, 0.5 * (back + belly + h * (back - belly)), breadth * Math.sin(j * tau / 12), c, x, h))
    }
    if (prev) connect(prev, row)
    prev = row
  }

  // Modulate a membrane along the individual rays. Its narrow fringe
  // follows the same curve as the scalloped edge of the fan.
  function fin(rays, contour, rim) {
    let last
    for (const r of [0, 0.73, 0.9, 1]) {
      const row = []
      for (let j = 0; j <= rays; j++) {
        const [x, y, z] = contour(j / rays, r)
        row.push(point(x, y, z, r === 1 ? rim : r === 0 ? bronze : silver, j, r + 2))
      }
      if (last) connect(last, row, false)
      last = row
    }
  }
  fin(12, (a, r) => [
    -0.265 - r * (0.235 - 0.18 * (a - 0.5) ** 2),
    0.004 + (a - 0.5) * (0.098 + 0.157 * r), 0,
  ], gold)
  fin(9, (a, r) => [
    -0.075 + 0.163 * a - r * (0.092 + 0.053 * a),
    0.097 + 0.015 * a + r * (0.044 + 0.066 * Math.sin(2.47 * a)), 0,
  ], gold)
  fin(4, (a, r) => [-0.09 + a * 0.079 - 0.081 * r, -0.072 - 0.024 * a - 0.058 * r, 0], bronze)

  for (const s of [-1, 1]) {
    fin(5, (a, r) => [0.247 - 0.106 * r, -0.016 + 0.022 * a + (a - 0.9) * 0.08 * r,
      s * (0.056 + 0.06 * r)], bronze)
    fin(3, (a, r) => [0.121 - 0.074 * r, -0.107 - 0.055 * r, s * (0.022 + 0.021 * a)], bronze)
    // The iris domes out of the cheek on each side of the narrow head.
    let last
    for (const [d, radius, c] of [[0.037, 0.035, bronze], [0.052, 0.031, gold],
      [0.057, 0.022, dark], [0.062, 0, dark]]) {
      const eye = []
      for (let j = 0; j < (radius ? 10 : 1); j++) {
        const x = Math.cos(j * tau / 10) * radius
        eye.push(point(0.385 + x, 0.029 + Math.sin(j * tau / 10) * radius, s * (d - 0.2 * x), c, 0, -2))
      }
      if (last) connect(last, eye)
      last = eye
    }
    index.push(point(0.446, 0.028, 0.03 * s, dark), point(0.498, 0.04, 0.008 * s, dark),
      point(0.473, 0.027, 0.023 * s, dark))
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(coords, 3))
  geometry.setAttribute('pigment', new T.Float32BufferAttribute(colors, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

// The travelling bend gains amplitude behind the dorsal fin. Tilt the
// normals with the slope of the bend so highlights follow the muscle.
const vertexShader = `
#ifndef DEPTH_ONLY
attribute vec3 pigment;
attribute float immersion;
varying vec3 p,n,c;
varying vec2 mark;
varying float depth;
#endif
void main(){
 vec3 local=position;
 float phase=instanceColor.x+local.x*7.5;
 float swing=max(0.,.26-local.x);
 float amount=instanceColor.y*swing*swing;
 local.z+=amount*sin(phase);
 local.z+=.009*sin(instanceColor.x*1.3)*sign(local.z)*smoothstep(.068,.115,abs(position.z));
 mat4 pose=modelMatrix*instanceMatrix;
 vec4 world=pose*vec4(local,1.);
 gl_Position=projectionMatrix*viewMatrix*world;
 #ifndef DEPTH_ONLY
 p=world.xyz;
 vec3 direction=normal;
 direction.x-=direction.z*(7.5*amount*cos(phase)-2.*instanceColor.y*swing*sin(phase));
 n=normalize(mat3(pose)*direction);
 c=pigment*(.82+.27*instanceColor.z);
 mark=uv;
 depth=immersion;
 #endif
}`

function scales(u) {
  const surface = new T.ShaderMaterial({
    name: 'Mexican molly', uniforms: u, side: T.DoubleSide, vertexShader,
    fragmentShader: first + receiveGLSL + `
 varying vec3 p,n,c;
 varying vec2 mark;
 varying float depth;
 void main(){
  if(reflected && depth>0.)discard;
  vec3 N=normalize(n),v=normalize(cameraPosition-p);
  if(dot(N,v)<0.)N=-N;
  float diffuse=max(0.,dot(N,sun));
  float light=visibility(p,N);
  // No incident sun in a closed palm shadow. The caustic map uses
  // an explicit LOD; keep the original multiplier for partial light.
  if(light>0.)light*=solarFocus(p,depth,diffuse);
  // Discrete spots under a thin scattering surface. Filter both the
  // lateral flecks and fin rays before they slip below a screen pixel.
  vec2 tile=mark*vec2(23.,3.5);
  tile.x+=.36*floor(tile.y);
  vec2 delta=fract(tile)-.5;
  float detail=1.-smoothstep(.21,.68,fwidth(mark.x)*23.+fwidth(mark.y)*3.5);
  float scale=1.-smoothstep(.035,.115,dot(delta,delta));
  float spot=step(.54,fract(dot(floor(tile),vec2(.632,.377))));
  float side=step(-.6,mark.y)*(1.-step(.46,mark.y))*(1.-step(.28,mark.x));
  float rays=step(1.5,mark.y)*(1.-smoothstep(.22,.6,fwidth(mark.x)));
  float albedo=1.-.63*scale*spot*detail*side-.16*rays*(.5+.5*cos(mark.x*6.283));
  float glint=0.;
  if(light>0.)glint=pow(sat(dot(normalize(v+sun),N)),42.);
  vec3 col=c*albedo*(ambient*(.53+.18*N.y)+direct*light*diffuse);
  col+=direct*light*diffuse*glint*vec3(.26,.29,.31);
  col+=ambient*vec3(.014,.038,.044)*pow(1.-sat(dot(v,N)),3.);
  gl_FragColor=vec4(storeLight(mist(col,p)),reflected?1./(1.+8.*gl_FragCoord.w):1.);
 }`,
  })
  surface.sunPass = new T.ShaderMaterial({
    name: 'Mexican molly depth', colorWrite: false, defines: { DEPTH_ONLY: 1 },
    side: T.DoubleSide, vertexShader, fragmentShader: 'void main(){gl_FragColor=vec4(1.);}',
  })
  return surface
}

export function drawMollies(world, u, fish) {
  const mesh = new T.InstancedMesh(mollyShape(), scales(u), fish.length)
  const stream = size => new T.InstancedBufferAttribute(new Float32Array(size * fish.length), size)
    .setUsage(T.DynamicDrawUsage)
  const immersion = stream(1)
  mesh.geometry.setAttribute('immersion', immersion)
  mesh.instanceColor = stream(3)
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.userData.moving = true
  mesh.name = 'Creek mollies'
  mesh.layers.enable(1)
  mesh.visible = false
  world.add(mesh)
  const pose = new T.Object3D()
  function draw(t, birds = []) {
    let count = 0
    mesh.layers.disable(2)
    for (const b of fish) {
      if (!b.active) {
        const carrier = birds.find(q => q.catchId === b.id)
        if (!carrier?.preyMatrix) continue
        pose.matrix.copy(carrier.preyMatrix)
        pose.matrix.scale(pose.scale.setScalar(b.length))
        mesh.layers.enable(2)
        mesh.instanceColor.setXYZ(count, b.phase + t * 46, 0.072, b.tone)
        immersion.setX(count, 0)
      } else {
        pose.position.set(b.x, b.y, b.z)
        pose.rotation.set(b.bank, -b.heading, b.pitch, 'YZX')
        pose.scale.setScalar(b.length)
        pose.updateMatrix()
        mesh.instanceColor.setXYZ(count, b.phase, b.stroke, b.tone)
        immersion.setX(count, b.immersion)
      }
      mesh.setMatrixAt(count++, pose.matrix)
    }
    mesh.count = count
    mesh.visible = count > 0
    if (!count) return
    mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = immersion.needsUpdate = true
    mesh.computeBoundingSphere()
  }
  draw.hide = () => { mesh.visible = false }
  return draw
}
