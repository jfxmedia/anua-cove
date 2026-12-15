import * as T from 'three/webgpu'
import { positionLocal, sin, uniform, vec3 } from 'three/tsl'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { rng } from '../src/coast.js'
import { fork, index } from './model.js'
import { mesh, surface } from './landscape.js'

const { cos, PI, sqrt, min, max } = Math
const tau = 2 * PI

function leaflet() {
  const g = new T.PlaneGeometry(0.191, 0.24, 4, 6)
  const { position, uv } = g.attributes
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i)
    position.setXYZ(i, x, Math.abs(x) * 0.23 + y * y * 0.56, y)
    uv.setXY(i, uv.getX(i) * 0.498 + 0.001, uv.getY(i) * 0.498 + 0.001)
  }
  g.computeVertexNormals()
  return g
}

// All limbs rotate about the same hinge as the obstruction in the water grid.
function snag(scene, { maps, meshes }, blade) {
  const hinge = new T.Group()
  hinge.position.set(fork.x, fork.y, fork.z)
  scene.add(hinge)
  const wood = surface(maps, 'bark')
  const branches = []
  function limb(rad, tip, ...points) {
    const path = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)))
    const g = new T.TubeGeometry(path, 16, 1, 10)
    const { position, normal, uv } = g.attributes
    for (let i = 0; i < position.count; i++) {
      const u = uv.getX(i),
        v = uv.getY(i)
      const radius =
        (rad + (tip - rad) * u) *
        (1 + 0.092 * Math.sin(u * 21 + v * tau) + 0.057 * Math.sin(v * tau * 4))
      const delta = new T.Vector3().fromBufferAttribute(normal, i).multiplyScalar(radius - 1)
      position.setXYZ(
        i,
        position.getX(i) + delta.x,
        position.getY(i) + delta.y,
        position.getZ(i) + delta.z,
      )
      uv.setXY(i, v, u * path.getLength() * 0.94)
    }
    branches.push(g)
  }
  limb(
    0.185,
    0.023,
    [-0.32, 0, 0],
    [0.46, 0.036, 0.046],
    [1.49, 0.024, -0.045],
    [2.16, 0.038, 0.063],
    [2.94, 0.014, 0],
    [fork.length, -0.047, 0],
  )
  limb(0.116, 0.018, [1.11, 0.008, -0.02], [1.52, 0.21, -0.18], [1.98, 0.39, -0.32], [2.26, 0.59, -0.62])
  limb(0.067, 0.009, [1.86, 0.34, -0.29], [2.28, 0.43, -0.23], [2.58, 0.54, -0.18])
  limb(0.082, 0.022, [2.06, 0.05, 0.02], [2.49, 0.17, 0.38], [2.79, 0.22, 0.66], [3.06, 0.36, 0.71])
  limb(0.039, 0.006, [2.54, 0.17, 0.48], [2.63, 0.23, 0.81], [2.86, 0.29, 0.99])
  limb(0.055, 0.006, [2.72, 0.04, 0], [2.94, 0.001, 0.06], [3.17, -0.04, 0.1])
  mesh(hinge, mergeGeometries(branches), wood)
  const root = mesh(scene, meshes.stick2, surface(maps, 'stick'))
  root.scale.set(1.5, 1.45, 1.14)
  root.rotation.set(0, 1.32, -0.1)
  root.position.set(-2.46, 0.24, 1.13)
  const shoots = new T.InstancedMesh(blade, surface(maps, 'pachira', true), 24)
  const dummy = new T.Object3D()
  let i = 0
  for (const p of [
    [2.26, 0.59, -0.62],
    [2.58, 0.54, -0.18],
    [3.06, 0.36, 0.71],
    [2.86, 0.29, 0.99],
  ]) {
    for (let j = 0; j < 6; j++) {
      const size = 1 + 0.22 * cos(i * 2.7)
      dummy.position.set(...p)
      dummy.rotation.set(0.35 * cos(i * 2.1), j * 1.05, -0.58 + 0.21 * j, 'YXZ')
      dummy.translateZ(0.115 * size)
      dummy.scale.setScalar(size)
      dummy.updateMatrix()
      shoots.setMatrixAt(i++, dummy.matrix)
    }
  }
  hinge.add(shoots)
  shoots.castShadow = shoots.receiveShadow = true
  return (s) => hinge.rotation.set(0, fork.yaw, s.pitch, 'YXZ')
}

