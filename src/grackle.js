import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { first } from './atmosphere.js'
import { ShoreBird, birdHabitat } from './shore-bird.js'
import { clamp, smooth } from './coast.js'

const V = (x, y, z) => new T.Vector3(x, y, z)
const vertex = `
attribute vec3 pigment;
attribute float sheen;
varying vec3 p,n,c;
varying float iridescence;
void main(){
 p=(modelMatrix*vec4(position,1.)).xyz;
 n=normalize(mat3(modelMatrix)*normal);c=pigment;iridescence=sheen;
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`
function material(u) {
  const m = new T.ShaderMaterial({
    name: 'Grackle plumage',
    uniforms: u,
    side: T.DoubleSide,
    vertexShader: vertex,
    fragmentShader:
      first +
      `
 varying vec3 p,n,c;
 varying float iridescence;
 void main(){
  if(reflected && p.y<-.045)discard;
  vec3 N=normalize(n),v=normalize(cameraPosition-p);
  if(!gl_FrontFacing)N=-N;
  float incidence=max(0.,dot(N,sun));
  float light=visibility(p,N);
  float angle=sat(dot(N,normalize(v+sun)));
  vec3 violet=vec3(.075,.016,.16),blue=vec3(.014,.065,.15),green=vec3(.012,.073,.046);
  vec3 sheenColor=mix(mix(violet,blue,smoothstep(.38,.85,angle)),green,smoothstep(.85,1.,angle)*.52);
  float gloss=pow(angle,8.);
  vec3 col=c*(ambient*.65+direct*incidence*light);
  col+=iridescence*sheenColor*(.13*ambient+direct*light*incidence*(.10+.60*gloss));
  col+=direct*light*incidence*gloss*.035;
  gl_FragColor=vec4(storeLight(mist(col,p)),reflected?1./(1.+8.*gl_FragCoord.w):1.);
 }`,
  })
  m.sunPass = new T.ShaderMaterial({
    name: 'Grackle depth',
    colorWrite: false,
    side: T.DoubleSide,
    vertexShader: 'void main(){gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.);}',
    fragmentShader: 'void main(){gl_FragColor=vec4(1.);}',
  })
  return m
}
function tinted(g, color, sheen) {
  g.deleteAttribute('uv')
  const n = g.attributes.position.count,
    rgb = new Float32Array(n * 3),
    gloss = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    rgb.set(color, i * 3)
    gloss[i] = sheen
  }
  g.setAttribute('pigment', new T.BufferAttribute(rgb, 3))
  g.setAttribute('sheen', new T.BufferAttribute(gloss, 1))
  return g
}
const black = [0.009, 0.012, 0.016],
  back = [0.012, 0.016, 0.022],
  headColor = [0.012, 0.011, 0.019],
  beak = [0.021, 0.024, 0.023],
  leg = [0.032, 0.029, 0.027]
