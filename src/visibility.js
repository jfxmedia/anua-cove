// Conservative view culling. All tests are in cove metres. The eye,
// its reflection and the moving sun each have an independent frustum.
import * as T from 'three'
import { changedItems } from './dynamic-attributes.js'
const matrix = new T.Matrix4()
export function viewVolume(camera, out = new T.Frustum()) {
  return out.setFromProjectionMatrix(
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  )
}
function expanded(box, pad) {
  box.min.x -= pad
  box.min.z -= pad
  box.max.x += pad
  box.max.z += pad
  return box
}
function motionBounds(box, flags) {
  // Keep room for angular deflection and wind in every pass.
  if (!flags.FOLIAGE) return box
  const soft = flags.SOFT || flags.FLEX
  const pad = soft ? 0.96 : flags.FROND ? 0.26 : 0.09
  box.min.y -= soft ? 1.1 : flags.FROND ? 0.36 : 0.025
  box.max.y += soft ? 0.74 : flags.FROND ? 0.36 : 0.025
  return expanded(box, pad)
}
function instances(mesh, selection) {
  const geo = mesh.geometry
  if (!geo.boundingBox) geo.computeBoundingBox()
  const transforms = selection ? mesh.instanceMatrix.array : mesh.instanceMatrix.array.slice()
  const colors = selection ? null : mesh.instanceColor.array.slice()
  const hinge = geo.attributes.firstBlade
  const hinges = selection ? null : hinge?.array.slice()
  const ids = selection ? null : new Int32Array(mesh.count).fill(-1)
  const boxes = []
  mesh.computeBoundingSphere()
  mesh.frustumCulled = false
  for (let j = 0; j < mesh.count; j++) {
    const box = geo.boundingBox.clone().applyMatrix4(matrix.fromArray(transforms, j * 16))
    const flags = mesh.material.defines
    boxes.push(motionBounds(box, flags))
  }
  if (!selection) {
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.instanceColor.setUsage(T.DynamicDrawUsage)
  }
  return (frustum, layer) => {
    const bounds = boxes
    let count = 0,
      first = bounds.length,
      end = 0
    for (let j = 0; j < bounds.length; j++) {
      const box = bounds[j]
      // Resident batches need only the output offset and visibility bits
      // for each block of 32. Share the same bounds and caster tests.
      const word = (j >>> 5) * 2
      if (selection && (j & 31) === 0) {
        selection[word] = count
        selection[word + 1] = 0
      }
      if ((layer === 2 && box.max.y < -0.046) || !frustum.intersectsBox(box)) continue
      if (selection) selection[word + 1] |= 1 << (j & 31)
      else if (ids[count] !== j) {
        ids[count] = j
        for (let k = 0; k < 16; k++) mesh.instanceMatrix.array[count * 16 + k] = transforms[j * 16 + k]
        for (let k = 0; k < 3; k++) mesh.instanceColor.array[count * 3 + k] = colors[j * 3 + k]
        if (hinge) hinge.array[count] = hinges[j]
        first = Math.min(first, count)
        end = count + 1
      }
      count++
    }
    mesh.visible = count > 0
    mesh.count = count
    if (end) {
      changedItems(mesh.instanceMatrix, end, first)
      changedItems(mesh.instanceColor, end, first)
      if (hinge) changedItems(hinge, end, first)
    }
  }
}

// r187 exposes multi-draw via the BatchedMesh render path. Only our own
// single-transform shaders use this adapter. They never fetch a batch ID,
// transform or colour texture. Keep the normal buffer path on other revisions.
export function supportsTileBatches(renderer) {
  return T.REVISION === '187' && !!renderer.isAnuaGPU
}

function visible(box, frustum, layer, extra) {
  return (
    (layer !== 2 || box.max.y >= -0.046) &&
    (!frustum || frustum.intersectsBox(box) || extra?.intersectsBox(box))
  )
}

function residentTiles(mesh, geometry, src, tiles) {
  const offsets = new Int32Array(tiles.length)
  const counts = new Int32Array(tiles.length)
  geometry.setIndex(new T.BufferAttribute(src, 1))
  Object.assign(mesh, {
    isBatchedMesh: true,
    _multiDrawStarts: offsets,
    _multiDrawCounts: counts,
    _multiDrawCount: 0,
    _colorsTexture: null,
    _matricesTexture: null,
    _indirectTexture: null,
  })
  // Each pass consumes its spans immediately. Join consecutive tiles to
  // limit driver work. Starts are byte offsets, counts are index elements.
  function select(frustum, layer = 0, extra = null) {
    let end = -1,
      runs = 0,
      total = 0
    for (const tile of tiles) {
      if (!visible(tile.box, frustum, layer, extra)) continue
      if (tile.start === end) counts[runs - 1] += tile.count
      else {
        offsets[runs] = tile.start * src.BYTES_PER_ELEMENT
        counts[runs++] = tile.count
      }
      end = tile.start + tile.count
      total += tile.count
    }
    mesh._multiDrawCount = runs
    geometry.setDrawRange(0, total)
    return geometry
  }
  return { select, dispose() {} }
}

