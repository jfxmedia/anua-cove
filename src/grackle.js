import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { first } from './atmosphere.js'
import { foldingWing } from './grackle-fold.js'
import { poseWings } from './grackle-wings.js'
import { bathBlink, bodyScale, cheekDip, sipPitch } from './grackle-posture.js'
import { ShoreBird, birdHabitat } from './shore-bird.js'
import { residentProfiles, settleFlock } from './grackle-social.js'
import { clamp, smooth } from './coast.js'

const V = (x, y, z) => new T.Vector3(x, y, z)
const vertex = `
attribute vec3 pigment;
attribute float sheen;
varying vec3 p,n,c;
varying vec2 vane;
varying float iridescence;
void main(){
 p=(modelMatrix*vec4(position,1.)).xyz;
 // The telescoping neck stretches along only one local axis.
 mat3 axes=mat3(modelMatrix);
 vec3 scale2=vec3(dot(axes[0],axes[0]),dot(axes[1],axes[1]),dot(axes[2],axes[2]));
 n=normalize(axes*(normal/scale2));c=pigment;iridescence=sheen;vane=uv;
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`
function material(u) {
  const m = new T.ShaderMaterial({
    name: 'Grackle plumage',
    uniforms: { ...u, birdWet: { value: 0 } },
    side: T.DoubleSide,
    vertexShader: vertex,
    fragmentShader:
      first +
      `
 varying vec3 p,n,c;
 varying vec2 vane;
 varying float iridescence;
 uniform float birdWet;
 void main(){
  if(reflected && p.y<-.045)discard;
  vec3 N=normalize(n),v=normalize(cameraPosition-p);
  if(!gl_FrontFacing)N=-N;
  float incidence=max(0.,dot(N,sun));
  float light=visibility(p,N);
  vec3 halfRay=normalize(v+sun);
  float angle=sat(dot(N,halfRay));
  // The shaft and the chevron of barbs are fixed to each individual vane.
  // Fade fine detail before it becomes smaller than a screen pixel.
  float along=vane.y-1.;
  float offset=abs(vane.x);
  float barb=along*6.-offset*12.;
  float fine=1.-smoothstep(.75,3.1,fwidth(barb));
  float resolved=smoothstep(.5,1.,vane.y)*(1.-smoothstep(.20,.68,fwidth(vane.x)));
  float shaft=1.-smoothstep(.018,.09,offset);
  float fibre=resolved*(.21*shaft+.065*fine*sin(barb)-.11*offset*offset);
  // A thin reflective layer in the barbules changes colour with the
  // light-view angle. The tilt of each vane determines highlight strength.
  float facing=sat(dot(halfRay,v));
  // Negative sheen marks the cornea. Its tight wet highlight stays
  // neutral, while tilted feather vanes shift from steel blue to violet.
  float eye=max(-iridescence,0.);
  vec3 sheenColor=mix(vec3(.009,.046,.075),vec3(.066,.022,.118),smoothstep(.48,.97,facing));
  float gloss=pow(angle,12.);
  vec3 col=c*(ambient*(.55+.21*N.y)+direct*incidence*light);
  col+=max(iridescence,0.)*sheenColor*(.11*ambient+direct*light*incidence*(.09+.68*gloss));
  // Wet barbs darken and carry a narrower highlight. The bill, eye,
  // legs and fruit all have non-positive sheen and stay unchanged.
  float damp=birdWet*step(.001,iridescence);
  col*=(1.+fibre)*(1.-.34*damp);
  col+=direct*light*incidence*(gloss*.023+eye*pow(gloss,12.)*.36+damp*.09*gloss*gloss*gloss);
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
  const n = g.attributes.position.count,
    rgb = new Float32Array(n * 3),
    gloss = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    rgb.set(color, i * 3)
    gloss[i] = sheen
  }
  g.setAttribute('uv', new T.BufferAttribute(new Float32Array(n * 2), 2))
  g.setAttribute('pigment', new T.BufferAttribute(rgb, 3))
  g.setAttribute('sheen', new T.BufferAttribute(gloss, 1))
  return g
}
const black = [0.009, 0.012, 0.016],
  back = [0.012, 0.016, 0.022],
  headColor = [0.012, 0.011, 0.019],
  beak = [0.021, 0.024, 0.023],
  leg = [0.021, 0.021, 0.023]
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
function contour(rows, color, sheen, sides = 20) {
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
// Each station has a shaft and two edges. The root and tip close at
// single vertices. Vane coordinates travel with the articulated mesh.
function vane(steps, length, color, sheen, sample, spacing = (t) => t) {
  const vertices = [],
    indices = [],
    uv = []
  let prior
  for (let i = 0; i <= steps; i++) {
    const t = spacing(i / steps)
    const k = vertices.length / 3
    const end = !i || i === steps
    for (const side of end ? [0] : [-1, 0, 1]) {
      const v = sample(t, side)
      vertices.push(v.x, v.y, v.z)
      uv.push(side, 1 + t * length * 1000)
    }
    if (i === 1) indices.push(0, 1, 2, 0, 2, 3)
    else if (i === steps) indices.push(prior, k, prior + 1, prior + 1, k, prior + 2)
    else if (i > 1)
      for (let j = 0; j < 2; j++) {
        indices.push(prior + j, k + j, prior + j + 1, prior + j + 1, k + j, k + j + 1)
      }
    prior = k
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  tinted(g, color, sheen)
  g.attributes.uv.array.set(uv)
  const { pigment, sheen: gloss } = g.attributes
  for (let i = 1; i < pigment.count - 1; i++) {
    const edge = Math.abs(uv[2 * i])
    const shade = (1 - 0.26 * edge) * (0.8 + (0.2 * uv[2 * i + 1]) / (1 + length * 1000))
    pigment.setXYZ(i, color[0] * shade, color[1] * shade, color[2] * shade)
    gloss.setX(i, sheen * (1 - 0.35 * edge))
  }
  return g
}

// The shaft bows towards the narrow leading vane and twists toward the tip.
function feather(a, b, width, color, sheen, sweep = 0, camber = 0, shaft) {
  const along = b.clone().sub(a)
  const side = V(-along.z, 0, along.x).normalize()
  // Round the free tips. Preserve even spacing on the preening path
  // where the bill moves from one sample to the next.
  return vane(
    8,
    along.length(),
    color,
    sheen,
    (t, j) => {
      const arch = Math.sin(Math.PI * t)
      const w = width * Math.pow(arch, 0.52) * (0.69 + 0.38 * t)
      const p = a.clone().lerp(b, t)
      p.addScaledVector(side, j * w * (1 - j * sweep) + sweep * width * arch * 0.78)
      p.y += camber * arch + width * (0.21 - 0.17 * Math.abs(j) + 0.43 * j * sweep * (t - 0.25)) * arch
      if (!j) shaft?.push(p)
      return p
    },
    (t) => (shaft ? t : t * (1.68 - 0.68 * t)),
  )
}

// Short contour feathers follow the changing cross-section of the body.
// Their roots sit under the skin and the free tips lap the next row.
function plumage(rows, color, sheen, bands) {
  const parts = [contour(rows, color, sheen)]
  for (const [from, to, count] of bands) {
    for (let i = 0; i < count; i++) {
      const angle = (2 * Math.PI * (i + 0.5 * (from % 2))) / count
      const length = (rows[from][0] - rows[to][0]) * 0.001
      const shade = 0.87 + 0.1 * Math.sin(4.75 * i + from)
      parts.push(
        vane(5, length, color, sheen * shade, (t, j) => {
          const station = from + (to - from) * t
          const k = Math.floor(station),
            a = rows[k],
            b = rows[k + 1]
          const mix = (n) => a[n] + (b[n] - a[n]) * (station - k)
          const fan = Math.sin(Math.PI * t)
          const u = angle + (j * 3.65 * Math.sqrt(fan)) / count + 0.08 * t * Math.sin(2 * angle)
          const loft = -0.00065 + t * 0.00094 + fan * (0.00125 - 0.00052 * Math.abs(j))
          const x = (mix(1) * 0.001 + loft) * Math.sin(u)
          const y = (mix(2) + mix(3)) * 0.0005 + ((mix(3) - mix(2)) * 0.0005 + loft) * Math.cos(u)
          return V(x, y, mix(0) * 0.001)
        }),
      )
    }
  }
  return parts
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
    cap(0.0052, 0.397, 0.48, [0.55, 0.43, 0.11], -1),
    cap(0.0052, 0.48, 0.77, [0.78, 0.7, 0.35], -1),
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
    ...plumage(
      [
        [-31, 0, -7, -7],
        [-28, 10, -15, 2],
        [-23, 16, -19, 11],
        [-15, 20, -21, 17.5],
        [-5, 21.4, -21, 19.75],
        [4, 20.5, -20, 19.5],
        [10, 18.9, -19, 18],
        [16, 15.7, -16, 13.1],
        [21, 10.7, -12, 8.2],
        [25, 5.9, -8, 4.4],
        [27, 0, -3, -3],
      ],
      headColor,
      1,
      [
        [5, 3, 17],
        [4, 2, 16],
        [3, 1, 14],
      ],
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
      16,
    ),
  ]
  // Flattened black nares follow the sloping sides of the culmen.
  for (const s of [-1, 1]) {
    const nostril = ellipsoid([0, 0, 0], [0.00042, 0.00066, 0.00148], [0.003, 0.002, 0.003])
    nostril.rotateX(0.27)
    nostril.rotateY(-s * 0.2)
    nostril.translate(0.0041 * s, 0.00004, 0.029)
    features.push(nostril)
  }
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
        beak,
        0,
        12,
      ),
      // The tongue stays with the lower mandible during a gape.
      ellipsoid([0, 0.00028, 0.01], [0.0029, 0.0007, 0.01], [0.078, 0.025, 0.025]),
    ],
    m,
    jaw,
    'Lower bill',
  )

  // A tapered sleeve follows the back of the skull. The lower rings stay
  // buried in the breast, even at full extension of a feeding strike.
  const throat = joint(body, 0, 0.024, 0.035)
  const ruff = plumage(
    [
      [-9, 0, 0, 0],
      [-4, 17, -18, 17],
      [2, 21, -20, 20],
      [9, 20, -19, 20],
      [16, 19.5, -18, 21],
      [23, 18, -17, 21],
      [30, 16, -16, 18],
      [37, 11, -11, 11],
      [42, 0, 0, 0],
    ],
    headColor,
    0.86,
    [
      [6, 3, 16],
      [5, 2, 15],
    ],
  )
  for (const g of ruff) g.rotateX(-Math.PI / 2)
  mesh(ruff, m, throat, 'Throat')
  const up = V(0, 1, 0),
    axis = V(0, 0, 0)
  function express(blink = 0, puff = 0, asleep = false) {
    for (const close of lids) close(clamp(blink), asleep)
    axis.set(0, -0.003, -0.003).applyQuaternion(head.quaternion).add(head.position).sub(throat.position)
    throat.scale.set(1 + 0.09 * puff, axis.length() / 0.031, 1 + 0.17 * puff)
    throat.quaternion.setFromUnitVectors(up, axis.normalize())
  }
  express()
  return { head, jaw, express }
}

function makeWing(body, m, s) {
  const shoulder = joint(body, s * 0.024, 0.015, 0.029),
    elbow = joint(shoulder, s * 0.037, 0, -0.009),
    wrist = joint(elbow, s * 0.034, 0, -0.01)
  // Taper the leading edge from a deep shoulder to a narrow wrist.
  // Short scapulars overlap the shoulder and the inner flight feathers.
  const arm = contour(
    [
      [-9, 0, 0, 0],
      [-3, 11, -9, 8],
      [6, 16, -11, 10],
      [18, 17, -10, 11],
      [30, 15, -8, 9],
      [38, 14, -5, 6],
      [44, 0, 0, 0],
    ],
    back,
    0.74,
    12,
  )
  arm.rotateY((s * Math.PI) / 2).translate(0, 0, -0.011)
  // Lay the scapulars back along the folded arm. Keep the centreline of
  // the uppermost feather for the bill to follow as this shoulder moves.
  const scapulars = [arm],
    shaft = []
  const camber = [0, 0.002, 0.0048, 0.0053, 0.0047, 0.0024]
  for (let i = 0; i < camber.length; i++) {
    scapulars.push(
      feather(
        V(s * 0.004, 0.007, -0.029 + i * 0.006),
        V(s * (0.037 + i * 0.001), 0.004, -0.038 + i * 0.0069),
        0.0073,
        back,
        0.72,
        s * 0.12,
        camber[i],
        i === 0 ? shaft : undefined,
      ),
    )
  }
  const mantle = mesh(scapulars, m, shoulder, 'Wing shoulder')
  const forearm = contour(
    [
      [-6, 0, 0, 0],
      [1, 17, -7, 8],
      [14, 19, -8, 9],
      [26, 16, -6, 7],
      [34, 12, -5, 5],
      [39, 0, 0, 0],
    ],
    back,
    0.68,
    12,
  )
  forearm.rotateY((s * Math.PI) / 2).translate(0, 0, -0.009)
  const secondary = [forearm]
  // The inner secondaries reach back in towards the body. Let them
  // overlap the elbow during the wrist reversal.
  for (let i = 1; i <= 5; i++)
    secondary.push(
      feather(
        V(-s * 0.002 * i, 0, -0.009),
        V(s * (0.009 - 0.008 * i), -0.002, -0.052 + 0.00032 * i * i),
        0.01,
        black,
        0.65,
      ),
    )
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
      feather(
        V(x, 0.007, 0.002),
        V(x + s * 0.007, 0.002, -0.036 + 0.001 * i),
        0.0065,
        back,
        0.8,
        0,
        0.004,
      ),
    )
  }
  const inner = mesh(secondary, m, elbow, 'Secondary feathers')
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
  const outer = mesh(primary, m, wrist, 'Primary feathers')

  // Six graduated rectrices on each side. The broad inner pair cover
  // the centre seam even when the tail opens in display.
  const tail = joint(body, 0, 0.004, -0.052)
  const vanes = []
  for (let i = 0; i < 6; i++) {
    const length = 0.11 - 0.0015 * i - 0.00056 * i * i
    const width = i === 0 ? 0.011 : 0.0072
    vanes.push(
      vane(
        12,
        length,
        black,
        0.65,
        (u, j) => {
          const arch = Math.sin(u * Math.PI)
          const edge = width * Math.pow(arch, 0.45)
          return V(
            s * (i * 0.001 + (0.001 + i * 0.0022) * u) + j * edge,
            0.0008 * arch * (1 - Math.abs(j)) - 0.00042 * i * u,
            -length * u,
          )
        },
        (t) => Math.sin(t * Math.PI * 0.5),
      ),
    )
  }
  mesh(vanes, m, tail, 'Tail')
  const wing = { s, shoulder, elbow, wrist, tail, shaft }
  wing.fanFeathers = foldingWing(wing, [mantle, inner, outer])
  return wing
}

const upper = 0.04,
  lower = 0.036,
  hipWidth = 0.014,
  strideLength = 0.122
// Continuous tapered joints and a hooked claw. A single ring follows
// each pad or bend, with a darker tip on the last two segments.
function digit(x, z) {
  const path = [
    [-0.06, 0, 0],
    [0, 0, 1.75],
    [0.26, -0.62, 1.29],
    [0.46, -0.87, 1.47],
    [0.65, -0.91, 1.05],
    [0.77, -1.09, 1.22],
    [0.87, -0.9, 0.76],
    [0.95, -1.31, 0.45],
    [1, -2.45, 0],
  ]
  const length = Math.hypot(x, z)
  const g = contour(
    path.map(([t, y, r]) => [length * t, r, y - r, y + r]),
    leg,
    0,
    8,
  )
  g.rotateY(Math.atan2(x, z))
  const { pigment } = g.attributes
  for (let i = pigment.count - 17; i < pigment.count; i++) pigment.setXYZ(i, 0.009, 0.009, 0.012)
  return g
}

function makeLeg(root, m, s) {
  const thigh = joint(root, s * hipWidth, 0.069, 0),
    shin = joint(thigh, 0, -upper, 0),
    foot = joint(shin, 0, -lower, 0)
  mesh(
    [
      ellipsoid([0, -0.004, 0], [0.009, 0.015, 0.009], black, 0.48),
      tapered(V(0, 0, 0), V(0, -upper, 0), 0.004, 0.00245, leg),
      ellipsoid([0, -upper, 0], [0.00315, 0.0034, 0.0033], leg),
    ],
    m,
    thigh,
    'Upper leg',
  )
  const ankle = contour(
    [
      [-2, 0, 0, 0],
      [0, 3.1, -3, 3],
      [3, 2.55, -2.55, 2.55],
      [17, 2.15, -2.2, 2.2],
      [31, 1.9, -1.9, 1.9],
      [35, 2.4, -2.2, 2.4],
      [37, 2, -1.6, 1.6],
      [38, 0, 0, 0],
    ],
    leg,
    0,
    10,
  )
  ankle.rotateX(Math.PI / 2)
  mesh([ankle], m, shin, 'Tarsus')
  const fore = mesh([digit(-10, 17), digit(0, 20), digit(10, 17)], m, foot, 'Fore toes')
  const rear = mesh([digit(0, -14)], m, foot, 'Hallux')
  return { s, thigh, shin, foot, fore, rear }
}

const mixAngle = (a, b, t) => a + (b - a) * t
// Keep the original male as the reference. In females the back and
// primaries are darker than the warm breast, and the tail is shorter
// even after allowing for the smaller body. Preserve eyes and bare skin.
function dress(root, profile) {
  const female = profile?.sex === 'female'
  const variation = Math.sin((profile?.id ?? 0) * 2.4)
  const size = bodyScale(profile)
  root.scale.setScalar(size)
  if (!female && !variation) return size
  root.traverse((part) => {
    if (!part.isMesh) return
    if (part.name === 'Tail') part.scale.z = (female ? 0.83 : 1) + 0.038 * variation
    const { pigment, sheen, position } = part.geometry.attributes
    for (let i = 0; i < sheen.count; i++) {
      if (sheen.getX(i) <= 0) continue
      if (female) {
        const breast = part.name === 'Torso' ? 1 - smooth(-0.02, 0.024, position.getY(i)) : 0
        const tone = pigment.getX(i) * (1 + 0.15 * variation + 0.65 * breast)
        pigment.setXYZ(i, 4.5 * tone, 2.85 * tone, 1.86 * tone)
      }
      sheen.setX(i, sheen.getX(i) * (female ? 0.12 : 1 + 0.13 * variation))
    }
  })
  return size
}

export function grackleRig(world, u, perches = [], shareCrop = false, profile = {}) {
  const m = material(u),
    root = joint(world),
    body = joint(root, 0, 0.085, 0)
  root.name = 'Carib grackle'
  const breast = plumage(
    [
      [-73, 0, -6, -6],
      [-64, 8, -12, 1],
      [-53, 14, -16, 10],
      [-40, 18, -19, 18],
      [-26, 22, -22, 24],
      [-12, 25, -23, 31],
      [1, 26.5, -22, 36],
      [15, 27, -19, 40],
      [27, 26, -14, 44],
      [38, 23.5, -8, 45],
      [47, 20, -1, 41],
      [54, 15, 6, 36],
      [59, 9, 12, 30],
      [62, 0, 22, 22],
    ],
    back,
    0.75,
    [
      [11, 9, 15],
      [10, 8, 17],
      [9, 7, 18],
      [8, 6, 18],
      [7, 5, 17],
      [6, 4, 16],
      [5, 3, 15],
      [4, 2, 14],
      [3, 1, 12],
    ],
  )
  mesh(breast, m, body, 'Torso')
  const { head, jaw, express } = makeHead(body, m)
  const wings = [-1, 1].map((s) => makeWing(body, m, s))
  const legs = [-1, 1].map((s) => makeLeg(root, m, s))
  const size = dress(root, profile)

  const bunches = shareCrop
    ? []
    : perches.filter((site) => site.fruit).map((site) => seaGrapes(site, world, m))
  const morsel =
    bunches.length || shareCrop
      ? mesh([ellipsoid([0, 0, 0], [0.003, 0.0024, 0.0044], [0.36, 0.095, 0.09])], m, head, 'Fruit pulp')
      : null
  const gaze = new T.Euler(0, 0, 0, 'YXZ')
  const sweep = new T.Euler(0, 0, 0, 'ZYX')
  const sight = new T.Quaternion()
  const correction = new T.Vector3()
  // Groom a raised shoulder by drawing the closed bill out along the
  // shaft. Lift and open it during recovery. For sleep, nestle the bill
  // just inside the same feather layer and keep both feet gripping.
  const target = new T.Vector3()
  function reachShoulder(side, weight, rest, age) {
    const { shoulder, shaft } = wings[side === 1 ? 1 : 0]
    const cycle = age * 14.6 + 0.56 * Math.sin(5 * age)
    const pull = 0.5 - 0.5 * Math.cos(cycle)
    const lift = Math.max(0, -Math.sin(cycle))
    const groom = weight * (1 - rest)
    shoulder.rotation.z -= side * (0.14 + 0.032 * lift) * groom
    // Choose a point between neighbouring vertices on the moving shaft.
    const t = mixAngle(0.35 + 0.51 * pull, 0.64, rest) * (shaft.length - 1)
    const i = Math.floor(t)
    target
      .lerpVectors(shaft[i], shaft[i + 1], t - i)
      .applyQuaternion(shoulder.quaternion)
      .add(shoulder.position)
    target.y += 0.009 * lift * (1 - rest) - 0.00165 * rest
    target.x -= side * 0.0006 * rest

    const pitch = 0.57 + 0.05 * rest - 0.06 * lift * (1 - rest)
    const yaw = side * (2.94 + 0.02 * rest)
    const roll = -side * (0.36 + 0.17 * rest)
    sight.setFromEuler(gaze.set(pitch, yaw, roll))
    correction.set(0, -0.006, 0.05).applyQuaternion(sight)
    head.position.lerp(target.sub(correction), weight)
    // Pass above the folded wing on the way in and out. Interpolate the
    // yaw explicitly so an opposite glance cannot send the bill through
    // the back of the neck on the shortest quaternion arc.
    const arc = 4 * weight * (1 - weight)
    head.position.y += 0.006 * arc
    gaze.setFromQuaternion(head.quaternion)
    gaze.x = mixAngle(gaze.x, pitch, weight) - 0.19 * arc
    gaze.y = mixAngle(gaze.y, yaw, weight)
    gaze.z = mixAngle(gaze.z, roll, weight)
    head.quaternion.setFromEuler(gaze)
    jaw.rotation.x = mixAngle(jaw.rotation.x, (0.025 + 0.13 * lift) * (1 - rest), weight)
  }

  function pose(b) {
    const flying = b.state === 'flight'
    const push = flying ? (b.flight.push ?? 0) : 0
    const inAir = b.age - push + (flying && b.flight.diverted ? 0.2 : 0)
    const release = push ? 1 - smooth(0, b.flight.crouch, b.age) : 0
    const preen = release ? release * (b.flight.preen ?? 0) : (b.preen ?? 0)
    const restWeight = smooth(0, 1, b.sleep) * (flying ? release : 1)
    const grooming = Math.abs(preen) * (1 - restWeight)
    const puff = release ? release * b.flight.display : b.display
    const flick = release ? release * b.flight.flick : b.flick
    const bite = release ? release * b.flight.bite : b.bite
    const swallow = release ? release * b.flight.swallow : b.swallow
    const gape = release ? release * b.flight.gape : b.gape
    // Carry the interrupted pose into the launch crouch. Only the
    // feather wetness persists through the climb.
    const source = release ? b.flight : b
    const weight = flying ? release : 1
    const rake = (source.rake ?? 0) * weight
    const drink = (source.drink ?? 0) * weight
    const bathe = (source.bathe ?? 0) * weight
    const flutter = (source.flutter ?? 0) * weight
    const call = b.call ?? 0
    const shake = (source.shake ?? 0) * weight
    const waterDepth = (source.waterDepth ?? 0) / size
    const bathPhase = source.bathPhase ?? 0
    const stroke = 2 * Math.PI * bathPhase
    const dunk = cheekDip(flutter, bathPhase)
    const toss = flutter * Math.max(0, -Math.sin(stroke))
    const twist = shake * Math.sin((b.time ?? 0) * 61)
    const roll = 0.13 * flutter * Math.sin(stroke + 0.75) + 0.21 * twist
    m.uniforms.birdWet.value = b.wet ?? 0
    const left = flying ? b.flight.duration - b.age : 0
    const elapsed = b.sinceLanding
    const landing = b.landing && elapsed < b.landing.duration ? b.landing : null
    const settled = landing
      ? smooth(landing.duration - 0.13, landing.duration, elapsed)
      : smooth(0, 0.145, elapsed)
    // When a rib forced the wings shut, lift the shoulders only after
    // contact. An ordinary touchdown carries the last stroke into a fold.
    const reopen = landing ? smooth(0, 0.103, elapsed) : 0
    const balancing = landing ? smooth(0, 0.046, elapsed) * (flying ? release : 1) : 0
    const settling = (1 - (b.landingFold ?? 0) * (1 - reopen)) * (1 - settled)
    const rock = landing ? 0.065 * landing.effort * Math.sin(34 * elapsed) * (1 - settled) : 0
    const opening = flying ? smooth(0, 0.14, inAir + 0.052) : 0
    const spread = Math.max(opening, settling, puff * (0.22 + 0.047 * Math.sin(b.age * 67)))
    const fan = Math.max(spread, 1 - settled, flutter * 0.55)
    const tuck = flying ? smooth(0, 0.134, inAir) * smooth(0.075, 0.265, left) : 0
    const brake = flying ? 1 - smooth(0.036, 0.255, left) : 1 - settled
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
    const walking = b.state === 'walk' || b.state === 'retreat' || b.state === 'wade'
    // The short approach to water ends with both feet planted. Shorten
    // the final step before the bill starts down or the breast settles.
    const plant = b.state === 'wade' && b.bankVisit
      ? smooth(0, 0.11, b.age) * smooth(0, 0.05, Math.abs(b.bankVisit.toe - position.x))
      : 1
    const vigor = walking
      ? smooth(0, 0.25, b.speed) * plant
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
          (b.habitat.bed(position.x + size * (0.068 * sin + 0.012 * rake * cos),
            position.z + size * (0.068 * cos - 0.012 * rake * sin)) -
            position.y) / size,
          -0.014,
          0.014,
        )
      : 0
    const crouch =
      0.013 * load +
      0.01 * compression +
      0.006 * b.hopLift +
      0.004 * bite +
      0.005 * grooming +
      0.014 * drink +
      0.034 * bathe +
      0.007 * dunk +
      0.016 * restWeight
    const breath = 0.00085 * Math.sin((b.time ?? 0) * 5.2) * (1 - dip) * (1 - spread)
    body.position.y = 0.085 + bob + dip * (slope - 0.014) - crouch + breath
    body.rotation.set(
      b.pitch +
        rock +
        0.92 * dip +
        0.14 * load +
        0.085 * vigor +
        0.14 * puff +
        (0.82 - 5.5 * waterDepth) * drink +
        0.12 * bathe +
        0.28 * dunk -
        0.14 * toss +
        0.32 * bite -
        0.13 * swallow,
      -0.09 * twist,
      b.bank - balance - 0.066 * preen * (1 - restWeight) + roll,
    )
    // At a stream edge the toes step downhill while the long primaries
    // and tail still reach over the bank. Lift the rump just enough to
    // clear the folded hand, then solve the tail against its own reach.
    let tailLimit = -Infinity
    let uphill = 0
    if (b.bankVisit || (release && b.flight.waterDepth !== undefined)) {
      const behind = (d) =>
        (b.habitat.bed(position.x - sin * d * size, position.z - cos * d * size) - position.y) / size
      const rise = behind(0.11)
      uphill = flutter * smooth(0, 0.044, rise)
      const pitch = Math.asin(clamp((rise + 0.031 - body.position.y) / 0.11, 0, 0.48))
      body.rotation.x += weight * Math.max(0, pitch - body.rotation.x)
      const length = 0.11 * wings[0].tail.scale.z
      const base = body.position.y + 0.004 + 0.052 * Math.sin(body.rotation.x)
      tailLimit = Math.asin(clamp((behind(0.052 + length) + 0.01 - base) / length, -1, 0.85)) -
        body.rotation.x
    }
    // One hold and thrust per footfall. During the hold the neck gives
    // up exactly the distance the feet have carried the body. The shorter
    // thrust brings the eyes ahead of the next step without a backward jerk.
    const step = (gait * 2) % 1
    const advance = (smooth(0.26, 0.74, step) - step) * strideLength * 0.5
    const steady = vigor * (1 - 0.65 * pivot)
    const inspect = (1 - dip) * (1 - spread)
    const glance = b.headYaw * (1 - dip)
    const cock = Math.sin(glance) * inspect
    head.position.set(
      0.004 * cock + 0.01 * rake,
      0.055 - 0.004 * dip + 0.006 * puff + 0.004 * steady - 0.88 * bob,
      0.052 + 0.014 * dip + advance * steady + 0.004 * opening - 0.003 * cock * cock,
    )
    // Express the gaze relative to the horizon, then solve for the local
    // neck rotation. A turned head can stay level even through a hard bank.
    gaze.set(
      1.7 * dip + 0.35 * b.pitch + b.aim * (1 - dip) - 0.31 * puff + 0.14 * load + 0.02 * vigor,
      glance - 0.1 * rake,
      b.tilt * (1 - dip) + 0.22 * b.bank + 0.27 * rake,
    )
    const feeding = bite + swallow
    gaze.x = mixAngle(gaze.x, 0.55, bite) - 0.54 * swallow
    gaze.y *= 1 - feeding
    gaze.z *= 1 - feeding
    gaze.x = mixAngle(gaze.x, sipPitch, drink) - 0.22 * call
    gaze.x = mixAngle(gaze.x, 0.35, dunk) - 0.59 * toss
    gaze.y = gaze.y * (1 - drink) * (1 - flutter) - 0.17 * twist
    gaze.z = gaze.z * (1 - drink) + 0.65 * roll
    sight.setFromEuler(gaze)
    head.quaternion.copy(body.quaternion).invert()
    if (b.anchor) {
      const { x, y, z } = b.anchor
      const dx = x - position.x,
        dz = z - position.z
      correction.set(dx * cos - dz * sin, y - position.y, dx * sin + dz * cos)
      correction.clampLength(0, 0.008).applyQuaternion(head.quaternion)
      head.position.addScaledVector(correction, 0.8 * inspect * (1 - b.sleep))
    }
    if (bite) {
      // Solve backwards from the front of the berry to the base of the
      // bill, then to the neck. Keep both feet on the branch.
      correction.set(0, -0.006, 0.05).applyQuaternion(sight).negate()
      correction.y += berryY / size - body.position.y
      correction.z += (berryZ - 0.006) / size
      head.position.lerp(correction.applyQuaternion(head.quaternion), bite)
    }
    if (drink) {
      // Solve the upper bill onto the water 8 cm ahead of the feet.
      // The fixed world target also lets the smaller birds reach it.
      correction.set(0, -0.006, 0.05).applyQuaternion(sight).negate()
      correction.y += waterDepth - 0.003 / size - body.position.y
      correction.z += 0.08 / size
      head.position.lerp(correction.applyQuaternion(head.quaternion), drink)
    }
    if (dunk) {
      // Roll the breast and lower the cheek into the water, then
      // throw the head back as the cupped hands rise.
      correction.set(0, Math.max(0.034, waterDepth + 0.01) - body.position.y, 0.075)
      head.position.lerp(correction.applyQuaternion(head.quaternion), dunk)
    }
    head.position.y += 0.005 * swallow
    head.quaternion.multiply(sight)
    for (const { site, berry } of bunches) berry.visible = b.ripe(site, b.time ?? 0)
    if (morsel) {
      const elapsed = b.age - b.feedAt
      morsel.visible = !!b.site?.fruit && elapsed >= 0.17 && elapsed < 0.52 && !b.ripe(b.site, b.time)
      if (morsel.visible) {
        const drawIn = smooth(0.35, 0.52, elapsed)
        morsel.position.set(0, -0.008, 0.048 - 0.023 * drawIn)
        morsel.scale.setScalar(1 - drawIn)
      }
    }
    jaw.rotation.x =
      0.18 * gape + 0.11 * 4 * dip * (1 - dip) + puff * (0.16 + 0.08 * Math.sin(b.age * 26)) +
      0.055 * drink + 0.29 * call
    poseWings(wings, {
      phase, spread, tuck, brake, bank: b.bank, bound: b.bound, balancing, flutter, bathPhase,
    })
    // Sweep the cupped wings forward into the stream, away from the
    // rising bed behind the feet. Apply the correction in torso space
    // so each joint still follows the authored stroke on either bank.
    if (uphill) {
      for (const { shoulder, s } of wings) {
        sweep.set(0.6 * uphill, -1.25 * s * uphill, 0.12 * s * uphill)
        shoulder.quaternion.premultiply(sight.setFromEuler(sweep))
      }
    }
    if (grooming || restWeight) {
      const side = preen < 0 ? -1 : 1
      reachShoulder(side, grooming + restWeight, restWeight, b.age + (release ? b.flight.age : 0))
    }
    express(
      Math.max(b.blink, bathBlink(dunk)),
      puff + 0.34 * restWeight + 0.75 * call + 0.32 * swallow + 0.38 * bathe + 0.46 * shake,
      b.sleep > 0 || (b.night && b.site?.type === 'palm'),
    )
    for (const { s, tail } of wings) {
      // Follow the rump into a peck so the wing tips stay over the tail.
      // Fan for a display, cup in flight and steer into turns.
      tail.rotation.set(
        -0.29 -
          0.045 * dip -
          0.55 * b.pitch +
          fan * 0.055 * Math.sin(phase) +
          0.15 * brake -
          2.5 * rock +
          0.57 * puff +
          0.22 * flick +
          0.09 * restWeight +
          0.19 * bathe + 0.26 * toss +
          0.075 * vigor * Math.sin(gait * Math.PI * 4),
        -s * (0.045 * brake + 0.055 * puff + 0.046 * bathe) - 0.22 * b.bank - 0.21 * twist,
        s * (0.17 + 0.42 * fan),
      )
      if (tailLimit > tail.rotation.x) tail.rotation.x += weight * (tailLimit - tail.rotation.x)
    }

    for (const { s, thigh, shin, foot, fore, rear } of legs) {
      const cycle = (gait + (s === 1 ? 0.5 : 0)) % 1,
        stance = cycle < 0.54
      const u = stance ? cycle / 0.54 : (cycle - 0.54) / 0.46
      const stride = (stance ? 0.5 - u : -0.5 + smooth(0, 1, u)) * strideLength * 0.54 * vigor
      const pivotLift = 0.009 * pivot * Math.max(0, s * Math.sin(stepPhase)) * (1 - vigor)
      const lift = pivotLift + 0.014 * b.hopLift + (stance ? 0 : Math.sin(Math.PI * u) * 0.018 * vigor)
      const x = position.x + size * (s * hipWidth * cos + stride * sin)
      const z = position.z + size * (-s * hipWidth * sin + stride * cos)
      let contact = 0
      if (branch) contact = -s * hipWidth * Math.cos(yaw - (support.yaw ?? yaw)) * (support.slope ?? 0)
      else if (!flying || release) {
        const y = support ? b.habitat.surface(x, z) : b.habitat.bed(x, z)
        contact = ((y - position.y) / size) * (flying ? release : 1 - b.hopLift)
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

// Fruit hangs from a surveyed shoot. Keep the accessible ripe drupe a
// separate mesh so a successful bite can deplete just that feeding spot.
const berryY = 0.086,
  berryZ = 0.115
function seaGrapes(site, world, m) {
  const base = joint(world, site.x, site.y, site.z)
  base.rotation.y = site.yaw
  const stem = [0.12, 0.09, 0.024]
  const anchor = V(site.fruit.x - site.x, site.fruit.y - site.y, site.fruit.z - site.z).applyAxisAngle(
    V(0, 1, 0),
    -site.yaw,
  )
  const top = V(0.003, 0.121, berryZ + 0.013)
  const parts = [
    tapered(anchor, top, 0.0022, 0.0017, stem),
    tapered(top, V(-0.002, 0.023, berryZ + 0.013), 0.0017, 0.0006, stem),
  ]
  const colors = [
    [0.067, 0.016, 0.046],
    [0.16, 0.034, 0.04],
    [0.19, 0.152, 0.022],
    [0.16, 0.229, 0.037],
  ]
  for (let i = 0; i < 15; i++) {
    const a = i * 2.4
    const x = 0.013 * Math.sin(a),
      y = 0.119 - 0.0065 * i,
      z = berryZ + 0.013 + 0.013 * Math.cos(a)
    // Leave a channel open on the bill side for the ripe fruit.
    if (z < berryZ + 0.009 && Math.abs(y - berryY) < 0.019) continue
    const r = 0.0086 + 0.00075 * Math.cos(i)
    parts.push(ellipsoid([x, y, z], [r, r * 1.09, r], colors[Math.floor(i / 4)]))
  }
  mesh(parts, m, base, 'Sea grape cluster')
  const berry = mesh(
    [ellipsoid([0, 0, 0], [0.009, 0.0096, 0.009], [0.089, 0.015, 0.05])],
    m,
    base,
    'Ripe sea grape',
  )
  berry.position.set(0, berryY, berryZ)
  return { site, berry }
}

export function createShoreBird(world, u, colliders, branches, swash, trunks, canopy, count) {
  const habitat = birdHabitat(colliders, branches, undefined, { trunks, canopy, spring: swash.spring })
  const level = (x, z, t) => swash.level(x, z, t)
  const birds = residentProfiles(count).map((p) => new ShoreBird(habitat, level, p.seed, p))
  const rigs = birds.map((b, i) => grackleRig(world, u, habitat.perches, i > 0, b.profile))
  const [brain, peer = null] = birds
  const [rig, companion = null] = rigs
  // Use each resident's actual position now that the flock can spread
  // across both beaches. Keep the whole group awake near any one bird.
  // Retain the actual perches, depleted fruit and learned food patches.
  let distant = false
  function suspend(value) {
    distant = value
    for (const r of rigs) r.root.visible = !value
    for (const b of birds) {
      b.voice = null
      b.call = 0
      b.answerAt = Infinity
      b.splashAt = -Infinity
    }
  }
  function pose() {
    for (let i = 0; i < birds.length; i++) rigs[i].pose(birds[i])
  }
  function reset() {
    if (distant) suspend(false)
    for (const b of birds) b.reset()
    settleFlock(birds)
    pose()
  }
  settleFlock(birds)
  pose()
  return {
    habitat,
    birds,
    rigs,
    brain,
    rig,
    peer,
    companion,
    // Register stable world-space actors here. Other grackles have their own social cues.
    largeAnimals: habitat.largeAnimals,
    get active() { return !distant },
    reset,
    step(time, player, hour) {
      if (brain.time !== null && time < brain.time - 1e-9) reset()
      const limit = distant ? 90 : 100
      if (birds.every(({ position: p }) => (player.x - p.x) ** 2 + (player.z - p.z) ** 2 > limit ** 2)) {
        if (!distant) suspend(true)
        return
      }
      if (distant) {
        suspend(false)
        // Resume at the island clock without replaying old wingbeats,
        // calls or water impacts. Fresh arrivals still choose their roost.
        if (brain.time !== null) {
          // Preserve each resident's remaining silence across a long absence.
          const elapsed = time - brain.time
          for (const b of birds) b.nextCall += elapsed
          brain.time = time
        }
      }
      brain.advance(time, player, u.solar?.value.y < 0, hour)
      pose()
    },
  }
}