function drift(scene, maps, blade) {
  const batch = new T.InstancedMesh(blade, surface(maps, 'pachira', true), 24)
  const dummy = new T.Object3D()
  batch.frustumCulled = false
  batch.receiveShadow = batch.castShadow = true
  for (let i = 0; i < batch.count; i++) {
    const color = [
      new T.Color(2.6, 1.25, 0.36),
      new T.Color(3.3, 0.64, 0.28),
      new T.Color(1.2, 1.52, 0.7),
    ][i % 3]
    batch.setColorAt(i, color)
  }
  scene.add(batch)
  return (s) => {
    for (const l of s.leaves) {
      const { x, z, id } = l
      dummy.position.set(x, s.level(x, z) + 0.012, z)
      dummy.rotation.set(
        (s.level(x, z - 0.08) - s.level(x, z + 0.08)) / 0.16,
        l.turn,
        (s.level(x + 0.08, z) - s.level(x - 0.08, z)) / 0.16,
        'ZXY',
      )
      dummy.scale.setScalar(0.7 + 0.29 * Math.sin(id * 7.53))
      dummy.updateMatrix()
      batch.setMatrixAt(id, dummy.matrix)
    }
    batch.instanceMatrix.needsUpdate = true
  }
}

// A tapered body, dorsal fin, forked caudal fin, and a pair of eyes. Only
// the tail and rear half undulate. The head follows the animal's actual bearing.
function minnow() {
  const xyz = [],
    color = [],
    indices = []
  function vertex(x, y, z, c) {
    xyz.push(x, y, z)
    color.push(c.r, c.g, c.b)
  }
  const back = new T.Color(0x315242),
    side = new T.Color(0xbacc9a)
  const belly = new T.Color(0xefdbb7),
    gold = new T.Color(0xffbd33),
    ink = new T.Color(0x132628)
  const rows = 42,
    cols = 32
  for (let i = 0; i <= rows; i++) {
    const t = i / rows
    const radius = sqrt(1 - (2 * t - 1) ** 2) * (0.32 + t * 0.85) + 0.17 * (1 - t) ** 9
    for (let j = 0; j <= cols; j++) {
      const a = (tau * j) / cols,
        u = cos(a)
      const c = side.clone().lerp(u < 0 ? belly : back, Math.abs(u) ** 0.74)
      if (t < 0.83) {
        if (u > -0.18 && u < 0.06) c.copy(ink)
        if (u >= 0.06 && u < 0.28) c.copy(gold)
        if (u > 0.28 && cos(t * 39 + u) > 0.41) c.multiplyScalar(0.46)
      }
      c.multiplyScalar(0.9 + 0.086 * cos(3.14 * j) * cos(1.57 * i) + 0.06 * cos(78 * t + u))
      vertex(0.043 * radius * Math.sin(a), 0.058 * radius * u + 0.007 * t, 0.318 * t - 0.14, c)
      const k = xyz.length / 3 - 1
      if (i && j) indices.push(k - cols - 2, k - 1, k, k, k - cols - 1, k - cols - 2)
    }
  }
  function fin(points) {
    const base = xyz.length / 3
    points.forEach(([x, y, z], i) => {
      vertex(x, y, z, i === 0 ? back : gold.clone().multiplyScalar(0.66))
      if (i >= 2) indices.push(base, base + i - 1, base + i)
    })
  }
  fin([
    [0, 0, -0.126],
    [0, 0.051, -0.224],
    [0, 0, -0.203],
    [0, -0.045, -0.224],
  ])
  fin([
    [0, 0.04, 0.074],
    [0, 0.087, 0.047],
    [0, 0.072, -0.05],
    [0, 0.017, -0.102],
  ])
  for (const sign of [1, -1]) {
    fin([
      [0.03 * sign, -0.007, 0.079],
      [0.072 * sign, -0.024, 0.016],
      [0.026 * sign, -0.015, 0.012],
    ])
    for (const [r, x, c] of [
      [0.011, 0.029, gold],
      [0.007, 0.035, ink],
    ]) {
      const eye = new T.SphereGeometry(r, 9, 6).translate(sign * x, 0.016, 0.119)
      const { position } = eye.attributes
      const base = xyz.length / 3
      for (let i = 0; i < position.count; i++)
        vertex(position.getX(i), position.getY(i), position.getZ(i), c)
      for (const i of eye.index.array) indices.push(base + i)
    }
  }
  const g = new T.BufferGeometry()
  g.setIndex(indices)
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(color, 3))
  g.computeVertexNormals()
  return g
}

