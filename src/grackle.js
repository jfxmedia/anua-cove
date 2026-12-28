import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { first } from './atmosphere.js'
import { poseWings } from './grackle-wings.js'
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
  // Negative sheen marks the cornea. Its tight wet highlight stays
  // neutral, while tilted feather vanes shift from steel blue to violet.
  float eye=max(-iridescence,0.);
  vec3 sheenColor=mix(vec3(.013,.049,.082),vec3(.068,.022,.142),smoothstep(.52,.96,angle));
  float gloss=pow(angle,12.);
  vec3 col=c*(ambient*.65+direct*incidence*light);
  col+=max(iridescence,0.)*sheenColor*(.11*ambient+direct*light*incidence*(.09+.68*gloss));
  col+=direct*light*incidence*(gloss*.03+eye*pow(gloss,12.)*.36);
  col+=ambient*eye*.16*smoothstep(.42,.92,reflect(-v,N).y);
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
function ellipsoid(position, scale, color, sheen = 0) {
  const g = scale[0] < 0.01 ? new T.SphereGeometry(1, 10, 6) : new T.SphereGeometry(1, 16, 10)
  g.scale(...scale)
  g.translate(...position)
  return tinted(g, color, sheen)
}
function tapered(a, b, r1, r2, color) {
  const v = b.clone().sub(a),
    g = new T.CylinderGeometry(r2, r1, v.length(), 8, 1)
  g.applyQuaternion(new T.Quaternion().setFromUnitVectors(V(0, 1, 0), v.normalize()))
  g.translate(...a.clone().lerp(b, 0.5).toArray())
  return tinted(g, color, 0)
}
// Cross-sections from rear to front, in mm: Z, half width, bottom, top.
// Single vertices close both ends. One continuous surface carries the
// taper from the breast to the rump and the separate slopes of the bill.
function contour(rows, color, sheen, sides = 16) {
  const vertices = [],
    indices = []
  let prior
  for (const [z, width, bottom, top] of rows) {
    const ring = []
    for (let i = 0; i < sides; i++) {
      const a = (i * 2 * Math.PI) / sides
      if (!width && i) ring.push(ring[0])
      else {
        ring.push(vertices.length / 3)
        vertices.push(
          width * Math.sin(a) * 0.001,
          (top + bottom + (top - bottom) * Math.cos(a)) * 0.0005,
          z * 0.001,
        )
      }
    }
    if (prior)
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides
        if (ring[i] !== ring[j]) indices.push(prior[i], ring[i], ring[j])
        if (prior[i] !== prior[j]) indices.push(prior[i], ring[j], prior[j])
      }
    prior = ring
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return tinted(g, color, sheen)
}
// A tapered cambered vane, with a raised rachis profile. Layer real feather
// silhouettes instead of using a flat paddle for either wing or tail.
function feather(a, b, width, color, sheen, sweep = 0) {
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
        const p = center.clone().addScaledVector(side, j * w * (1 - j * sweep))
        p.y += width * (0.22 - 0.18 * Math.abs(j) + 0.22 * j * sweep) * Math.sin(Math.PI * t)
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
  // A lighter shaft with darker, less reflective edges separates
  // overlapping feathers without another material or a texture map.
  tinted(g, color, sheen)
  const { pigment, sheen: gloss } = g.attributes
  for (let i = 1; i < pigment.count - 1; i += 3) {
    for (const edge of [i, i + 2]) {
      pigment.setXYZ(edge, color[0] * 0.67, color[1] * 0.67, color[2] * 0.67)
      gloss.setX(edge, sheen * 0.61)
    }
  }
  return g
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
// Pupil, iris and rim share a corneal surface inset into the skull.
// The third eyelid sweeps across that same sphere from the bill side.
function eye(head, features, m, s) {
  const centre = V(s * 0.016, 0.0032, 0.006)
  const cant = -s * 0.18
  function cap(radius, from, to, color, sheen) {
    const g = new T.SphereGeometry(radius, 16, 2, 0, 2 * Math.PI, from, to - from)
    g.rotateZ((-s * Math.PI) / 2)
    return tinted(g, color, sheen)
  }
  for (const patch of [
    cap(0.0052, 0, 0.397, [0.002, 0.002, 0.003], -1),
    cap(0.0052, 0.397, 0.77, [0.71, 0.62, 0.26], -1),
    cap(0.0052, 0.77, 1.1, [0.017, 0.012, 0.016], 0),
  ]) {
    patch.rotateY(cant)
    patch.translate(centre.x, centre.y, centre.z)
    features.push(patch)
  }
  const lid = mesh([cap(0.00544, 0, 0.94, [0.105, 0.102, 0.103], 0)], m, head, 'Nictitating membrane')
  const lower = mesh([cap(0.00548, 0, 0.96, headColor, 0)], m, head, 'Lower eyelid')
  lid.position.copy(centre)
  lower.position.copy(centre)
  lid.visible = lower.visible = false
  return (blink, asleep) => {
    // A sustained roosting closure comes up from below the eye.
    lid.visible = !asleep && blink > 0
    lower.visible = asleep && blink > 0
    if (lid.visible) lid.rotation.y = cant - s * 1.94 * (1 - blink)
    if (lower.visible) lower.rotation.set(0, cant, -s * 1.94 * (1 - blink), 'YXZ')
  }
}

// +Z is the bill direction. The upper mandible has a gently curved
// culmen and a flatter cutting edge. The lower pivots behind the gape.
function makeHead(body, m) {
  const head = joint(body, 0, 0.055, 0.052)
  const features = [
    contour(
      [
        [-26, 0, -3, -3],
        [-24, 10, -13, 6],
        [-19, 16.4, -18, 15],
        [-12, 19.8, -20, 20],
        [-4, 21.2, -21, 21.5],
        [4, 20.5, -20, 20],
        [10, 18.9, -19, 18],
        [16, 15.7, -16, 14],
        [21, 10.7, -12, 9],
        [25, 5.9, -8, 4],
        [27, 0, -3, -3],
      ],
      headColor,
      1,
    ),
    contour(
      [
        [17, 0, -2, -2],
        [20, 7, -7, 4.8],
        [25, 5.5, -7, 3.5],
        [31, 4.5, -6.9, 1.8],
        [39, 3.1, -6.8, -0.4],
        [46, 1.6, -6.5, -3.2],
        [50, 0, -6, -6],
      ],
      beak,
      0,
      10,
    ),
  ]
  const lids = [-1, 1].map((s) => eye(head, features, m, s))
  mesh(features, m, head, 'Head and bill')
  const jaw = joint(head, 0, -0.007, 0.019)
  mesh(
    [
      contour(
        [
          [0, 0, 0, 0],
          [3, 6, -4, 0.4],
          [10, 4.6, -3.4, 0.3],
          [20, 2.9, -2, 0.4],
          [30, 0, 0.5, 0.5],
        ],
        leg,
        0,
        10,
      ),
    ],
    m,
    jaw,
    'Lower bill',
  )

  // Keep the throat on the neck as the head turns. Raise its short
  // contour feathers together, leaving the mandible free to articulate.
  const throat = joint(body, 0, 0.044, 0.054)
  const ruff = [ellipsoid([0, -0.011, 0], [0.016, 0.019, 0.014], headColor, 0.85)]
  for (let i = -3; i <= 3; i++) {
    const vane = feather(
      V(i * 0.003, 0.009, 0),
      V(i * 0.004, 0.012, 0.029 - 0.00065 * i * i),
      0.0058,
      headColor,
      0.81,
    )
    vane.rotateX(Math.PI / 2)
    vane.rotateY(i * 0.13)
    ruff.push(vane)
  }
  mesh(ruff, m, throat, 'Throat')
  function express(blink = 0, puff = 0, asleep = false) {
    for (const close of lids) close(clamp(blink), asleep)
    throat.scale.setScalar(1 + 0.11 * clamp(puff))
    throat.rotation.x = -0.15 * clamp(puff)
  }
  return { head, jaw, express }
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
  // Greater coverts lap over the bases of the longer flight feathers.
  for (let i = 0; i < 6; i++) {
    const x = s * (0.001 + i * 0.006)
    secondary.push(
      feather(V(x, 0.006, -0.004), V(x + s * 0.007, 0.002, -0.034 + 0.001 * i), 0.0065, back, 0.8),
    )
  }
  mesh(secondary, m, elbow, 'Secondary feathers')
  const primary = []
  for (let i = 0; i < 9; i++)
    primary.push(
      feather(
        V(s * (0.002 + i * 0.001), 0, -i * 0.001),
        V(s * (0.08 - i * 0.0045), -0.003 - 0.0003 * i, -0.028 - i * 0.00275),
        0.008,
        black,
        0.7,
        s * 0.3,
      ),
    )
  for (let i = 0; i < 5; i++)
    primary.push(
      feather(
        V(s * 0.001, 0.003, -0.001 * i),
        V(s * (0.039 - i * 0.004), 0.001, -0.009 - i * 0.006),
        0.006,
        back,
        0.74,
        s * 0.16,
      ),
    )
  mesh(primary, m, wrist, 'Primary feathers')

  // Overlap the two long inner vanes so the centre stays filled when
  // the tail spreads in display or rolls into a shallow V in flight.
  const tail = joint(body, 0, 0.004, -0.052),
    vanes = [feather(V(0, 0, 0), V(-s * 0.01, -0.001, -0.1), 0.011, black, 0.63)]
  for (let i = 0; i < 5; i++)
    vanes.push(
      feather(
        V(s * i * 0.001, 0, 0),
        V(s * (i * 0.0055 - 0.0015), 0, -0.099 + i * 0.004),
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
  mesh(
    [
      ellipsoid([0, -0.006, 0], [0.009, 0.016, 0.01], black, 0.48),
      tapered(V(0, 0, 0), V(0, -upper, 0), 0.0046, 0.003, leg),
    ],
    m,
    thigh,
    'Upper leg',
  )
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
      contour(
        [
          [-73, 0, -7, -7],
          [-60, 9, -13, 0],
          [-51, 15, -16, 8],
          [-35, 20, -20, 18],
          [-21, 24, -22, 27],
          [-5, 26, -22, 34],
          [10, 26, -19, 42],
          [25, 25, -14, 50],
          [38, 22, -7, 58],
          [49, 19, 2, 58],
          [57, 14, 11, 50],
          [63, 9, 20, 43],
          [66, 0, 31, 31],
        ],
        back,
        0.72,
      ),
    ],
    m,
    body,
    'Torso',
  )
  const { head, jaw, express } = makeHead(body, m)
  const wings = [-1, 1].map((s) => makeWing(body, m, s))
  const legs = [-1, 1].map((s) => makeLeg(root, m, s))

  function pose(b) {
    const flying = b.state === 'flight'
    const push = flying ? (b.flight.push ?? 0) : 0
    const inAir = b.age - push
    const release = push ? 1 - smooth(0, b.flight.crouch, b.age) : 0
    const puff = release ? release * b.flight.display : b.display
    const flick = release ? release * b.flight.flick : b.flick
    const left = flying ? b.flight.duration - b.age : 0
    const settling = 1 - smooth(0, 0.155, b.sinceLanding)
    // The legs provide the initial impulse. Keep the wing open through
    // touchdown, then carry the last stroke smoothly into the fold.
    const opening = flying ? smooth(0, 0.14, inAir + 0.052) : 0
    const spread = Math.max(opening, settling, puff * (0.22 + 0.047 * Math.sin(b.age * 67)))
    const tuck = flying ? smooth(0, 0.134, inAir) * smooth(0.075, 0.265, left) : 0
    const brake = flying ? 1 - smooth(0.036, 0.255, left) : settling
    const reach = flying ? brake * smooth(0, 0.075, left) : 0
    const load =
      push > 0
        ? Math.sin(Math.PI * clamp(1 + inAir / b.flight.crouch)) ** 2
        : b.state === 'hop'
          ? Math.sin(Math.PI * clamp(b.age / 0.05)) ** 2
          : 0
    const compression = Math.sin(Math.PI * clamp(b.sinceLanding / 0.146)) ** 2
    const perch = b.support ?? b.site
    const support = flying ? b.flight.grip : perch
    const branch = support?.type === 'branch' || support?.type === 'palm'
    const rest = flying ? b.flight.source : b.site
    const balance =
      rest?.type === 'palm' && support?.type === 'palm'
        ? clamp((support.slope - rest.slope) * 0.62, -0.135, 0.135) * (flying ? release : 1)
        : 0
    const { phase, position, yaw } = b
    const gait = b.travel / strideLength
    const walking = b.state === 'walk' || b.state === 'retreat'
    const vigor = walking
      ? smooth(0, 0.25, b.speed)
      : release
        ? release * smooth(0, 0.25, b.flight.stride)
        : 0
    const pivot = release ? b.flight.pivot * release : b.pivot
    const stepPhase = (b.age + (release ? b.flight.age : 0)) * 33
    const bob = (0.5 - 0.5 * Math.cos(gait * Math.PI * 4)) * 0.004 * vigor
    const dip =
      b.state === 'peck' ? clamp(-b.headPitch / 0.78) ** 2 : release ? release * b.flight.dip : 0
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
    const crouch = 0.013 * load + 0.01 * compression + 0.006 * b.hopLift
    const breath = 0.00085 * Math.sin((b.time ?? 0) * 5.2) * (1 - dip) * (1 - spread)
    body.position.y = 0.085 + bob + dip * (slope - 0.014) - crouch + breath
    body.rotation.set(
      b.pitch + 0.92 * dip + 0.14 * load + 0.085 * vigor + 0.14 * puff,
      0,
      b.bank - balance,
    )
    // The neck opposes the roll and anticipates the next heading. Smooth the
    // return from a low foraging glance independently of the stance cycle.
    head.rotation.set(
      0.78 * dip - b.pitch * 0.65 + b.aim * (1 - dip) - 0.45 * puff,
      b.headYaw * (1 - dip),
      b.tilt * (1 - dip) - b.bank * 0.75 + balance,
    )
    head.position.set(
      0,
      0.055 - 0.004 * dip + 0.006 * puff,
      0.052 + 0.014 * dip + 0.003 * Math.cos(gait * Math.PI * 4) * vigor + 0.004 * opening,
    )
    jaw.rotation.x = 0.11 * 4 * dip * (1 - dip) + puff * (0.16 + 0.08 * Math.sin(b.age * 26))
    express(b.blink, puff, b.sleep > 0 || (b.night && b.site?.type === 'palm'))
    poseWings(wings, { phase, spread, tuck, brake, bank: b.bank, bound: b.bound })
    for (const { s, tail } of wings) {
      // Raise and fan the tail for a display, cup it in flight and steer into turns.
      tail.rotation.set(
        -0.29 -
          0.39 * dip -
          0.55 * b.pitch +
          spread * 0.055 * Math.sin(phase) +
          0.15 * brake +
          0.57 * puff +
          0.22 * flick +
          0.075 * vigor * Math.sin(gait * Math.PI * 4),
        -s * (0.045 * brake + 0.12 * puff) - 0.22 * b.bank,
        s * (0.08 + 0.51 * spread),
      )
    }

    for (const { s, thigh, shin, foot, fore, rear } of legs) {
      const cycle = (gait + (s === 1 ? 0.5 : 0)) % 1,
        stance = cycle < 0.54
      const u = stance ? cycle / 0.54 : (cycle - 0.54) / 0.46
      const stride = (stance ? 0.5 - u : -0.5 + smooth(0, 1, u)) * strideLength * 0.54 * vigor
      const pivotLift = 0.009 * pivot * Math.max(0, s * Math.sin(stepPhase)) * (1 - vigor)
      const lift = pivotLift + 0.014 * b.hopLift + (stance ? 0 : Math.sin(Math.PI * u) * 0.018 * vigor)
      const x = position.x + s * hipWidth * cos + stride * sin
      const z = position.z - s * hipWidth * sin + stride * cos
      let contact = 0
      if (branch) contact = -s * hipWidth * Math.cos(yaw - (support.yaw ?? yaw)) * (support.slope ?? 0)
      else if (!flying || release) {
        const y = support ? b.habitat.surface(x, z) : b.habitat.bed(x, z)
        contact = (y - position.y) * (flying ? release : 1 - b.hopLift)
      }

      // Aim both segments at the support, with the hock behind the ankle.
      // Fold the legs toward the belly and reach forward before landing.
      thigh.position.y = body.position.y - 0.017
      const dy = thigh.position.y - 0.0025 - lift - clamp(contact, -0.014, 0.014)
      const forward = stride + 0.013 * reach
      const d = clamp(Math.hypot(dy, forward), 0.012, upper + lower)
      const bend =
        Math.PI - Math.acos(clamp((upper ** 2 + lower ** 2 - d * d) / (2 * upper * lower), -1, 1))
      const hip =
        -Math.atan2(forward, dy) +
        Math.acos(clamp((upper ** 2 + d * d - lower ** 2) / (2 * upper * d), -1, 1))
      thigh.rotation.x = mixAngle(hip, 2.2, tuck)
      shin.rotation.x = mixAngle(-bend, -2.35, tuck)
      foot.rotation.x = -thigh.rotation.x - shin.rotation.x + 2.55 * tuck
      const gripWeight = flying
        ? inAir < 0.08
          ? 1 - smooth(-0.01, 0.08, inAir)
          : 1 - smooth(0, 0.074, left)
        : 1
      const grip = branch
        ? mixAngle(0.5 * tuck, clamp(0.01 / (support.radius ?? 0.016), 0.25, 0.95), gripWeight)
        : 0.5 * tuck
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
      brain.advance(time, player, u.solar?.value.y < 0)
      rig.pose(brain)
    },
    reset() {
      brain.reset()
      rig.pose(brain)
    },
  }
}
