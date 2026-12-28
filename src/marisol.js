import * as T from 'three'
import { changedItems } from './dynamic-attributes.js'
import { uniform } from './atmosphere.js'

const { sin, cos, atan2, hypot, sqrt, exp, PI } = Math
const eyeX = -1.509
const eyeY = 0.486
const draft = 0.174
const centerX = -12.2
const centerZ = -7.75

// Half-cosine spacing favours the ends of the rope, where it turns
// around the trunk and through the bow eye. Reuse the same mesh throughout.
function painter(anchor) {
  const points = []
  const radius = anchor.radius + 0.009
  const angle = 0.63
  const wraps = 64
  for (let i = -wraps; i <= 0; i++) {
    const a = angle + (i * PI) / 16
    points.push(
      new T.Vector3(anchor.x + radius * cos(a), anchor.y + i * 0.001, anchor.z + radius * sin(a)),
    )
  }
  const tie = points.at(-1)
  const spans = 48
  for (let i = 0; i < spans + 16; i++) points.push(new T.Vector3())
  const sides = 8
  const geometry = new T.BufferGeometry()
  const vertices = points.length * (sides + 1)
  const position = new T.BufferAttribute(new Float32Array(vertices * 3), 3)
  const normal = new T.BufferAttribute(new Float32Array(vertices * 3), 3)
  const uv = [],
    shade = [],
    index = []
  for (let i = 0; i < points.length; i++) {
    for (let j = 0; j <= sides; j++) {
      const k = i * (sides + 1) + j
      if (i && j) index.push(k - sides - 2, k - sides - 1, k, k - sides - 2, k, k - 1)
      uv.push((2184 + 368 * (1 - Math.abs((i % 6) / 3 - 1))) / 2560, (1672 + (368 * j) / sides) / 2560)
      shade.push(0.83, 0.68, 0.49)
    }
  }
  geometry.setAttribute('position', position.setUsage(T.DynamicDrawUsage))
  geometry.setAttribute('normal', normal.setUsage(T.DynamicDrawUsage))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('shade', new T.Float32BufferAttribute(shade, 3))
  geometry.setIndex(index)
  const tangent = new T.Vector3(),
    side = new T.Vector3(),
    up = new T.Vector3()
  const eye = new T.Vector3()
  function update(matrix, length) {
    eye.set(eyeX, eyeY, 0).applyMatrix4(matrix)
    // Parabolic approximation to a slack catenary. The same length of
    // line hangs farther down as the bow drifts in towards the tree.
    const chord = tie.distanceTo(eye)
    const sag = sqrt(Math.max(0, 0.375 * chord * (length - chord)))
    for (let i = 1; i <= spans; i++) {
      const t = 0.5 - 0.5 * cos((i * PI) / spans)
      const p = points[wraps + i].lerpVectors(tie, eye, t)
      p.y -= 4 * sag * t * (1 - t)
    }
    for (let i = 1; i <= 16; i++) {
      const a = (i * 2 * PI) / 16
      points[wraps + spans + i]
        .set(eyeX - 0.026 + 0.026 * cos(a), eyeY + 0.026 * sin(a), (-0.009 * i) / 16)
        .applyMatrix4(matrix)
    }
    up.set(0, 1, 0)
    for (let i = 0, k = 0; i < points.length; i++) {
      const p = points[i]
      tangent.subVectors(points[i + 1] || p, points[i - 1] || p).normalize()
      side.crossVectors(up, tangent).normalize()
      up.crossVectors(tangent, side)
      for (let j = 0; j <= sides; j++, k++) {
        const a = (2 * PI * j) / sides
        const n = cos(a),
          b = sin(a)
        const x = n * side.x + b * up.x,
          y = n * side.y + b * up.y,
          z = n * side.z + b * up.z
        normal.setXYZ(k, x, y, z)
        position.setXYZ(k, p.x + 0.012 * x, p.y + 0.012 * y, p.z + 0.012 * z)
      }
    }
    changedItems(position, vertices)
    changedItems(normal, vertices)
    geometry.computeBoundingSphere()
  }
  return { tie, geometry, update }
}

