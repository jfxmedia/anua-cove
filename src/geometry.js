import { upperStones } from './upper-stones.js'
import { deadfall } from './upper-deadfall.js'
import { creekAt, falls } from './jungle-creek.js'
import { creekStones } from './creek-banks.js'
import { pachira } from './pachira.js'
import { fronds } from './fronds.js'
import { beachMesh } from './beach-mesh.js'
import { wetAssets } from './wet-assets.js'
import { rockSites } from './rock-sheets.js'
import { registerRockTop } from './rock-top-foam.js'
import { shellBed } from './strand.js'
import { prepareRock, rockShape } from './rock-shape.js'
import { head, section, channelWeight } from './spring-layout.js'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { outlets } from './rock-outlets.js'
import { makeSurface } from './surfaces.js'
import { rainBed } from './rain-bed.js'
import { terrainStrip, weldTerrainNormals } from './terrain-detail.js'
import { cliffX, cliffWidth, exposure, summit } from './headland.js'
import { land, rng, shore, smooth, pigments } from './coast.js'
function url(path) {
  return globalThis.anuaFiles?.[path] || './assets/' + path
}
export async function assets(progress, compressed) {
  const meshes = {},
    tex = {}
  const models = [...Object.keys(wetAssets), 'tree', 'fern', 'calathea', 'arum']
  const maps = [
    ...models.map((id) => wetAssets[id]?.material || id),
    ...[
      'selva',
      'pachira-wood',
      'ramon',
      'ridge',
      'quequeste',
      'monstera',
      'clay',
      'humus',
      'duff',
      'sward',
      'ficus',
      'roots',
      'moss',
      'bloom',
      'chip',
      'stick',
      'strata',
      'blade',
    ].flatMap((id) => [id, id + '-n']),
    'sand',
    'earth',
    'dune',
    'bark',
    'frond',
    'frond-n',
    'coastal-leaf',
    'coastal-leaf-n',
    'parlor',
    'parlor-n',
    'pachira',
    'pachira-n',
    'musa',
    'musa-n',
    'epiphyte',
    'epiphyte-n',
    'roots-arm',
    ...Object.entries(wetAssets).flatMap(([id, a]) => [
      (a.material || id) + '-runoff',
      ...(a.arm ? [(a.material || id) + '-arm'] : []),
      ...(a.normal ? [(a.material || id) + '-n'] : []),
    ]),
    ...['fern', 'calathea', 'arum', 'sand', 'earth', 'dune', 'bark'].map((id) => id + '-n'),
    'foam',
    'shore-bubbles',
    'intertidal',
    'falls-moss',
    'shell-n',
    'tree-n',
    'capillary',
    'swell',
    'light',
    'island-light',
    'leaf-shelter',
    'leaf-water',
    'marisol',
    'marisol-n',
    'skin',
    'shirt',
    'shirt-n',
    'shorts',
    'shorts-n',
    'brows',
    'hair',
    'eyes',
  ]
  const loader = new GLTFLoader(),
    images = new T.TextureLoader()
  let traveler, strokes
  const jobs = [
    async () => {
      traveler = (await loader.loadAsync(url('traveler.glb'))).scene
    },
    async () => {
      try {
        strokes = (await loader.loadAsync(url('strokes.glb'))).animations
      } catch (error) {
        console.warn('Using the analytic swim pose until the next load', error)
      }
    },
  ]
  for (const id of new Set(maps))
    jobs.push(async () => {
      const ext =
        ['foam', 'capillary', 'light', 'island-light', 'leaf-shelter', 'leaf-water', 'swell'].includes(id) ||
        id.endsWith('-runoff')
          ? '.png'
          : '.webp'
      const map = (await compressed?.load(id)) ?? await images.loadAsync(url(id + ext))
      map.wrapS = map.wrapT = T.RepeatWrapping
      map.flipY = false
      map.anisotropy = [
        'selva',
        'pachira-wood',
        'ramon',
        'ridge',
        'quequeste',
        'monstera',
        'clay',
        'humus',
        'duff',
        'sward',
        'ficus',
        'sand',
        'marisol',
        'dune',
        'earth',
        'bark',
        'tree',
        'frond',
        'coastal-leaf',
        'parlor',
        'pachira',
        'musa',
        'epiphyte',
        'hair',
        'reef',
        'tor',
        'granite',
        'shard',
        'strand',
        'roots',
        'blade',
        'strata',
        'moss',
      ].includes(id.replace(/-n$/, ''))
        ? id.endsWith('-n')
          ? 2
          : 4
        : 1
      if (id === 'swell') {
        map.wrapS = map.wrapT = T.ClampToEdgeWrapping
        map.minFilter = map.magFilter = T.LinearFilter
        map.generateMipmaps = false
      }
      tex[id] = map
    })
  const extras = [
    'roots0',
    'roots1',
    'roots2',
    'bloom0',
    'bloom1',
    'bloom2',
    'moss0',
    'moss1',
    'stick0',
    'stick1',
    'stick2',
    'chip0',
    'chip1',
  ]
  for (const id of [
    ...extras,
    'marisol',
    'leaves-lo',
    ...models.flatMap((id) => (wetAssets[id] && !wetAssets[id].low ? [id] : [id, id + '-lo'])),
  ])
    jobs.push(async () => {
      const wet = wetAssets[id.replace(/-lo$/, '')]
      const g = wet?.beach ? beachMesh(id)
        : (await loader.loadAsync(url((wetAssets[id]?.model || id) + '.glb'))).scene.children[0].geometry
      if (wet) {
        g.computeBoundingBox()
        const box = g.boundingBox,
          c = box.getCenter(new T.Vector3()),
          size = box.getSize(new T.Vector3())
        const k = 1 / Math.max(size.x, size.z)
        g.translate(-c.x, -box.min.y, -c.z)
        g.scale(k, k, k)
        g.computeBoundingBox()
        // Prepare the shared probes during loading, before the first approach.
        if (wet.stone) prepareRock(g)
      }
      meshes[id] = g
    })
  let i = 0,
    n = 0
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      while (i < jobs.length) {
        await jobs[i++]()
        progress(++n / jobs.length)
      }
    }),
  )
  const guide = meshes['leaves-lo']
  meshes.leaves = pachira(guide, meshes.tree, true)
  meshes['leaves-lo'] = pachira(guide, meshes['tree-lo'], false)
  return { meshes, tex, traveler, strokes }
}
export function geometry(P, I, U = null, C = null) {
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(P, 3))
  if (U) g.setAttribute('uv', new T.Float32BufferAttribute(U, 2))
  if (C) g.setAttribute('shade', new T.Float32BufferAttribute(C, 3))
  g.setIndex(I)
  g.computeVertexNormals()
  return g
}
export function grid(xs, zs, getY, trim = false) {
  const P = [],
    I = [],
    n = xs.length
  for (let j = 0; j < zs.length; j++)
    for (let i = 0; i < n; i++) {
      const x = xs[i],
        z = zs[j],
        k = i + j * n
      P.push(x, getY(x, z), z)
      if (i * j && (!trim || trim(x, z))) I.push(k - n - 1, k - 1, k - n, k - 1, k, k - n)
    }
  return geometry(P, I)
}
export const series = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n)
export function scenery(scene, u, loaded, swash, colliders, compact) {
  const { meshes, tex } = loaded
  const materials = {}
  const batches = new Map(),
    v = new T.Object3D(),
    shade = new T.Color()
  function material(id, flags = []) {
    const key = id + flags.join()
    return (materials[key] ??= makeSurface(u, tex, id, flags))
  }
  // Layer 0 is the main view, 1 opts into sunlight and 2 adds reflection.
  // sunShadows moves wind-blown and skinned casters from 1 to 3 at setup.
  function add(g, m, cast = true, reflect = true) {
    const o = new T.Mesh(g, m)
    if (cast) o.layers.enable(1)
    if (reflect) o.layers.enable(2)
    scene.add(o)
    return o
  }
  function batch(id, m, x, y, z, sx, sy, sz, a, color, cast = true, reflect = true, rz = 0) {
    // Sand fragments share a colour draw across sizes. Only the larger
    // pieces enter the fixed shadow map, selected per instance below.
    const mixed = m.defines.STRANDED && m.defines.RUNOFF
    const key = [id, mixed ? 'strand' : cast, reflect].join('/')
    if (!batches.has(key)) batches.set(key, { id, m, cast, reflect, items: [] })
    v.position.set(x, y, z)
    v.scale.set(sx, sy, sz)
    v.rotation.set(0, a, rz, 'YXZ')
    v.updateMatrix()
    const keyId = id.replace(/-lo$/, '')
    if (m.defines.CLIFF && !id.startsWith('upper-')) swash.rocks?.captureCoast(meshes[id], v.matrix)
    if (swash.rocks?.impacts && m.defines.RUNOFF) rockSites(swash.rocks.impacts, meshes[id], v.matrix)
    if (swash.rocks && (m.defines.STONE || m.defines.PEBBLE) && sx > 0.105) {
      swash.rocks.topFoamSites ??= new Map()
      registerRockTop(swash.rocks.topFoamSites, meshes[keyId], meshes[id], v.matrix, land)
    }
    if (swash.rocks && m.defines.RUNOFF && sx > 0.105) {
      swash.rocks.capture(meshes[id], v.matrix)
      // Use the actual instance transform, including non-uniform scale.
      // Very small cobbles share the wet layer but don't spawn subpixel drops.
      const scan = m.defines.STONE && sx > .61 ? prepareRock(meshes[id]) : null
      if (sx > 0.27 && (y < 0.55 || scan)) {
        swash.rocks.register(outlets[keyId], v.matrix, color[0], land, keyId, scan)
      }
    }
    const group = batches.get(key)
    group.cast ||= cast
    group.items.push([v.matrix.clone(), color, cast])
  }
  function flush(range, interactive = true) {
    for (const { id, m, cast, reflect, items } of batches.values()) {
      const contact = m.defines.SOFT && env.brush
      const geo = contact ? meshes[id].clone() : meshes[id]
      const mesh = new T.InstancedMesh(geo, m, items.length)
      const bind = contact && fronds(meshes[id], mesh, m.name, env.brush)
      items.forEach(([matrix, col], i) => {
        mesh.setMatrixAt(i, matrix)
        if (bind && interactive) bind(matrix, i)
        mesh.setColorAt(i, shade.setRGB(...col))
      })
      mesh.name = id
      if (cast && m.defines.STRANDED && items.some(item => !item[2]))
        mesh.userData.sunCasters = Uint8Array.from(items, item => item[2])
      if (m.defines.RUNOFF) mesh.userData.surveyedWater = true
      if (range) mesh.userData.foliageRange = range
      if (geo.userData.distant) Object.assign(mesh.userData, geo.userData.distant)
      if (cast) mesh.layers.enable(1)
      if (reflect) mesh.layers.enable(2)
      scene.add(mesh)
    }
    batches.clear()
  }
  const env = { meshes, swash, colliders, compact, material, add, batch, flush }
  return env
}

