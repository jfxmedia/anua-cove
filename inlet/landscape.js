import * as T from 'three/webgpu'
import {
  positionLocal,
  positionWorld,
  texture,
  vec2,
  vec3,
  dFdx,
  dFdy,
  dot,
  inversesqrt,
  floor,
  fract,
  step,
  sin,
  attribute,
  normalMap,
  mix,
  smoothstep,
  asin,
  atan,
  exp2,
  max,
} from 'three/tsl'
import { rng, smooth } from '../src/coast.js'
import { coconut } from '../src/palms.js'
import { pachira } from '../src/pachira.js'
import { ground, boulders, width, center } from './model.js'

const { cos, PI } = Math
export function mesh(scene, geo, mat, casts = true) {
  const m = new T.Mesh(geo, mat)
  m.receiveShadow = true
  m.castShadow = casts
  scene.add(m)
  return m
}
export function surface(maps, name, plant = false) {
  return new T.MeshStandardNodeMaterial({
    map: maps[name],
    normalMap: maps[name + '-n'],
    normalScale: new T.Vector2(0.7, 0.7),
    roughness: plant ? 0.78 : 0.91,
    side: plant ? T.DoubleSide : T.FrontSide,
    alphaTest: plant ? 0.42 : 0,
  })
}

// Stretched spacing at the seaward edge gives the channel a finer mesh than the horizon.
export function patch(height, water = false) {
  const axis = (a, b, n, far) =>
    Array.from({ length: n + 1 }, (_, i) => {
      const x = (2 * i) / n - 1
      return a + ((b - a) * i) / n + Math.sign(x) * far * Math.abs(x) ** 6
    })
  const xs = axis(-7, 7, water ? 190 : 136, water ? 185 : 23),
    zs = axis(-9, 11, water ? 224 : 170, water ? 176 : 18)
  const p = [],
    uvs = [],
    indices = []
  const n = xs.length
  for (const z of zs)
    for (const x of xs) {
      const k = p.length / 3
      p.push(x, height(x, z), z)
      uvs.push(x * 0.65, z * 0.65)
      if (k >= n && k % n) indices.push(k - n - 1, k - 1, k - n, k - 1, k, k - n)
    }
  const geo = new T.BufferGeometry()
  geo.setIndex(indices)
  geo.setAttribute('position', new T.Float32BufferAttribute(p, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  geo.computeVertexNormals()
  return geo
}

// The stand-alone inlet loads only the smooth scan. Give each shared
// triangle corner a different crop, with identical gradients on both maps.
function inletSand(maps, p) {
  const grid = vec2(p.x.sub(p.y.mul(.57735027)), p.y.mul(1.15470054)).mul(1.23)
  const f = fract(grid), side = step(1, f.x.add(f.y))
  const corner = floor(grid).add(side)
  const pair = mix(f, f.oneMinus(), side)
  const w = smoothstep(.185, .78, vec3(pair.x.add(pair.y).oneMinus(), pair))
  const weights = w.div(w.x.add(w.y).add(w.z))
  const delta = vec2(side.mul(-2).add(1), 0)
  const dx = dFdx(p), dy = dFdy(p)
  const detail = smoothstep(.0016, .0256, max(dot(dx, dx), dot(dy, dy))).oneMinus()
  const gain = detail.mul(inversesqrt(dot(weights, weights)))
  const taps = [corner, corner.add(delta), corner.add(delta.yx)].map(id => {
    const seed = fract(id.xyx.mul(vec3(.1031, .11369, .13787)))
    const key = seed.add(dot(seed, seed.yzx.add(19.19)))
    const offset = fract(key.xx.add(key.yz).mul(key.zy))
    const scale = fract(key.y.add(key.z).mul(key.x)).mul(.12).add(.53)
    return { uv: p.mul(scale).add(offset), dx: dx.mul(scale), dy: dy.mul(scale) }
  })
  const sample = (map, mean) => {
    const read = at => texture(map, at.uv).grad(at.dx, at.dy).rgb
    const value = read(taps[0]).mul(weights.x).add(read(taps[1]).mul(weights.y)).add(read(taps[2]).mul(weights.z))
    return mean.add(value.sub(mean).mul(gain)).clamp()
  }
  // Three decodes the sRGB pigment into linear light before filtering.
  return { color: sample(maps.sand, vec3(.672, .61, .515)), normal: sample(maps['sand-n'], vec3(.5, .5, 1)) }
}

function shore(scene, maps, { t, rain, field, current }) {
  const bed = new T.MeshStandardNodeMaterial()
  const p = positionWorld
  const beach = inletSand(maps, p.xz),
    soil = texture(maps.earth)
  const inland = smoothstep(0.16, 0.56, p.y.add(soil.r.mul(0.42)).sub(0.09)).mul(
    smoothstep(-3.5, 0.9, p.z),
  )
  const wet = smoothstep(-0.06, 0.075, current(p.xz).b.add(0.056).sub(p.y))
  // Rain darkens dry sand. Moving sun caustics fade under suspended silt.
  const light = texture(maps.caustic, p.xz.mul(0.47).add(t.mul(vec2(0.034, 0.021)))).r
  const lens = texture(maps.caustic, p.zx.mul(0.41).sub(t.mul(0.042))).g
  const pool = field(p.xz)
  // Wet sand keeps its stain after drainage, but only a water column
  // can focus light. A fresh foam cap screens the bed beneath it.
  const depth = smoothstep(.008, .17, pool.r.sub(p.y))
  const sun = light.add(lens).pow(3).mul(0.33).mul(rain.oneMinus()).mul(pool.b.oneMinus())
    .mul(depth).mul(pool.a.oneMinus())
  bed.colorNode = mix(beach.color, soil.rgb, inland)
    .mul(wet.mul(0.33).add(rain.mul(0.21)).oneMinus())
    .mul(sun.add(1))
  bed.normalNode = normalMap(
    mix(beach.normal, texture(maps['earth-n']).rgb, inland),
    vec2(0.74),
  )
  bed.roughnessNode = wet.mul(-0.48).add(0.94)
  mesh(
    scene,
    patch((x, z) => ground(x, z) - smooth(-6, -16, z) * 4 + smooth(10, 16, z) * 3.84),
    bed,
    false,
  )
}

function canopy(scene, maps, { rain, t }) {
  const sky = new T.MeshBasicNodeMaterial({ side: T.BackSide, fog: false, depthWrite: false })
  const v = positionLocal.normalize()
  const high = max(0, v.y)
  const coord = vec2(atan(v.x, v.z).mul(0.159155).add(0.205), asin(high).mul(-0.63662).add(0.999))
  const cloud = exp2(texture(maps.sky, coord).level(0.5).rgb.mul(5)).sub(1).div(3.875)
  sky.colorNode = mix(
    cloud.mul(vec3(1.07, 1.52, 2.05)),
    vec3(0.21, 0.265, 0.31).add(cloud.mul(0.12)),
    rain,
  )
  const dome = mesh(scene, new T.SphereGeometry(205, 48, 28), sky, false)
  dome.renderOrder = -2
  const sun = new T.DirectionalLight(0xfff0d2, 3.8)
  sun.position.set(5.5, 10, -3.8)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 0.1, far: 35 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.mapSize.set(1536, 1536)
  // Both eyes of the planar reflection use the same directional light.
  // A single refresh also keeps the falling branch's shadow in sync.
  sun.shadow.autoUpdate = false
  sun.shadow.normalBias = 0.016
  sun.shadow.bias = -0.00022
  const fill = new T.HemisphereLight(0xe0f6ff, 0xaebe8b, 1.38)
  scene.add(sun, fill)
  scene.fog = new T.FogExp2(0xc4e6ec, 0.017)
  const air = new T.Color(0xc4e6ec),
    cloudy = new T.Color(0x8ca6b2)
  return (s, under) => {
    sun.shadow.needsUpdate = true
    sun.intensity = 3.8 - 3.33 * s.rain
    fill.intensity = 1.38 - 0.27 * s.rain
    if (under) {
      scene.fog.color.set(0x287578)
      scene.fog.density = 0.26
    } else {
      scene.fog.color.copy(air).lerp(cloudy, s.rain)
      scene.fog.density = 0.017 + 0.04 * s.rain
    }
  }
}

// Far headlands only contribute to the silhouette and the reflected sky.
// A low, irregular saddle leads up to each crown, with bare rock at sea level.
function headlands(scene) {
  const random = rng(4216)
  const material = new T.MeshStandardNodeMaterial({ vertexColors: true, roughness: 1 })
  for (const side of [-1, 1]) {
    const g = new T.PlaneGeometry(52, 20, 120, 34).rotateX(-PI / 2)
    const { position } = g.attributes
    const colors = []
    for (let i = 0; i < position.count; i++) {
      const u = position.getX(i) * side,
        v = position.getZ(i)
      const d = u + 26
      const rise = smooth(0, 16, d) * (6.5 + 1.4 * cos(0.36 * u + side) + 1.67 * cos(0.74 * v + 0.4 * u))
      const ridge = 1 - smooth(1, 10, Math.abs(v - 1.9 * cos(0.29 * u)))
      const y = (rise + 1.8 + 1.2 * random()) * ridge - 1.92
      const color = new T.Color(y < 0.63 + random() * 0.45 ? 0x605447 : 0x24432a)
      colors.push(...color.multiplyScalar(0.43 + random() * 0.69).toArray())
      position.setXYZ(i, side * (d + 10.2 + side * 2.1), y, v - 46 + side * 3)
    }
    g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    g.computeVertexNormals()
    scene.add(new T.Mesh(g, material))
  }
}

export function landscape(scene, { meshes, maps }, uniforms) {
  const { t, rain } = uniforms
  const light = canopy(scene, maps, uniforms)
  shore(scene, maps, uniforms)
  const rand = rng(471)
  const instances = new Map()
  const place = (name, x, y, z, scale, angle = rand() * 2 * PI, tint = 1) => {
    const m = new T.Object3D()
    m.position.set(x, y, z)
    m.rotation.y = angle
    if (typeof scale === 'number') m.scale.setScalar(scale)
    else m.scale.set(...scale)
    m.updateMatrix()
    if (!instances.has(name)) instances.set(name, [])
    instances.get(name).push([m.matrix, tint])
  }
  // Place the surveyed wet line at the same centre as each hydraulic obstruction.
  for (const [x, z, r, y] of boulders) {
    const size = r * 2
    place(
      'granite',
      x,
      -0.39 * y,
      z,
      [size / 0.67, (y * 1.39) / 0.65, size / 1.12],
      (rand() - 0.5) * 0.9,
    )
  }
  for (const [x, z, s] of [
    [-5.2, -3.1, 5],
    [-7.8, -5, 4.2],
    [-10.5, -6.9, 3.5],
    [4, -2.6, 2.7],
    [6.2, -3.8, 3.3],
    [4.3, 5.6, 4],
    [-3.1, 6.7, 3.7],
    [0.25, 10, 2.3],
  ]) {
    place('reef-lo', x, -0.48, z, s * 0.36)
  }
  for (let i = 0; i < 340; i++) {
    const z = -4.6 + 14 * rand(),
      sign = i % 2 ? 1 : -1
    const x = center(z) + sign * (width(z) + rand() * 1.15 - 0.96)
    if (ground(x, z) > 0.46) continue
    const s = 0.34 + rand() ** 4 * 2.2
    place('pebble-lo', x, ground(x, z) - 0.019 * s, z, s, rand() * 6.28, 0.6 + 0.45 * rand())
  }

  // Pachira clusters, exposed roots and staggered stands on the two banks.
  meshes.leaf = pachira(meshes['leaves-lo'], meshes['tree-lo'], false)
  const tree = (x, z, size, a) => {
    const y = ground(x, z) - 0.052 * size
    place('tree-lo', x, y, z, size, a, 0.83)
    place('leaf', x, y, z, size, a, 0.64 + 0.42 * rand())
  }
  for (const [x, z, s, a] of [
    [-2.92, 1, 7.5, 3.1],
    [3.55, 0.65, 6.5, 0.2],
    [2.95, 5.63, 6.8, 1.8],
    [-2.5, 7.6, 8.1, 2.9],
    [0.8, 12, 8, 0.6],
    [-5, -1.3, 8, 3.5],
    [5.4, -1.1, 6.8, 4.7],
  ]) {
    tree(x, z, s, a)
    place('roots0', x, ground(x, z) - 0.02, z, 1.26, a)
  }
  for (let i = 0; i < 29; i++) {
    const z = rand() * 14 + 1,
      x = (i % 2 ? 1 : -1) * (3.6 + rand() * 8)
    tree(x, z, 4.8 + rand() * 8, rand() * 6.28)
  }
  for (let i = 0; i < 10; i++) tree(-7 + rand() * 14, 12 + rand() * 6, 6 + rand() * 5, rand() * 6.28)
  for (let i = 0; i < 54; i++) {
    const x = rand() * 13 - 6.5,
      z = 10 + rand() * 4
    place(
      i % 3 ? 'arum-lo' : 'calathea-lo',
      x,
      ground(x, z) + smooth(10, 16, z) * 3.84 - 0.14,
      z,
      2 + rand() * 2.8,
    )
  }
  for (let i = 0; i < 135; i++) {
    const x = rand() * 3.8 - 1.9,
      z = rand() * 6 - 3
    const scale = 0.25 + rand() ** 3 * 1.7
    place('pebble-lo', x, ground(x, z) - 0.011 * scale, z, scale, rand() * 6.28, 0.64 + rand() * 0.67)
  }
  for (let i = 0; i < 196; i++) {
    const z = rand() * 13.7 - 2.8
    const x = center(z) + (i % 2 ? 1 : -1) * (width(z) + 0.31 + rand() ** 1.34 * 3.6)
    const y = ground(x, z) - 0.04
    if (i % 7 === 0) place('moss1', x, y - 0.03, z, 0.16 + rand() * 0.45)
    const id = i % 3 === 0 ? 'calathea-lo' : i % 3 === 1 ? 'arum-lo' : 'fern-lo'
    place(id, x, y, z, 0.64 + rand() * 1.92, rand() * 2 * PI, 0.72 + 0.47 * rand())
  }
  headlands(scene)
  for (const [id, list] of instances) {
    const name = id === 'leaf' ? 'pachira' : id.replace('-lo', '').replace(/\d$/, '')
    const plant = ['fern', 'calathea', 'arum', 'pachira'].includes(name)
    const material = surface(maps, name, plant)
    if (plant) {
      // Darken low shoots at their base. Separate flexible tips from rooted stems.
      const reach = id === 'leaf' ? attribute('breeze', 'float') : positionLocal.y.max(0)
      const flutter = sin(t.mul(2.19).add(positionLocal.x.mul(12))).mul(rain.mul(0.027).add(0.001))
      material.positionNode = positionLocal.add(vec3(reach.mul(flutter), 0, 0))
      if (id === 'leaf') {
        meshes.leaf.setAttribute('color', meshes.leaf.attributes.shade)
        material.vertexColors = true
      }
    } else if (name === 'granite' || name === 'reef' || name === 'pebble') {
      const film = smoothstep(
        -0.04,
        0.11,
        uniforms
          .current(positionWorld.xz)
          .b.max(uniforms.field(positionWorld.xz).r)
          .add(0.09)
          .sub(positionWorld.y),
      )
      material.colorNode = texture(maps[name]).rgb.mul(film.mul(0.42).add(rain.mul(0.18)).oneMinus())
      material.roughnessNode = film.mul(-0.53).add(0.9)
    }
    const batch = new T.InstancedMesh(meshes[id], material, list.length)
    list.forEach(([matrix, k], i) => {
      batch.setMatrixAt(i, matrix)
      batch.setColorAt(i, new T.Color(k, k, k))
    })
    batch.receiveShadow = batch.castShadow = true
    scene.add(batch)
  }
  const crowns = { P: [], U: [], C: [], B: [], I: [] }
  const trunk = surface(maps, 'bark')
  for (const [x, z, height, lean, radius] of [
    [-3.74, -1.46, 4.5, 1.4, 2.78],
    [4.78, -2.1, 5.85, -1.56, 3.08],
    [-5.5, -2.61, 6.6, 0.57, 2.93],
    [3.19, 2.76, 3.96, -1.18, 2.58],
    [-3.19, 4.81, 5.84, 1.51, 2.78],
    [5.23, 6.5, 6.45, -0.88, 3.28],
  ]) {
    const y = ground(x, z) - 0.23
    const curve = new T.CatmullRomCurve3([
      new T.Vector3(x, y, z),
      new T.Vector3(x + 0.64 * lean, y + height * 0.44, z + 0.19),
      new T.Vector3(x + lean, y + height, z),
    ])
    mesh(scene, new T.TubeGeometry(curve, 22, 0.128, 9, false), trunk)
    coconut(crowns, x + lean, y + height, z, radius, false, false, rand, false)
  }
  const g = new T.BufferGeometry()
  for (const [attr, key, size] of [
    ['position', 'P', 3],
    ['color', 'C', 3],
    ['uv', 'U', 2],
    ['breeze', 'B', 1],
  ]) {
    g.setAttribute(attr, new T.Float32BufferAttribute(crowns[key], size))
  }
  g.setIndex(crowns.I)
  g.computeVertexNormals()
  const fronds = surface(maps, 'frond', true)
  fronds.vertexColors = true
  const sway = sin(t.mul(1.83).add(positionLocal.z))
    .mul(attribute('breeze', 'float'))
    .mul(rain.mul(0.23).add(0.044))
  fronds.positionNode = positionLocal.add(vec3(sway, sway.mul(0.41), 0))
  mesh(scene, g, fronds)
  return light
}