// +X runs from bow to stern. A short, light hull rides the average
// surface over its waterplane, smoothing out ripples shorter than the beam.
export function flotation(body, tie, water) {
  const yaw = 0.37
  const dx = centerX + eyeX * cos(yaw) - tie.x
  const dz = centerZ - eyeX * sin(yaw) - tie.z
  const reach = hypot(dx, dz)
  const bearing = atan2(-dz, dx)
  const length = hypot(reach, tie.y - eyeY + draft) + 0.085
  const collider = { kind: 'boat', x: centerX, z: centerZ, rx: 1.59, rz: 0.56, a: yaw, travel: 0.7 }
  const eye = new T.Vector3()
  let last = -Infinity
  function update(t) {
    if (t === last) return false
    const dt = t - last
    last = t
    const reset = dt <= 0 || dt > 0.35
    const turn = 0.032 * sin(0.49 * t) + 0.018 * sin(0.83 * t)
    const a = yaw + turn + 0.071 * sin(0.59 * t + 0.4)
    const c = cos(a),
      s = sin(a)
    const heading = bearing + turn
    // Incoming water carries the bow back towards shore and slackens
    // the line. Longer cross-drift swings it on an arc around the palm.
    const surge = -0.19 * water.level(centerX, centerZ, t)
    const range = reach + 0.024 * sin(0.82 * t) + surge
    const x = tie.x + range * cos(heading) - eyeX * c
    const z = tie.z - range * sin(heading) + eyeX * s
    const level = (u, v) => water.level(x + u * c + v * s, z - u * s + v * c, t)
    const fore = level(-0.98, 0),
      aft = level(0.98, 0)
    const port = level(0, -0.36),
      starboard = level(0, 0.36)
    const y = (2 * level(0, 0) + fore + aft + port + starboard) / 6 - draft
    const pitch = Math.atan((aft - fore) / 1.96)
    const roll = Math.atan((port - starboard) / 0.72)
    const tilt = reset ? 1 : 1 - exp(-dt * 7)
    body.position.set(x, body.position.y + (y - body.position.y) * (reset ? 1 : 1 - exp(-dt * 14)), z)
    body.rotation.set(
      body.rotation.x + (roll - body.rotation.x) * tilt,
      a,
      body.rotation.z + (pitch - body.rotation.z) * tilt,
      'YZX',
    )
    // Correct surge along the mooring, preserving the wave-driven vertical motion.
    body.updateMatrix()
    eye.set(eyeX, eyeY, 0).applyMatrix4(body.matrix)
    const limit = sqrt(Math.max(0, length ** 2 - (eye.y - tie.y) ** 2))
    const distance = hypot(eye.x - tie.x, eye.z - tie.z)
    if (distance > limit) {
      body.position.x += (eye.x - tie.x) * (limit / distance - 1)
      body.position.z += (eye.z - tie.z) * (limit / distance - 1)
      body.updateMatrix()
    }
    collider.x = body.position.x
    collider.z = body.position.z
    collider.a = a
    collider.top = body.position.y + 0.58
    collider.bottom = body.position.y
    return true
  }
  return {
    collider,
    length,
    update,
    reset() {
      last = -Infinity
    },
  }
}

// Clip the hull/rope bounding sphere swept away from the light against
// all six mirror planes. At t=0 it covers the geometry itself; the
// unbounded ray includes shadows on any receiver, including distant ones
// under grazing light. Expand for the 40m shadow map's widest filter (3
// texels per axis at >=1536) and 2.6cm normal bias. False positives cost
// a refresh; an off-camera caster must never lose its visible shadow.
export function reflectedCaster(view, sphere, light) {
  let first = 0, last = Infinity
  const r = sphere.radius + 0.25
  for (const plane of view.planes) {
    const d = plane.distanceToPoint(sphere.center) + r
    const v = plane.normal.dot(light)
    if (v > 0) last = Math.min(last, d / v)
    else if (v < 0) first = Math.max(first, d / v)
    else if (d < 0) return false
    if (last < first) return false
  }
  return true
}

export function moor(env, u) {
  const g = env.meshes.marisol
  g.setAttribute('shade', g.attributes.color)
  const material = env.material('marisol', ['MARISOL', 'LOCAL_COLOR', 'DOUBLE'])
  const hull = env.add(g, material)
  hull.name = 'Marisol'
  const line = painter(env.mooring)
  const rope = env.add(line.geometry, material)
  rope.name = 'Marisol · painter'
  hull.userData.moving = rope.userData.moving = true
  const boat = flotation(hull, line.tie, env.swash)
  env.colliders.push(boat.collider)
  u.worldToBoat = uniform(new T.Matrix4())
  function update(time) {
    if (!boat.update(time)) return
    u.worldToBoat.value.copy(hull.matrix).invert()
    line.update(hull.matrix, boat.length)
  }
  rope.userData.waterContact = false
  update(0)
  if (!g.boundingSphere) g.computeBoundingSphere()
  const sphere = new T.Sphere()
  return {
    // The world root is identity. The hull's local matrix is already
    // current after flotation; the rope vertices (including all wraps)
    // are already in world space and their bound updates with the line.
    inMirror(view, light) {
      return reflectedCaster(view, sphere.copy(g.boundingSphere).applyMatrix4(hull.matrix), light) ||
        reflectedCaster(view, line.geometry.boundingSphere, light)
    },
    update,
    hull,
    reset: boat.reset,
    near: (position) => position.distanceToSquared(hull.position) < 100,
  }
}