// Cluster existing triangles by the position of one corner, then bound
// all three. Keep the shared vertex attributes, including all original
// normals and UVs. No per-frame copying unless a tile changes visibility.
// A non-uniform grid can choose narrower columns on dense stretches.
// Split each cluster into contiguous spans, preserving its internal order.
export function tileIndex(
  geometry,
  size,
  expand = (b) => b,
  batchMesh = null,
  maxTriangles = Infinity,
  column = null,
) {
  if (maxTriangles !== Infinity && !(Number.isInteger(maxTriangles) && maxTriangles > 0))
    throw new RangeError('Tile spans must contain a positive, whole number of triangles')
  const a = geometry.index.array,
    p = geometry.attributes.position
  const n = Math.min(geometry.drawRange.count, a.length)
  const clusters = [],
    map = new Map()
  const belongs = new Uint32Array(n / 3)
  for (let j = 0; j < n; j += 3) {
    const x = p.getX(a[j]),
      z = p.getZ(a[j])
    const id = (column ? column(x, z, size) : Math.floor(x / size)) + 65536 * Math.floor(z / size)
    let cluster = map.get(id)
    if (!cluster) {
      cluster = { id: clusters.length, count: 0 }
      map.set(id, cluster)
      clusters.push(cluster)
    }
    belongs[j / 3] = cluster.id
    cluster.count += 3
  }
  const src = new a.constructor(n)
  let start = 0
  for (const cluster of clusters) {
    cluster.cursor = start
    start += cluster.count
  }
  for (let j = 0; j < n; j += 3) {
    const cluster = clusters[belongs[j / 3]]
    src[cluster.cursor++] = a[j]
    src[cluster.cursor++] = a[j + 1]
    src[cluster.cursor++] = a[j + 2]
  }
  const tiles = [],
    v = new T.Vector3()
  start = 0
  for (const { cursor: end } of clusters) {
    while (start < end) {
      const count = Math.min(end - start, 3 * maxTriangles)
      const box = new T.Box3()
      for (let j = start; j < start + count; j++) box.expandByPoint(v.fromBufferAttribute(p, src[j]))
      tiles.push({ start, count, box: expand(box, src, start, count) })
      start += count
    }
  }
  if (batchMesh) return residentTiles(batchMesh, geometry, src, tiles)
  for (const tile of tiles) tile.indices = src.subarray(tile.start, tile.start + tile.count)
  const views = new Map()
  function select(frustum, layer = 0, extra = null) {
    let state = views.get(layer)
    if (!state) {
      // Give each pass its own index stream. Drawing a shadow never
      // invalidates the visible index buffer for an unmoving camera.
      const g = views.size ? new T.BufferGeometry() : geometry
      if (g !== geometry) {
        for (const key in geometry.attributes) g.setAttribute(key, geometry.attributes[key])
        g.setIndex(new T.BufferAttribute(new a.constructor(n), 1))
      }
      g.index.setUsage(T.DynamicDrawUsage)
      state = { g, mask: new Int8Array(tiles.length).fill(-1) }
      views.set(layer, state)
    }
    const { g, mask } = state
    let dirty = false
    for (let i = 0; i < tiles.length; i++) {
      const b = tiles[i].box
      const keep = visible(b, frustum, layer, extra) ? 1 : 0
      if (keep !== mask[i]) {
        mask[i] = keep
        dirty = true
      }
    }
    if (dirty) {
      let count = 0
      for (let i = 0; i < tiles.length; i++)
        if (mask[i]) {
          const part = tiles[i].indices
          g.index.array.set(part, count)
          count += part.length
        }
      g.setDrawRange(0, count)
      if (count) {
        g.index.clearUpdateRanges()
        g.index.addUpdateRange(0, count)
        g.index.needsUpdate = true
      }
    }
    return g
  }
  return {
    select,
    dispose(keep) {
      for (const { g } of views.values()) if (g !== keep) g.dispose()
    },
  }
}