function school(scene) {
  const g = minnow()
  const bodies = Array.from({ length: 4 }, (_, i) => {
    const phase = uniform(0),
      tail = positionLocal.z.negate().add(0.07).max(0)
    const mat = new T.MeshStandardNodeMaterial({
      side: T.DoubleSide,
      vertexColors: true,
      roughness: 0.43,
    })
    mat.positionNode = positionLocal.add(
      vec3(
        sin(phase.sub(tail.mul(12)))
          .mul(tail.pow2())
          .mul(0.88),
        0,
        0,
      ),
    )
    const body = mesh(scene, g, mat)
    body.scale.setScalar(1 - 0.077 * i)
    return { body, phase }
  })
  return (s) => {
    for (const f of s.fish) {
      const { body, phase } = bodies[f.id]
      phase.value = f.phase
      const depth = s.flow.depth[index(f.x, f.z)]
      const dive = min(depth * 0.58, 0.139 + 0.033 * f.id + 0.026 * Math.sin(s.time * 1.25 + f.id))
      body.position.set(f.x, s.level(f.x, f.z) - dive, f.z)
      body.rotation.set(0.064 * Math.sin(f.phase * 0.27), f.heading, 0.087 * cos(f.phase * 0.5), 'YXZ')
    }
  }
}

function weather(scene) {
  const rand = rng(182)
  const n = 1250
  const rain = new T.BufferGeometry()
  const drops = Array.from({ length: n }, () => [
    rand() * 10 - 5,
    rand() * 7,
    rand() * 15 - 5,
    7 + rand() * 3,
  ])
  const coords = new T.Float32BufferAttribute(new Float32Array(6 * n), 3)
  coords.setUsage(T.DynamicDrawUsage)
  rain.setAttribute('position', coords)
  const streaks = new T.LineSegments(
    rain,
    new T.LineBasicNodeMaterial({
      color: 0xbee8ec,
      transparent: true,
      opacity: 0.27,
      depthWrite: false,
    }),
  )
  streaks.renderOrder = 2
  streaks.frustumCulled = false
  scene.add(streaks)
  const spray = new T.InstancedMesh(
    new T.IcosahedronGeometry(0.012, 0),
    new T.MeshBasicNodeMaterial({ color: 0xd2f0f4 }),
    12 * 26,
  )
  spray.frustumCulled = false
  const drop = new T.Object3D()
  scene.add(spray)
  return (s, under) => {
    const count = under ? 0 : Math.round(n * s.rain)
    streaks.visible = count > 0
    rain.setDrawRange(0, 2 * count)
    for (let i = 0; i < count; i++) {
      const [x0, y0, z, v] = drops[i]
      const y = 7 - ((s.time * v + y0) % 7),
        x = x0 - y * 0.175
      coords.setXYZ(2 * i, x, y, z)
      coords.setXYZ(2 * i + 1, x - 0.018, y + 0.11, z)
    }
    if (count) coords.needsUpdate = true
    let num = 0
    for (const hit of s.events) {
      const t = s.time - hit.start
      if (t > 0.85) continue
      const y0 = s.level(hit.x, hit.z)
      for (let i = 0; i < 26; i++) {
        const a = 2.4 * i + hit.start
        const r = (0.025 + t * (0.46 + (i % 5) * 0.31)) * sqrt(hit.strength)
        const dy = t * ((1.36 + cos(i * 7.15) * 1.1) * hit.strength - 4.905 * t)
        if (dy < 0) continue
        drop.position.set(hit.x + r * cos(a), y0 + dy, hit.z + r * Math.sin(a))
        const scale = max(0.1, (1 - t) * (0.54 + (i % 4) * 0.25))
        drop.scale.set(scale, scale * 1.7, scale)
        drop.updateMatrix()
        spray.setMatrixAt(num++, drop.matrix)
      }
    }
    spray.count = num
    spray.visible = num > 0
    if (num) spray.instanceMatrix.needsUpdate = true
  }
}

export function life(scene, assets) {
  const blade = leaflet()
  const update = [
    snag(scene, assets, blade),
    drift(scene, assets.maps, blade),
    school(scene),
    weather(scene),
  ]
  return (s, under) => {
    for (const run of update) run(s, under)
  }
}