function ellipsoid(position, scale, color, sheen = 0, pitch = 0) {
  const g = scale[0] < 0.007 ? new T.SphereGeometry(1, 10, 6) : new T.SphereGeometry(1, 16, 10)
  g.scale(...scale)
  g.rotateX(pitch)
  g.translate(...position)
  return tinted(g, color, sheen)
}
function tapered(a, b, r1, r2, color, depth = 1) {
  const v = b.clone().sub(a),
    g = new T.CylinderGeometry(r2, r1, v.length(), 8, 1)
  g.scale(1, 1, depth)
  g.applyQuaternion(new T.Quaternion().setFromUnitVectors(V(0, 1, 0), v.normalize()))
  g.translate(...a.clone().lerp(b, 0.5).toArray())
  return tinted(g, color, 0)
}
// A tapered cambered vane, with a raised rachis profile. Layer real feather
// silhouettes instead of using a flat paddle for either wing or tail.
function feather(a, b, width, color, sheen) {
  const along = b.clone().sub(a),
    side = V(-along.z, 0, along.x).normalize(),
    verts = [],
    idx = []
  for (let i = 0; i <= 8; i++) {
    const t = i / 8,
      w = width * Math.pow(Math.sin(Math.PI * t), 0.53) * (1 - 0.32 * t)
    const center = a.clone().lerp(b, t)
    if (i === 0 || i === 8) {
      verts.push(...center.toArray())
    } else
      for (let j = -1; j <= 1; j++) {
        const p = center.clone().addScaledVector(side, j * w)
        p.y += 0.0025 * (1 - Math.abs(j)) * Math.sin(Math.PI * t)
        verts.push(...p.toArray())
      }
    if (i === 1) idx.push(0, 1, 2, 0, 2, 3)
    if (i === 8) idx.push(19, 22, 20, 20, 22, 21)
    if (i > 1 && i < 8) {
      const k = 1 + (i - 2) * 3
      for (const a of [k, k + 1]) idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4)
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(verts, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return tinted(g, color, sheen)
}
function mesh(parts, m, parent, name) {
  const g = mergeGeometries(parts)
  parts.forEach((p) => p.dispose())
  const o = new T.Mesh(g, m)
  o.name = name
  o.layers.enable(1)
  o.layers.enable(2)
  o.userData.moving = true
  parent.add(o)
  return o
}
function joint(parent, x = 0, y = 0, z = 0) {
  const g = new T.Group()
  g.position.set(x, y, z)
  parent.add(g)
  return g
}
// +Z is the bill direction. All dimensions are in metres. The upper bill is
// part of the head, the shorter mandible hinges just behind the gape.
function makeHead(body, m) {
  const head = joint(body, 0, 0.055, 0.052)
  const features = [
    ellipsoid([0, 0, 0], [0.022, 0.023, 0.025], headColor, 1),
    tapered(V(0, -0.003, 0.019), V(0, -0.006, 0.05), 0.0065, 0.0008, beak, 0.68),
  ]
  for (const s of [-1, 1]) {
    features.push(ellipsoid([s * 0.02, 0.004, 0.008], [0.0038, 0.0039, 0.004], [0.76, 0.68, 0.36]))
    features.push(
      ellipsoid([s * 0.0231, 0.004, 0.0085], [0.0015, 0.0024, 0.0024], [0.003, 0.003, 0.003]),
    )
  }
  mesh(features, m, head, 'Head and bill')
  const jaw = joint(head, 0, -0.007, 0.019)
  mesh([tapered(V(0, 0, 0), V(0, -0.0008, 0.029), 0.0052, 0.0006, beak, 0.51)], m, jaw, 'Lower bill')
  return { head, jaw }
}

function makeWing(body, m, s) {
  const shoulder = joint(body, s * 0.024, 0.015, 0.029),
    elbow = joint(shoulder, s * 0.037, 0, -0.009),
    wrist = joint(elbow, s * 0.034, 0, -0.01)
  mesh(
    [ellipsoid([s * 0.016, 0, -0.01], [0.026, 0.011, 0.021], back, 0.75)],
    m,
    shoulder,
    'Wing shoulder',
  )
  const secondary = [ellipsoid([s * 0.016, 0, -0.009], [0.023, 0.009, 0.019], back, 0.7)]
  for (let i = 0; i < 7; i++)
    secondary.push(
      feather(
        V(s * i * 0.005, 0, -0.008),
        V(s * (0.009 + i * 0.005), -0.002, -0.053 + i * 0.002),
        0.01,
        black,
        0.65,
      ),
    )
  mesh(secondary, m, elbow, 'Secondary feathers')
  const primary = []
  for (let i = 0; i < 9; i++)
    primary.push(
      feather(
        V(s * (0.002 + i * 0.001), 0, -i * 0.001),
        V(s * (0.08 - i * 0.0045), -0.004, -0.028 - i * 0.00275),
        0.008,
        black,
        0.7,
      ),
    )
  mesh(primary, m, wrist, 'Primary feathers')

  // Each half of the wedge rolls up on its own side of the centre seam.
  const tail = joint(body, 0, 0.004, -0.052),
    vanes = []
  for (let i = 0; i < 5; i++)
    vanes.push(
      feather(
        V(s * i * 0.001, 0, 0),
        V(s * (0.0005 + i * 0.005), 0, -0.099 + i * 0.004),
        0.0075,
        black,
        0.62,
      ),
    )
  mesh(vanes, m, tail, 'Tail')
  return { s, shoulder, elbow, wrist, tail }
}

const upper = 0.04,
  lower = 0.036,
  hipWidth = 0.014,
  strideLength = 0.122
function makeLeg(root, m, s) {
  const thigh = joint(root, s * hipWidth, 0.069, 0),
    shin = joint(thigh, 0, -upper, 0),
    foot = joint(shin, 0, -lower, 0)
  mesh([tapered(V(0, 0, 0), V(0, -upper, 0), 0.0046, 0.003, leg)], m, thigh, 'Upper leg')
  mesh([tapered(V(0, 0, 0), V(0, -lower, 0), 0.0028, 0.0019, leg)], m, shin, 'Tarsus')
  const toes = []
  for (let i = -1; i <= 1; i++) {
    const knuckle = V(i * 0.008, -0.001, 0.015 - Math.abs(i) * 0.003)
    toes.push(
      tapered(V(0, 0, 0), knuckle, 0.0017, 0.001, leg),
      tapered(knuckle, V(i * 0.01, -0.0024, knuckle.z + 0.005), 0.001, 0.0004, leg),
    )
  }
  const fore = mesh(toes, m, foot, 'Fore toes')
  const rear = mesh([tapered(V(0, 0, 0), V(0, -0.002, -0.014), 0.0018, 0.0006, leg)], m, foot, 'Hallux')
  return { s, thigh, shin, foot, fore, rear }
}

const mixAngle = (a, b, t) => a + (b - a) * t
export function grackleRig(world, u) {
  const m = material(u),
    root = joint(world),
    body = joint(root, 0, 0.085, 0)
  root.name = 'Carib grackle'
  mesh(
    [
      ellipsoid([0, 0.01, 0.002], [0.027, 0.028, 0.065], back, 0.72, -0.28),
      ellipsoid([0, 0.029, 0.04], [0.02, 0.034, 0.033], black, 0.59, -0.49),
    ],
    m,
    body,
    'Torso',
  )
  const { head, jaw } = makeHead(body, m)
  const wings = [-1, 1].map((s) => makeWing(body, m, s))
  const legs = [-1, 1].map((s) => makeLeg(root, m, s))

  function pose(b) {
    const flying = b.state === 'flight',
      f = flying ? clamp(b.age / b.flight.duration) : 0
    const spread = flying ? smooth(0, 0.105, f) * (1 - smooth(0.89, 1, f)) : 0
    const tuck = flying ? smooth(0.035, 0.22, f) * (1 - smooth(0.72, 0.925, f)) : 0
    const brake = flying ? smooth(0.67, 0.89, f) * (1 - smooth(0.93, 1, f)) : 0
    const { phase, position, yaw } = b
    const gait = b.travel / strideLength
    const walking = b.state === 'walk' || b.state === 'retreat'
    const vigor = walking ? smooth(0, 0.25, b.speed) : 0
    const bob = (0.5 - 0.5 * Math.cos(gait * Math.PI * 4)) * 0.004 * vigor
    const dip = b.state === 'peck' ? clamp(-b.headPitch / 0.78) ** 2 : 0
    const sin = Math.sin(yaw),
      cos = Math.cos(yaw)
    root.position.copy(position)
    root.rotation.y = yaw

    // At full extension the tip reaches 68 mm ahead of the planted feet.
    // Crouch into the strike and close the lower bill just before contact.
    const slope = dip
      ? clamp(
          b.habitat.bed(position.x + 0.068 * sin, position.z + 0.068 * cos) - position.y,
          -0.014,
          0.014,
        )
      : 0
    body.position.y = 0.085 + bob + dip * (slope - 0.014)
    body.rotation.set(b.pitch + 0.92 * dip, 0, b.bank)
    head.rotation.set(0.78 * dip - b.pitch * 0.65, b.headYaw * (1 - dip), -b.bank * 0.75)
    head.position.set(
      0,
      0.055 - 0.004 * dip,
      0.052 + 0.014 * dip + 0.003 * Math.cos(gait * Math.PI * 4) * vigor,
    )
    jaw.rotation.x = 0.11 * 4 * dip * (1 - dip)

    // Roll the folded wing against the flank, bending the elbow back
    // toward the body. On recovery the outer feathers trail the shoulder.
    const pulse = Math.sin(phase),
      sweep = Math.cos(phase),
      recovery = Math.max(0, sweep)
    const stroke = pulse * (0.77 + 0.21 * (1 - tuck))
    const roll = mixAngle(-1.57, mixAngle(0.62, stroke, tuck), smooth(0, 0.64, spread))
    for (const { s, shoulder, elbow, wrist, tail } of wings) {
      shoulder.rotation.set(0, s * mixAngle(1.25, 0.05 + 0.13 * sweep, spread), s * roll, 'ZYX')
      elbow.rotation.set(
        0,
        s * mixAngle(-0.97, 0.03 + 0.48 * recovery, spread),
        s * spread * 0.29 * Math.sin(phase - 0.65),
        'ZYX',
      )
      wrist.rotation.set(
        0,
        s * mixAngle(0.92, 0.05 + 0.43 * recovery, spread),
        s * spread * 0.22 * Math.sin(phase - 1.1),
        'ZYX',
      )
      tail.rotation.set(
        -0.29 - 0.39 * dip - 0.55 * b.pitch + spread * 0.08 * pulse + 0.15 * brake,
        -s * 0.018 * brake,
        s * (0.08 + 0.51 * spread),
      )
    }

    for (const { s, thigh, shin, foot, fore, rear } of legs) {
      const cycle = (gait + (s === 1 ? 0.5 : 0)) % 1,
        stance = cycle < 0.54
      const u = stance ? cycle / 0.54 : (cycle - 0.54) / 0.46
      const stride = (stance ? 0.5 - u : -0.5 + smooth(0, 1, u)) * strideLength * 0.54 * vigor
      const lift = stance ? 0 : Math.sin(Math.PI * u) * 0.018 * vigor
      const x = position.x + s * hipWidth * cos + stride * sin
      const z = position.z - s * hipWidth * sin + stride * cos
      const branch = b.site?.type === 'branch'
      let contact = 0
      if (branch) contact = -s * hipWidth * Math.cos(yaw - (b.site.yaw ?? yaw)) * (b.site.slope ?? 0)
      else if (!flying) contact = (b.site ? b.habitat.surface(x, z) : b.habitat.bed(x, z)) - position.y

      // Aim both segments at the support, with the hock behind the ankle.
      // Fold the legs toward the belly and reach forward before landing.
      thigh.position.y = body.position.y - 0.017
      const dy = thigh.position.y - 0.0025 - lift - clamp(contact, -0.014, 0.014)
      const forward = stride + 0.012 * brake
      const d = clamp(Math.hypot(dy, forward), 0.012, upper + lower)
      const bend =
        Math.PI - Math.acos(clamp((upper ** 2 + lower ** 2 - d * d) / (2 * upper * lower), -1, 1))
      const hip =
        -Math.atan2(forward, dy) +
        Math.acos(clamp((upper ** 2 + d * d - lower ** 2) / (2 * upper * d), -1, 1))
      thigh.rotation.x = mixAngle(hip, 2.2, tuck)
      shin.rotation.x = mixAngle(-bend, -2.35, tuck)
      foot.rotation.x = -thigh.rotation.x - shin.rotation.x + 2.55 * tuck
      const grip = branch ? clamp(0.01 / (b.site.radius ?? 0.016), 0.25, 0.95) : 0.5 * tuck
      fore.rotation.x = grip
      rear.rotation.x = -0.82 * grip
    }
  }
  return { root, pose }
}

export function createShoreBird(world, u, colliders, branches, swash) {
  const habitat = birdHabitat(colliders, branches),
    brain = new ShoreBird(habitat, (x, z, t) => swash.level(x, z, t))
  const rig = grackleRig(world, u)
  rig.pose(brain)
  return {
    brain,
    rig,
    step(time, player) {
      brain.advance(time, player)
      rig.pose(brain)
    },
    reset() {
      brain.reset()
      rig.pose(brain)
    },
  }
}