export function terrain(env) {
  const { add, material, compact } = env
  const nx = compact ? 153 : 247,
    nz = compact ? 152 : 245
  const xs = [
    ...series(-85, -48, 12).slice(0, -1),
    ...series(-48, -16, 94).slice(0, -1),
    ...series(-16, 16, nx),
    ...series(16, 48, 94).slice(1),
  ]
  const zs = [
    ...series(-80, -30, 7).slice(0, -1),
    ...series(-30, -10, compact ? 18 : 74).slice(0, -1),
    ...series(-10, 20, nz),
    ...series(20, 26, 62).slice(1),
    ...series(26, 71, 126).slice(1),
  ]
  if (!compact) {
    for (const axis of [xs, zs]) {
      const min = axis === xs ? -3.75 : -1.125,
        max = axis === xs ? 0.75 : 3
      for (let j = axis.length - 1; j > 0; j--)
        if (axis[j] >= min && axis[j] <= max) axis.splice(j, 0, (axis[j - 1] + axis[j]) * 0.5)
    }
  }
  // Sample the brink explicitly so the terrain cannot cut across the
  // stream or protrude through the falling sheets between two columns.
  for (const offset of [-.55, -.38, -.23, -.08, 0, .22, 1.54, 1.66]) xs.push(falls.x + offset)
  xs.sort((a, b) => a - b)
  env.floorPatches = []
  const seams = []
  function surface(floor, name, headland = false, columns = 0) {
    const points = floor.attributes.position
    const paint = new Float32Array(3 * points.count)
    for (let i = 0; i < points.count; i++) {
      const x = points.getX(i), z = points.getZ(i), y = points.getY(i)
      const creek = creekAt(x, z)
      const color = pigments(x, z, y, creek)
      // The falls height chart ends well before the upper springs. Keep
      // the local waterline in whole units of the blue pigment channel,
      // leaving [0, 2) for the original colour. Decode before interpolation.
      if (x > 17.1 && creek && creek.bank < 1.15)
        color[2] += 2 * Math.round(512 * creek.level)
      if (headland && x > 470 && y > -4) {
        // Negative blue is exposed bedrock. The beach uses positive
        // values for shells. Fade the rock into the turf at the lip.
        const d = x - cliffX(z)
        const rock = exposure(z)
        const wall = rock * smooth(-2.1, .25, d) * (1 - smooth(0, 3, d - cliffWidth(z)))
        color[2] += (-1 - color[2]) * wall
        // A windblown fringe reaches behind the high-water mark. Negative
        // green keeps the berm sandy above the normal forest threshold.
        const sand = (1 - rock) * smooth(-5, -.4, d + .8 * Math.sin(.71 * z + .25 * x))
        color[0] *= 1 - sand
        color[1] += (-1 - color[1]) * sand
      }
      paint.set(color, i * 3)
    }
    floor.setAttribute('shade', new T.Float32BufferAttribute(paint, 3))
    if (columns) floor.setAttribute('uv', new T.BufferAttribute(rainBed(points, columns, paint), 2))
    const flags = ['GROUND', 'LOCAL_COLOR']
    if (headland) flags.push('CLIFF')
    // The same survey and transition strips must intercept sunlight on
    // its way to the mist, including slopes behind the camera.
    const mesh = add(floor, material('sand', flags), true, true)
    mesh.name = name
    return mesh
  }
  function patch(x, z, name) {
    const floor = grid(x, z, land)
    const mesh = surface(floor, name, x[0] > 408 && x[0] < 720, x.length)
    env.floorPatches.push({ x, z, points: floor.attributes.position })
    seams.push({ geometry: floor, columns: x.length, rows: z.length })
    if (x === xs && z === zs) mesh.userData.homeGridSize = [x.length, z.length]
    else {
      mesh.userData.tileSize = 12
      mesh.userData.gridSize = [x.length, z.length]
    }
    return floor
  }
  const home = patch(xs, zs, 'Forest floor, sand fan and seabed')
  const north = [...series(71, 161, 150), ...series(161, 396, 94).slice(1)]
  patch(xs, north, 'Western foothills')
  const south = [...series(-240, -80, 64), ...series(-80, 20, 50).slice(1)]
  const ridgeZ = [...zs.filter((z) => z >= 20), ...north.slice(1)]
  // Keep the regular coarse surveys on either side of the valley. At
  // 60 cm a single diagonal could fill most of a shallow, oblique jet.
  // These four transition strips retain the original perimeter vertices
  // exactly, including the shared edge against the western home grid.
  function valley(x) {
    const south = ridgeZ.indexOf(26), north = ridgeZ.findIndex(z => z >= 61)
    const outerZ = ridgeZ.slice(south, north + 1)
    const innerX = x.slice(1, -1)
    const fineX = series(x[1], x.at(-2), (x.length - 3) * 3)
    const fineZ = series(outerZ[1], outerZ.at(-2), (outerZ.length - 3) * 2)
    const sides = [outerZ[0], ...fineZ, outerZ.at(-1)]
    patch(x, ridgeZ.slice(0, south + 1), 'Lower escarpment')
    patch(fineX, fineZ, 'Creek valley')
    patch(x, ridgeZ.slice(north), 'Lacandon ridge')
    function join(a, b, rotate = false) {
      // For east-west edges use (-Z, Y, X), a quarter turn around Y.
      const line = ([fixed, axis]) => axis.map(v => [fixed, rotate ? land(v, -fixed) : land(fixed, v), v])
      const strip = terrainStrip(line(a), line(b))
      const { indices } = strip
      const positions = rotate ? strip.positions.slice() : strip.positions
      if (rotate) {
        for (let i = 0; i < positions.length; i += 3) {
          const x = positions[i + 2]
          positions[i + 2] = -positions[i]
          positions[i] = x
        }
      }
      const floor = geometry(positions, indices)
      surface(floor, 'Creek valley transition')
      seams.push({ geometry: floor })
      env.floorPatches.push({ sample: rotate ? (x, z) => {
        const hit = strip.sample(-z, x)
        return hit && { y: hit.y, slopeX: hit.slopeZ, slopeZ: -hit.slopeX }
      } : strip.sample })
    }
    join([x[0], outerZ], [x[1], sides])
    join([x.at(-2), sides], [x.at(-1), outerZ])
    join([-fineZ[0], fineX], [-outerZ[0], innerX], true)
    join([-outerZ.at(-1), innerX], [-fineZ.at(-1), fineX], true)
  }
  for (let start = 48; start < 408; start += 96) {
    const end = Math.min(start + 96, 408)
    const x = series(start, end, Math.round((end - start) / .6))
    if (start === 48) {
      // The home seabed uses a finer longitudinal survey than the east
      // escarpment. A shared X alone leaves non-coincident edge heights
      // between its knots. Replace just the first eastern column with
      // triangles connecting both original polylines. All other terrain
      // remains a regular grid and retains the cheap distant index.
      const east = patch(x.slice(1), south, 'Southern escarpment')
      const west = south.filter(z => z < -80).map(z => [48, land(48, z), z])
      const prefix = west.length
      const p = home.attributes.position, q = east.attributes.position
      const edge = (points, i) => [points.getX(i), points.getY(i), points.getZ(i)]
      for (let j = 0; j < zs.length && zs[j] <= 20; j++) west.push(edge(p, (j + 1) * xs.length - 1))
      const eastEdge = south.map((_, j) => edge(q, j * (x.length - 1)))
      const stitch = terrainStrip(west, eastEdge)
      const floor = geometry(stitch.positions, stitch.indices)
      const normal = floor.attributes.normal
      // Use the adjacent survey's normals as well as its heights along
      // shared edges; the distant LOD only changes those grids' indices.
      for (let j = prefix; j < west.length; j++)
        normal.copyAt(j, home.attributes.normal, (j - prefix + 1) * xs.length - 1)
      for (let j = 0; j < eastEdge.length; j++)
        normal.copyAt(west.length + j, east.attributes.normal, j * (x.length - 1))
      surface(floor, 'Eastern seabed transition')
      env.floorPatches.push({ sample: stitch.sample })
      seams.push({ geometry: floor })
    } else patch(x, south, 'Southern escarpment')
    if (start < 240) valley(x)
    else if (start === 240) {
      valley(x.slice(0, 41))
      patch(x.slice(40), ridgeZ, 'Lacandon ridge')
    } else patch(x, ridgeZ, 'Lacandon ridge')
  }
  // Spend the old eastern grids on the exposed face instead. Join each
  // original edge to the denser rows without changing the western grids.
  const shoulder = series(408, 528, 200).slice(1)
  shoulder.push(summit.x)
  shoulder.sort((a, b) => a - b)
  function headlandRows(old, rows, name) {
    const left = old.map(z => [408, land(408, z), z])
    const right = rows.map(z => [shoulder[0], land(shoulder[0], z), z])
    const stitch = terrainStrip(left, right)
    const strip = geometry(stitch.positions, stitch.indices)
    surface(strip, name + ' transition')
    env.floorPatches.push({ sample: stitch.sample })
    seams.push({ geometry: strip })
    patch(shoulder, rows, name)
    patch(series(528, 624, 160), rows, name)
    patch(series(624, 720, 160), rows, name)
    patch(series(720, 1104, 8), rows, name)
  }
  const southFace = [...series(-240, -180, 24), ...series(-180, 20, 400).slice(1)]
  const highFace = [
    ...ridgeZ.filter(z => z < summit.z), ...series(summit.z, 271, 222), ...series(271, 396, 50).slice(1),
  ]
  headlandRows(south, southFace, 'Southern escarpment')
  headlandRows(ridgeZ, highFace, 'Lacandon ridge')
  weldTerrainNormals(seams)
  // Layered eroded silhouettes beyond the mouth. Leave a span of open horizon.
  const ridge = material('earth', ['HEADLAND'])
  const forest = material('earth', ['CANOPY', 'LOCAL_COLOR', 'DOUBLE'])
  const rand = rng(78976)
  for (const [cx, cz, span, height, depth, seed] of [
    [-81, -98, 60, 12, 23, 9],
    [95, -120, 67, 14, 29, 7],
    [-122, -177, 106, 27, 37, 5],
    [112, -214, 106, 29, 46, 2],
    [13, -151, 9, 3.8, 8, 13],
  ]) {
    const shape = (x, z) => {
      let a = (x - cx) / span,
        b = (z - cz) / depth
      const { sin, cos } = Math
      const strength = Math.max(0, 1 - a * a - b * b)
      const u = x + 3.7 * sin(z * 0.176 + seed) + 1.5 * cos(x * 0.29 + z * 0.38)
      const v = z + 4.1 * cos(x * 0.13 + seed)
      let h = 0.64 + 0.19 * sin(u * 0.121 + seed) + 0.14 * cos(0.31 * u + v * 0.173)
      h +=
        0.13 * Math.abs(sin(v * 0.36 - u * 0.274)) +
        0.043 * sin(u * 0.72 + z * 0.53) +
        0.018 * cos(x * 1.92 - z * 1.467)
      return -1.8 + Math.pow(strength, 0.81) * height * h
    }
    const horizontal = Math.ceil(span * (compact ? 1.69 : 2.5))
    const vertical = Math.ceil(depth * (compact ? 1 : 1.6))
    const headland = add(
      grid(series(cx - span, cx + span, horizontal), series(cz - depth, cz + depth, vertical), shape),
      ridge,
      true,
      true,
    )
    headland.userData.headlandGridSize = [horizontal + 1, vertical + 1]
    // At a hundred metres the trees project to a few pixels each. Scatter
    // clumps down each slope, oriented toward the playable part of the coast.
    const P = [],
      I = [],
      C = [],
      U = []
    for (let j = 0; j < span * depth * (compact ? 0.88 : 1.61); j++) {
      const x = cx + (rand() * 2 - 1) * span,
        z = cz + (rand() * 2 - 1) * depth,
        y = shape(x, z)
      if (y < 0.21) continue
      const gradient = Math.hypot(
        shape(x + 0.7, z) - shape(x - 0.7, z),
        shape(x, z + 0.7) - shape(x, z - 0.7),
      )
      if (gradient > 1.77 + rand() * 1.6) continue
      const r = 0.36 + rand() * 0.65,
        h = (0.72 + 0.52 * rand()) * r
      const a = Math.atan2(-x, -z)
      const dx = Math.cos(a) * r,
        dz = -Math.sin(a) * r
      const k = P.length / 3
      const tone = (0.42 + 0.51 * rand()) * (0.63 + 0.37 * smooth(0.2, 3, y))
      const hue = 0.68 + rand() * 0.52
      for (const [u, v] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ]) {
        P.push(x + dx * u, y + h * (v + 0.13), z + dz * u)
        U.push(u, v)
        C.push(tone * hue, tone, tone * 0.87)
      }
      I.push(k, k + 1, k + 2, k + 2, k + 1, k + 3)
    }
    add(geometry(P, I, U, C), forest, false, true).name = 'Offshore canopy'
  }
}
export function geology(env, rocks) {
  const { meshes, batch, material, colliders, swash, compact } = env,
    rand = rng(839)
  for (const [id, x, z, size, a, burial, ys = 1] of rocks) {
    const y = land(x, z) - burial * size
    const near = Math.abs(x) < (compact ? 6.3 : 13) && z < 19
    const asset = wetAssets[id]
    if (!asset) throw Error('Add ' + id + ' to wet-assets.js and bake its drainage data')
    const name = id + (!asset.low || (near && size > 1.38) ? '' : '-lo')
    const box = meshes[id].boundingBox.getSize(new T.Vector3())
    const shade = 0.77 + rand() * 0.37
    batch(
      name,
      material(id, [asset.stone ? 'STONE' : asset.wood ? 'WOOD' : 'STRANDED', 'DOUBLE']),
      x,
      y,
      z,
      size,
      size * ys,
      size,
      a,
      [shade, shade * 0.99, shade * 0.98],
    )
    const rx = size * box.x * 0.483
    const rz = size * box.z * 0.483
    if ((Math.abs(x) < 19 && z < 22) || (swash.pages > 1 && y < 0.6)) {
      swash.brush(x, z, rx, rz, a, 0.87, true)
      const relative = y - head(z) * channelWeight(x, z)
      if (relative <= 0 && relative + size * ys * box.y >= 0)
        swash.flow.cut(meshes[name], x, relative, z, size, a, ys)
    }
    const top = y + box.y * size * ys
    if (size > 0.61 && top - land(x, z) > 0.21) {
      const obstacle = { x, z, rx, rz, a, top, kind: asset.wood ? 'wood' : 'rock' }
      // A stable rock or log can carry hands as well as feet.
      const shape = rockShape(meshes[name], x, y, z, size, a, ys)
      obstacle.shape = asset.stone || asset.wood ? shape : { bounds: shape.bounds, height: shape.height }
      colliders.push(obstacle)
    }
  }
  for (let i = 0; i < (compact ? 278 : 435); i++) {
    const k = rocks[(rand() * 21) | 0],
      ring = i % 3 !== 0
    const x = ring ? k[1] + (rand() - 0.5) * (k[3] + 2.9) : rand() * 28 - 14,
      z = ring ? k[2] + (rand() - 0.5) * (k[3] + 2.3) : shore(x) + rand() * 10 - 4
    const shell = i % 18 === 1,
      sz = shell ? 0.065 + rand() * 0.1 : 0.032 + rand() ** 3 * (ring ? 0.43 : 0.17)
    // Reserve coarse coral for rock pockets near the wash. Use the existing
    // grain sites and random stream so vegetation and the creek keep their seed.
    const bed = land(x, z)
    const tone = 0.57 + rand() * 1.27
    const coral = !shell && ring && sz > .087 && sz < .174 && bed > -.04 && bed < .25 && tone > 1
    const id = shell ? (tone > 1.13 ? 'whelk' : 'shell') : coral ? 'coral' : 'pebble'
    batch(
      id === 'pebble' && sz < .19 ? 'pebble-lo' : id,
      material(id, ['DOUBLE', 'STRANDED']),
      x,
      bed - sz * (shell ? 0.053 : 0.075),
      z,
      sz,
      sz * (id === 'pebble' ? 1.46 : 1),
      sz,
      rand() * 6.28,
      [tone, tone, tone],
      sz > 0.12,
      false,
      (rand() - 0.5) * 0.29,
    )
    swash.brush(x, z, sz * 0.42, sz * 0.49, 0, 0.77)
  }
  // Sparse, sorted fragments on the pool rim and inside bends. The
  // shallow sandy middle of the channel stays open and easy to read.
  for (let i = 0; i < 188; i++) {
    const z = 1.28 + rand() * 15.09,
      side = Math.sin(1.25 * z + rand() * 2.1) > 0.07 ? -1 : 1
    const x = section(z) + side * section(z, side === 1 ? 3 : 2) * (0.71 + 0.24 * rand() + 0.36 * rand())
    const size = (0.021 + rand() ** 3 * 0.139) * (z > 11.6 ? 1.44 : 0.71)
    const id = i % 13 === 2 ? 'shell' : 'pebble',
      tone = 0.84 + rand() * 0.68
    const y = land(x, z) - 0.11 * size
    batch(
      id,
      material(id, ['STRANDED', 'DOUBLE']),
      x,
      y,
      z,
      size,
      size * 1.38,
      size,
      rand() * 6.28,
      [tone, tone * 0.98, tone * 0.92],
      size > 0.13,
      false,
    )
  }
  creekStones(env)
  upperStones(env)
  deadfall(env)
  swash.contact?.survey(swash.rocks)
  const valves = env.add(
    geometry(...shellBed(swash.rocks)),
    material('foam', ['NACRE', 'LOCAL_COLOR', 'STRANDED', 'DOUBLE']),
    true,
    false,
  )
  valves.name = 'Shell banks'
  valves.userData.foliageRange = 14
}