export function sceneryVisibility(world, light, multiDraw = false, batches = null) {
  const jobs = [[], [], [], []],
    disposers = []
  const eye = new T.Frustum(),
    sun = new T.Frustum(),
    mirror = new T.Frustum()
  const all = { intersectsBox: () => true }
  const origin = new T.Vector3()
  let needsMirror = true
  const moving = {
    intersectsBox: (b) =>
      sun.intersectsBox(b) &&
      (shadowReach(b, eye.planes, light) || (needsMirror && shadowReach(b, mirror.planes, light))),
  }
  function cameras(main, reflection, refresh = true) {
    needsMirror = refresh
    origin.copy(main.position)
    viewVolume(main, eye)
    if (refresh) viewVolume(reflection, mirror)
  }
  world.traverse((mesh) => {
    if (!mesh.isMesh || mesh.isSkinnedMesh || mesh.userData.moving || !mesh.frustumCulled) return
    const flags = mesh.material.defines
    let job
    if (mesh.isInstancedMesh && mesh.instanceColor) job = instances(mesh, batches?.register(mesh))
    else if (flags.LOCAL_COLOR && mesh.geometry.index && mesh.geometry.index.count > 2800) {
      const index = tileIndex(
        mesh.geometry,
        flags.GROUND ? 2.6 : 1.85,
        (b) => motionBounds(b, flags),
        multiDraw ? mesh : null,
      )
      mesh.frustumCulled = false
      job = (volume, layer) => {
        mesh.geometry = index.select(volume, layer)
        mesh.visible = mesh.geometry.drawRange.count > 0
      }
      disposers.push(() => index.dispose(mesh.geometry))
    } else return
    // The far beach is behind the island. Do not submit its tiny shell,
    // litter and herb meshes through several dozen metres of forest.
    // Keep all canopy, palms, large rock silhouettes and terrain.
    let reach = Infinity
    const id = mesh.material.name
    if (flags.GRASS || flags.BLOOM || id === 'chip') reach = 20
    else if (flags.ROOTS || flags.MOSS || id === 'pebble' || id === 'shell') reach = 24
    else if (flags.MUSA) reach = 42
    else if (flags.FLEX || flags.SOFT) reach = 30
    reach = mesh.userData.foliageRange ?? reach
    if (Number.isFinite(reach)) {
      const activate = job
      const bounds = new T.Sphere(origin, reach)
      const nearby = { intersectsBox: (b) => bounds.intersectsBox(b) && nearby.volume.intersectsBox(b) }
      job = (volume, layer) => {
        nearby.volume = volume
        // Fixed shadow caches and startup buffers must stay independent
        // of the current eye. Wind casters track the same range as color.
        activate(layer === 1 || volume === all ? volume : nearby, layer)
      }
    }
    for (let i = 0; i < 4; i++) if (mesh.layers.isEnabled(i)) jobs[i].push(job)
  })
  function prepare(camera, layer) {
    const view = viewVolume(camera, layer === 0 ? eye : layer === 2 ? mirror : sun)
    for (const activate of jobs[layer]) activate(layer === 3 ? moving : view, layer)
    return view
  }
  return {
    prepare,
    // Only during loading. Materialize each pass's independent index buffer
    // once, even for batches completely behind the starting camera.
    prepareAll(layer) {
      for (const activate of jobs[layer]) activate(all, layer)
    },
    eye,
    get mirror() {
      return needsMirror ? mirror : null
    },
    cameras,
    dispose() {
      for (const release of disposers) release()
      batches?.dispose()
    },
  }
}

// The moving map covers far more trees than can shadow the image. Sweep
// caster bounds along the sun ray and clip the interval against every
// camera plane. The gutter covers the filter kernel, bias and thin mist.
// This never applies to the static depth map reused across camera moves.
function shadowReach(box, planes, sun) {
  let enter = 0,
    exit = 80
  for (let i = 0; i < 6; i++) {
    const { normal: n, constant } = planes[i]
    const d =
      constant +
      0.28 +
      n.x * (n.x > 0 ? box.max.x : box.min.x) +
      n.y * (n.y > 0 ? box.max.y : box.min.y) +
      n.z * (n.z > 0 ? box.max.z : box.min.z)
    const rate = n.dot(sun)
    if (rate > 0) exit = Math.min(exit, d / rate)
    else if (rate < 0) enter = Math.max(enter, d / rate)
    else if (d < 0) return false
    if (exit < enter) return false
  }
  return true
}
