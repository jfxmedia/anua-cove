// Conservative view culling. All tests are in cove metres. The eye,
// its reflection and the moving sun each have an independent frustum.
import { westernReach } from './distant-forest.js'
import { maxClusterStep, terrainClusters, terrainLens } from './terrain-clusters.js'
import { blockGrid, distantGrid, surveyFaceError } from './terrain-detail.js'
import * as T from 'three'
import { stoneCore, vegetationOcclusion } from './occlusion.js'
import { changedItems } from './dynamic-attributes.js'
import { facingEnvelope, behindEnvelope } from './terrain-facing.js'
const matrix = new T.Matrix4()

// A moving shadow, reflection and eye pass can each visit thousands of
// plant boxes. Evaluate Three's farthest corner directly, without writing
// a temporary vector for every plane. Keep Plane.distanceToPoint's order
// and its strict comparison so a box touching the plane still survives.
class SceneryFrustum extends T.Frustum {
  intersectsBox({ min, max }) {
    for (let i = 0; i < 6; i++) {
      const { normal: n, constant } = this.planes[i]
      if (n.x * (n.x > 0 ? max.x : min.x) +
          n.y * (n.y > 0 ? max.y : min.y) +
          n.z * (n.z > 0 ? max.z : min.z) + constant < 0) return false
    }
    return true
  }
}

// Custom filters can exclude children even inside all six planes.
function plainFrustum(view) {
  return view instanceof T.Frustum && (view.intersectsBox === T.Frustum.prototype.intersectsBox ||
    view.intersectsBox === SceneryFrustum.prototype.intersectsBox)
}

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
const travel = new T.Vector3()
function motionBounds(box, flags, rest = box, attributes, indices, start, count) {
  // Keep room for angular deflection and wind in every pass.
  if (!flags.FOLIAGE) return box
  const breeze = attributes?.palmFlex ?? attributes?.breeze
  if (flags.FROND && breeze) {
    // Palm tips can have bend > 1. Bound both oscillations in surfaces.js
    // with gust <= .92 and |wave| <= 1.47, plus 5 mm for float rounding.
    let bend = 0
    for (let j = start; j < start + count; j++)
      bend = Math.max(bend, Math.abs(breeze.getX(indices[j])))
    // Wet pinnae add up to .043 m of load and .024 m of impulse per bend.
    return box.expandByVector(travel.set(0.187, 0.362, 0.12).multiplyScalar(bend).addScalar(0.005))
  }
  const soft = flags.SOFT || flags.FLEX
  if (soft) {
    // Most blades only flutter. An instanced frond's pivot lies inside
    // its scan, but a tiled tip may be several cells from its hinge.
    const hinge = attributes?.hinge
    let amount = 1
    if (hinge) {
      const pivots = new T.Box3(),
        point = new T.Vector3()
      if (breeze) amount = 0
      for (let j = start; j < start + count; j++) {
        pivots.expandByPoint(point.fromBufferAttribute(hinge, indices[j]))
        if (breeze) amount = Math.max(amount, Math.abs(breeze.getX(indices[j])))
      }
      box.pivots = pivots
    }
    // flutter() peaks at .036 m. The banana rib adds a gain up to 2.45.
    // Only tighten the idle box. Keep the full bounds below for contact.
    const pulse = 0.036 * amount * (flags.MUSA ? 2.45 : 1)
    travel.set(0.76, 0.63, 0.27).multiplyScalar(pulse).addScalar(0.005)
    travel.y += .043 * amount
    if (flags.COAST_PALM) travel.set(.35, .24, .35).multiplyScalar(amount).addScalar(.005)
    box.wind = rest.clone().expandByVector(travel)
  }
  const pad = soft ? 0.96 : flags.FROND ? 0.26 : 0.09
  box.min.y -= soft ? 1.1 : flags.FROND ? 0.44 : 0.068
  box.max.y += soft ? 0.74 : flags.FROND ? 0.44 : 0.068
  return expanded(box, pad)
}
// The large eastern forest batches alternate species along kilometre-long
// generation rows. A selection word is therefore not a spatial group.
// Bucket original IDs without changing the resident source or draw order.
function forestSelection(boxes, selection, mesh) {
  const whole = new T.Box3(), regions = new Map()
  for (let id = 0; id < boxes.length; id++) {
    const box = boxes[id]
    const x = Math.floor((box.min.x + box.max.x) / 72)
    const z = Math.floor((box.min.z + box.max.z) / 72)
    const regionKey = `${Math.floor(x / 4)},${Math.floor(z / 4)}`
    let region = regions.get(regionKey)
    if (!region) {
      region = { box: new T.Box3(), cells: new Map() }
      regions.set(regionKey, region)
    }
    const key = `${x},${z}`
    let cell = region.cells.get(key)
    if (!cell) {
      cell = { box: new T.Box3(), ids: [] }
      region.cells.set(key, cell)
    }
    cell.box.union(box)
    cell.ids.push(id)
  }
  const coarse = []
  for (const { box, cells } of regions.values()) {
    const children = [...cells.values()]
    for (const cell of children) {
      box.union(cell.box)
      cell.ids = Uint32Array.from(cell.ids)
    }
    whole.union(box)
    coarse.push({ box, children })
  }
  return (volume) => {
    selection.fill(0)
    let count = 0
    if (volume.intersectsBox(whole)) {
      for (const region of coarse) {
        if (!volume.intersectsBox(region.box)) continue
        for (const cell of region.children) {
          if (!volume.intersectsBox(cell.box)) continue
          // Far views can include whole stands. Skip the individual
          // tests only after the complete cell clears both blend limits.
          const full = volume.containsTiles?.(cell.box)
          for (const id of cell.ids) {
            if (full || volume.intersectsBox(boxes[id])) selection[(id >>> 5) * 2 + 1] |= 1 << (id & 31)
          }
        }
      }
      // Prefix offsets must follow original IDs, not the bucket traversal.
      for (let i = 0; i < selection.length; i += 2) {
        selection[i] = count
        let bits = selection[i + 1]
        bits -= (bits >>> 1) & 0x55555555
        bits = (bits & 0x33333333) + ((bits >>> 2) & 0x33333333)
        count += (((bits + (bits >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24
      }
    }
    mesh.visible = count > 0
    mesh.count = count
  }
}
// A rotated rock can pass the world box test even when its entire scan
// misses the lens. Only refine the four side planes (keep the original
// near/far clipping), with 5 mm of clearance for float32 rounding.
const stoneMargin = 0.005
const stoneCenter = new T.Vector3(), stonePlane = new T.Vector4()
const identity = new T.Matrix4()
function outsideStone(planes, box, transforms, offset, geometry) {
  box.getCenter(stoneCenter)
  const { min, max } = geometry.boundingBox
  const p = geometry.attributes.position.array
  for (let i = 0; i < 4; i++) {
    const plane = planes[i]
    if (plane.distanceToPoint(stoneCenter) >= -stoneMargin) continue
    // Pull the world plane back to local space. With no renormalization
    // its distances remain in metres even under non-uniform scale.
    matrix.fromArray(transforms, offset).transpose()
    const { x, y, z, w } = stonePlane.copy(plane.normal)
      .setW(plane.constant + stoneMargin).applyMatrix4(matrix)
    if (x * (x > 0 ? max.x : min.x) +
        y * (y > 0 ? max.y : min.y) +
        z * (z > 0 ? max.z : min.z) + w < 0) return true
    // Reject only if every vertex lies beyond this same plane. Vertices
    // outside different planes can still make a triangle across the view.
    let j = 0
    while (j < p.length && x * p[j] + y * p[j + 1] + z * p[j + 2] + w < 0) j += 3
    if (j === p.length) return true
  }
  return false
}
// A turned plant's local box contains empty corners. Fit a second box at
// 45 degrees once per batch. Both contain every vertex, so their world
// intersection does too, even under a tilted or non-uniform transform.
const diagonal = new T.Matrix4().makeRotationY(Math.PI / 4)
const undoDiagonal = diagonal.clone().transpose()
const oriented = new T.Matrix4(), clipped = new T.Box3()
function diagonalBounds(position) {
  const box = new T.Box3(), point = new T.Vector3()
  for (let i = 0; i < position.count; i++)
    box.expandByPoint(point.fromBufferAttribute(position, i).applyMatrix4(diagonal))
  return box
}
function instances(mesh, batches, blockers, track) {
  const selection = batches?.register(mesh)
  const geo = mesh.geometry
  if (!geo.boundingBox) geo.computeBoundingBox()
  const transforms = selection ? mesh.instanceMatrix.array : mesh.instanceMatrix.array.slice()
  const colors = selection ? null : mesh.instanceColor.array.slice()
  const hinge = geo.attributes.firstBlade
  const hinges = selection ? null : hinge?.array.slice()
  const ids = selection ? null : new Int32Array(mesh.count).fill(-1)
  const boxes = []
  const flags = mesh.material.defines
  const p = geo.attributes.position
  const stone = flags.STONE && !flags.FOLIAGE && !flags.FLOOR_PATCH &&
    !p.isInterleavedBufferAttribute && p.itemSize === 3 && p.array instanceof Float32Array
  const fit = (flags.SOFT || flags.COMPOUND || flags.WOOD) && diagonalBounds(p)
  mesh.computeBoundingSphere()
  mesh.frustumCulled = false
  for (let j = 0; j < mesh.count; j++) {
    const box = geo.boundingBox.clone().applyMatrix4(matrix.fromArray(transforms, j * 16))
    if (fit) {
      oriented.multiplyMatrices(matrix, undoDiagonal)
      clipped.copy(fit).applyMatrix4(oriented).expandByScalar(0.005).intersect(box)
      // Soft plants retain the old swept box for the entire spring arc.
      if (!flags.SOFT) box.copy(clipped)
    }
    track?.(box)
    // The stem and its crown use the planted origin for both LODs. The
    // selected box must contain that point even when only the upper leaves
    // are in the scan. The GPU selector receives this same conservative box.
    if (flags.TREE_ORIGIN || flags.DISTANT) box.expandByPoint(travel.setFromMatrixPosition(matrix))
    if (stone && blockers && flags.DOUBLE && !flags.RANGE_FADE) box.core = stoneCore(mesh.name, box, matrix)
    boxes.push(motionBounds(box, flags, fit ? clipped : box))
  }
  // The largest inland understory batches have the same scattered
  // planting order as the trees. Cull their cells before testing occlusion.
  const forest = !flags.SOFT && !flags.FLEX &&
    /^(?:inland-)?(?:tree|leaves)-(?:lo|growth-[12])$/.test(mesh.name)
  const inland = blockers && flags.SOFT && boxes.length >= 1024
  if (selection && flags.DISTANT && boxes.length >= 256) return forestSelection(boxes, selection, mesh)
  if (selection && boxes.length >= 256 && !mesh.layers.isEnabled(2) &&
      flags.RANGE_FADE && (forest || inland)) {
    const select = forestSelection(boxes, selection, mesh)
    // Only the non-interactive compound crowns use indirect draws. Keep
    // CPU selection for the sun sweep, startup samples and custom views.
    // The GPU may submit extra occluded crowns, still tested by depth.
    const gpu = forest && flags.COMPOUND && flags.FOLIAGE && geo.index &&
      !mesh.userData.minRange && Number.isFinite(mesh.userData.foliageRange) &&
      batches.registerForest?.(batches.get(mesh), boxes)
    if (!gpu) return select
    return (volume, layer) => {
      const range = geo.drawRange
      gpu.planes = layer === 0 && plainFrustum(volume.volume) &&
        range.start === 0 && range.count >= geo.index.count ? volume.volume.planes : null
      if (!gpu.planes) return select(volume)
      mesh.visible = true
      mesh.count = boxes.length
    }
  }
  if (!selection) {
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.instanceColor.setUsage(T.DynamicDrawUsage)
  }
  // Mountain rows span more than a kilometre. Reject whole selection
  // words before visiting individual instances. Keep indices stable for
  // contact pivots, resident GPU transforms and each shadow/mirror pass.
  const groups = []
  if (boxes.length >= 256) {
    for (let j = 0; j < boxes.length; j += 32) {
      const group = new T.Box3()
      for (let k = j; k < Math.min(j + 32, boxes.length); k++) group.union(boxes[k])
      groups.push(group)
    }
  }
  // A second, conservative level skips up to eight adjacent words at a
  // time. Use union bounds only for rejection; accepted children still
  // receive their original tests and compact in the same order.
  const chunks = []
  let whole = null
  if (groups.length >= 8) {
    whole = new T.Box3()
    for (let j = 0; j < groups.length; j += 8) {
      const chunk = new T.Box3()
      for (let k = j; k < Math.min(j + 8, groups.length); k++) chunk.union(groups[k])
      chunks.push(chunk)
      whole.union(chunk)
    }
  }
  return (frustum, layer) => {
    if (whole && !frustum.intersectsBox(whole)) {
      selection?.fill(0)
      mesh.visible = false
      mesh.count = 0
      return
    }
    const bounds = boxes
    const casters = layer === 1 && mesh.userData.sunCasters
    const sides = stone && layer === 0 && mesh.matrixWorld.equals(identity) && frustum.planes
    let count = 0,
      first = bounds.length,
      end = 0
    for (let j = 0; j < bounds.length; j++) {
      const box = bounds[j]
      // Resident batches need only the output offset and visibility bits
      // for each block of 32. Share the same bounds and caster tests.
      const word = (j >>> 5) * 2
      if ((j & 31) === 0) {
        // Check the hierarchy only at word boundaries, not each blade.
        // Reflections often keep most of the near ridge visible; the
        // whole-batch rejection remains useful there without extra chunks.
        if (layer !== 2 && chunks.length > 1 && (j & 255) === 0 &&
            !frustum.intersectsBox(chunks[j >>> 8])) {
          if (selection) {
            const limit = Math.min(word + 16, selection.length)
            for (let k = word; k < limit; k += 2) {
              selection[k] = count
              selection[k + 1] = 0
            }
          }
          j += 255
          continue
        }
        if (selection) {
          selection[word] = count
          selection[word + 1] = 0
        }
        if (groups.length) {
          const group = groups[j >>> 5]
          if (!frustum.intersectsBox(group)) {
            j += 31
            continue
          }
          // A complete word of compound leaves fits in the lens and in
          // range. Once the occlusion test keeps this group, take it whole.
          if (selection && flags.COMPOUND && frustum.containsWord?.(group)) {
            const n = Math.min(32, bounds.length - j)
            selection[word + 1] = 0xffffffff >>> (32 - n)
            count += n
            j += 31
            continue
          }
        }
      }
      if (casters && !casters[j]) continue
      if ((layer === 2 && box.max.y < -0.046) || !frustum.intersectsBox(box)) continue
      if (sides && outsideStone(sides, box, transforms, j * 16, geo)) continue
      if (sides && box.core && mesh.material.visible && mesh.material.depthTest && mesh.material.depthWrite)
        blockers.stone(box.core)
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

// A dense bed can straddle a side of the lens. Only visit its smaller
// ranges if the corner farthest outside a plane actually crosses it.
function crossesEdge(box, planes) {
  const { min, max } = box
  for (let i = 0; i < planes.length; i++) {
    const { normal: n, constant } = planes[i]
    if (constant + n.x * (n.x > 0 ? min.x : max.x) +
        n.y * (n.y > 0 ? min.y : max.y) +
        n.z * (n.z > 0 ? min.z : max.z) < 0) return true
  }
  return false
}

// Same closest point as clamping the anchor to the box. The squared
// radius is shared by the entire batch for this pass.
function inRange({ min, max }, origin, radius2) {
  const x = Math.max(0, min.x - origin.x, origin.x - max.x)
  const y = Math.max(0, min.y - origin.y, origin.y - max.y)
  const z = Math.max(0, min.z - origin.z, origin.z - max.z)
  return x * x + y * y + z * z <= radius2
}

function farthestSquared(box, origin) {
  const x = Math.max(origin.x - box.min.x, box.max.x - origin.x)
  const y = Math.max(origin.y - box.min.y, box.max.y - origin.y)
  const z = Math.max(origin.z - box.min.z, box.max.z - origin.z)
  return x * x + y * y + z * z
}

// For a cell intersecting the view, only planes crossing the cell can
// exclude any child. Use the same dot-product order as Three's Plane.
function crossingPlanes({ min, max }, planes) {
  let mask = 0
  for (let i = 0; i < 6; i++) {
    const { normal: n, constant } = planes[i]
    if (n.x * (n.x > 0 ? min.x : max.x) +
        n.y * (n.y > 0 ? min.y : max.y) +
        n.z * (n.z > 0 ? min.z : max.z) + constant < 0) mask |= 1 << i
  }
  return mask
}

function markCell(cell, planes, mask, selected, reflected) {
  const { ids, bounds } = cell
  // An interior cell needs no per-tile bounds reads. The mirror still
  // clips individual tiles when the cell crosses its waterline cutoff.
  if (!mask && (!reflected || cell.box.min.y >= -0.046)) {
    for (let j = 0; j < ids.length; j++) {
      const i = ids[j]
      selected[i >>> 5] |= 1 << (i & 31)
    }
    return
  }
  for (let j = 0; j < ids.length; j++) {
    const k = j * 6
    if (reflected && bounds[k + 4] < -0.046) continue
    let remaining = mask
    while (remaining) {
      const { normal: n, constant } = planes[31 - Math.clz32(remaining & -remaining)]
      if (n.x * bounds[n.x > 0 ? k + 3 : k] +
          n.y * bounds[n.y > 0 ? k + 4 : k + 1] +
          n.z * bounds[n.z > 0 ? k + 5 : k + 2] + constant < 0) break
      remaining &= remaining - 1
    }
    if (!remaining) {
      const i = ids[j]
      selected[i >>> 5] |= 1 << (i & 31)
    }
  }
}

// Cull in spatial order, then decode the survivors in source order.
function spatialTiles(mesh, geometry, src, tiles, size, whole) {
  const cells = new Map(), span = 6 * size
  const starts = new Uint32Array(tiles.length + 1)
  // One trailing zero bit closes the last run, even for a multiple of 32.
  const selected = new Uint32Array((tiles.length >>> 5) + 1)
  for (let i = 0; i < tiles.length; i++) {
    const { box, start } = tiles[i]
    starts[i] = start
    const { min, max } = box
    const x = Math.floor((min.x + max.x) * 0.5 / span)
    const z = Math.floor((min.z + max.z) * 0.5 / span)
    // The two survey resolutions are independent index streams.
    const key = x + z * 65536 + (box.distant ? 2 ** 40 : 0)
    let cell = cells.get(key)
    if (!cell) {
      cell = { box: new T.Box3(), ids: [] }
      cell.box.distant = box.distant
      cells.set(key, cell)
    }
    cell.box.union(box)
    cell.ids.push(i)
  }
  starts[tiles.length] = src.length
  const blocks = Array.from(cells.values())
  // Keep each cell's bounds contiguous in CPU memory. These are the
  // exact expanded corners, without a second rounding or quantization.
  for (const cell of blocks) {
    cell.ids = Uint32Array.from(cell.ids)
    cell.bounds = new Float64Array(cell.ids.length * 6)
    for (let j = 0; j < cell.ids.length; j++) {
      const { min, max } = tiles[cell.ids[j]].box
      min.toArray(cell.bounds, j * 6)
      max.toArray(cell.bounds, j * 6 + 3)
    }
  }
  const offsets = mesh._multiDrawStarts, counts = mesh._multiDrawCounts
  function select(frustum, layer = 0, extra = null) {
    if (whole && !visible(whole, frustum, layer, extra)) {
      mesh._multiDrawCount = 0
      geometry.setDrawRange(0, 0)
      return geometry
    }
    const simple = !extra && plainFrustum(frustum)
    const nested = layer === 0 && !extra && frustum?.containsTiles
    const back = layer === 0 && !extra && frustum?.backFacing
    selected.fill(0)
    for (const cell of blocks) {
      const { box, ids } = cell
      if (!visible(box, frustum, layer, extra)) continue
      // Distance-filtered cells use the same plane mask only if every
      // child clears the transition. Otherwise keep the exact tile test.
      const planes = simple ? frustum.planes : !extra && frustum?.tilePlanes?.(box)
      if (planes) {
        markCell(cell, planes, crossingPlanes(box, planes), selected, layer === 2)
      } else {
        const full = nested && frustum.containsTiles(box)
        for (let j = 0; j < ids.length; j++) {
          const i = ids[j]
          if (full || visible(tiles[i].box, frustum, layer, extra)) {
            selected[i >>> 5] |= 1 << (i & 31)
          }
        }
      }
    }
    // Each transition opens or closes one run. Carry the previous high
    // bit across words so adjacent spans stay merged at tile 32, 64, ...
    let carry = 0, start = -1, runs = 0, total = 0
    for (let w = 0; w < selected.length; w++) {
      const word = selected[w]
      let changes = word ^ ((word << 1) | carry)
      carry = word >>> 31
      while (changes) {
        const tile = w * 32 + 31 - Math.clz32(changes & -changes)
        if (start < 0) start = tile
        else {
          // Trim only the ends of an existing draw. Once a face can be
          // visible, testing farther into the run cannot shorten that end.
          let lo = start, hi = tile
          if (back) {
            while (lo < hi && back(tiles[lo].box)) lo++
            while (hi > lo + 1 && back(tiles[hi - 1].box)) hi--
          }
          if (lo < hi) {
            const at = starts[lo], end = starts[hi]
            offsets[runs] = at * src.BYTES_PER_ELEMENT
            counts[runs++] = end - at
            total += end - at
          }
          start = -1
        }
        changes &= changes - 1
      }
    }
    mesh._multiDrawCount = runs
    geometry.setDrawRange(0, total)
    return geometry
  }
  return { select, dispose() {} }
}

function residentTiles(mesh, geometry, src, tiles, groupScenery, size, capacity) {
  const offsets = new Int32Array(capacity)
  const counts = new Int32Array(capacity)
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
  // Bounds already include wind and contact travel. Keep full and coarse
  // grids separate so terrain selection can reject an entire block safely.
  const flags = mesh.material?.defines
  const stride = flags?.FROND ? 6 : 16
  const grouped = groupScenery && tiles.length >= 2 * stride
  const blocks = []
  // Mixed surveys need the original per-region distance decisions.
  const spatial = grouped && (flags?.CANOPY || flags?.HEADLAND ||
    (flags?.GROUND && !tiles[0].box.region))
  const bed = groupScenery && flags?.FOLIAGE && tiles.length >= 8
  // A union of both survey resolutions has no single distant flag.
  // Test those patch bounds in the owning pass before filtering cells.
  const whole = (spatial && !mesh.userData.gridSize && !mesh.userData.homeGridSize &&
    !mesh.userData.headlandGridSize) || bed ? new T.Box3() : null
  if (whole) for (const tile of tiles) whole.union(tile.box)
  if (spatial && capacity === tiles.length) return spatialTiles(mesh, geometry, src, tiles, size, whole)
  if (grouped) {
    for (let i = 0; i < tiles.length;) {
      const first = i, box = new T.Box3()
      box.distant = tiles[i].box.distant
      box.region = tiles[i].box.region
      do box.union(tiles[i++].box)
      while (i < tiles.length && i - first < stride && tiles[i].box.distant === box.distant && tiles[i].box.region === box.region)
      const start = tiles[first].start
      blocks[first] = { box, end: i, start, count: tiles[i - 1].start + tiles[i - 1].count - start }
    }
  }
  // Each pass consumes its spans immediately. Join consecutive tiles to
  // limit driver work. Starts are byte offsets, counts are index elements.
  function select(frustum, layer = 0, extra = null) {
    let end = -1,
      runs = 0,
      total = 0
    if (whole && !visible(whole, frustum, layer, extra)) {
      mesh._multiDrawCount = 0
      geometry.setDrawRange(0, 0)
      return geometry
    }
    // A full cell can skip testing its tiles. Custom volume filters must
    // explicitly certify the entire block, including range and LOD.
    const simple = layer === 0 && !extra && plainFrustum(frustum)
    const nested = layer === 0 && !extra && frustum?.containsTiles
    for (let i = 0; i < tiles.length;) {
      const block = blocks[i]
      if (block && !visible(block.box, frustum, layer, extra)) {
        i = block.end
        continue
      }
      let tile
      if (block && (simple ? !crossesEdge(block.box, frustum.planes) : nested && frustum.containsTiles(block.box))) {
        i = block.end
        tile = block
      } else {
        tile = tiles[i++]
        if (!visible(tile.box, frustum, layer, extra)) continue
      }
      const parts = tile.parts && layer === 0 && frustum?.refine?.(tile.box) ? tile.parts : null
      const length = parts ? parts.length : 1
      for (let j = 0; j < length; j++) {
        const span = parts ? parts[j] : tile
        if (parts && !frustum.volume.intersectsBox(span.box)) continue
        if (span.start === end) counts[runs - 1] += span.count
        else {
          offsets[runs] = span.start * src.BYTES_PER_ELEMENT
          counts[runs++] = span.count
        }
        end = span.start + span.count
        total += span.count
      }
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
  // Group bounds only reject; the frustum still checks each surviving
  // tile with its own metadata (including the refined sea flag).
  groupScenery = false,
  cell = null,
  independent = false,
  staticFacing = false,
) {
  if (maxTriangles !== Infinity && !(Number.isInteger(maxTriangles) && maxTriangles > 0))
    throw new RangeError('Tile spans must contain a positive, whole number of triangles')
  const full = geometry.index.array
  const p = geometry.attributes.position
  const staticSurvey = staticFacing && !p.isInterleavedBufferAttribute && p.itemSize === 3 &&
    p.array instanceof Float32Array
  const grid = batchMesh?.userData?.gridSize
  // The western survey and offshore silhouettes need their full mesh
  // locally. Use the same stitched edges as the ridge for skyline views.
  const horizon = !independent && (batchMesh?.userData?.homeGridSize || batchMesh?.userData?.headlandGridSize)
  const levels = grid || horizon
  const coarse = levels && distantGrid(...levels, full.constructor)
  const mixedGrid = independent && (grid || batchMesh?.userData?.homeGridSize)
  const local = mixedGrid && blockGrid(...mixedGrid, full.constructor)
  const n = local || coarse ? full.length + (coarse?.length || 0) + (local?.length || 0) : Math.min(geometry.drawRange.count, full.length)
  const a = local || coarse ? new full.constructor(n) : full
  if (local || coarse) {
    a.set(full)
    if (coarse) a.set(coarse, full.length)
    if (local) a.set(local, full.length + (coarse?.length || 0))
    geometry.computeBoundingBox()
  }
  const clusters = [],
    map = new Map()
  const columns = mixedGrid?.[0], across = columns && Math.ceil((columns - 1) / 32)
  const maps = [], regions = [], mixedStart = full.length + (coarse?.length || 0)
  const belongs = new Uint32Array(n / 3)
  for (let j = 0; j < n; j += 3) {
    const x = p.getX(a[j]),
      z = p.getZ(a[j])
    const id =
      (j >= full.length ? 2 ** 40 : 0) +
      (cell ? cell(x, z, size) :
        (column ? column(x, z, size) : Math.floor(x / size)) + 65536 * Math.floor(z / size))
    let region, lookup = map
    let distant = j >= full.length
    if (local && (j < full.length || j >= mixedStart)) {
      const i = a[j], k = a[j + 1], l = a[j + 2]
      // A triangle belongs to the block owning its minimum cell corner.
      // This even holds for coarse fans touching the far side of the block.
      const ix = Math.floor(Math.min(i % columns, k % columns, l % columns) / 32)
      const iz = Math.floor(Math.min(i,k,l) / columns / 32)
      const index = ix + iz * across
      region = regions[index] ??= { box: new T.Box3(), far: false, epoch: -1, error: 0 }
      lookup = maps[index] ??= new Map()
      if (j >= mixedStart) {
        distant = 2
        region.error = Math.max(region.error, surveyFaceError(p, columns, i, k, l))
      }
    }
    let cluster = lookup.get(id)
    if (!cluster) {
      cluster = { id: clusters.length, count: 0, distant, region }
      lookup.set(id, cluster)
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
  const buildFacing = staticSurvey && groupScenery && clusters.length >= 32
  // Keep the original tile order and range tests. Child boxes only
  // refine the main camera, never the sun or mirrored view.
  const flags = groupScenery && batchMesh?.material?.defines
  const blades = flags?.FLEX && (flags.GRASS || flags.BLADE || flags.STALK)
  const debris = flags?.ROOTS || (flags?.WOOD && batchMesh.material.name === 'chip')
  const detail = blades ? 512 : debris ? 128 : Infinity
  let capacity = 0
  start = 0
  for (const { cursor: end, distant, region } of clusters) {
    while (start < end) {
      const count = Math.min(end - start, 3 * maxTriangles)
      const box = new T.Box3()
      const facing = buildFacing ? facingEnvelope(p, src, start, count, box) : null
      if (!buildFacing) for (let j = start; j < start + count; j++) box.expandByPoint(v.fromBufferAttribute(p, src[j]))
      if (coarse || local) box.distant = distant
      if (region) {
        box.region = region
        if (!distant) region.box.union(box)
      }
      const tile = { start, count, box: expand(box, src, start, count) }
      if (facing) tile.box.facing = facing
      if (count > 3 * detail) {
        tile.parts = []
        for (let first = start; first < start + count; first += 3 * detail) {
          const n = Math.min(3 * detail, start + count - first)
          const bounds = new T.Box3()
          for (let j = first; j < first + n; j++)
            bounds.expandByPoint(v.fromBufferAttribute(p, src[j]))
          // Retain the full flutter envelope and a rounding margin.
          const part = blades ? expand(bounds, src, first, n).wind : bounds.expandByScalar(0.005)
          tile.parts.push({ start: first, count: n, box: part })
        }
      }
      capacity += tile.parts?.length ?? 1
      tiles.push(tile)
      start += count
    }
  }
  if (batchMesh) return residentTiles(batchMesh, geometry, src, tiles, groupScenery, size, capacity)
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

// The home grid has a dense surveyed beach and much wider cells outside.
// Split only its dense region, avoiding thousands of sparse offshore bins.
// All three triangle corners still bound the tile, including boundaries.
export function homeTerrainTile(x, z, size) {
  if (Math.abs(x) <= 17 && z >= -11 && z <= 21)
    return 2 ** 39 + Math.floor(x / (size / 2)) + 65536 * Math.floor(z / (size / 2))
  return Math.floor(x / size) + 65536 * Math.floor(z / size)
}

// The low-frequency mirror needs the palm canopy and tree trunks all the
// way to the horizon. Keep short plants near the creek and low viewpoints.
const understory = new Set([
  'blade',
  'arum',
  'calathea',
  'fern',
  'musa',
  'parlor',
  'bloom',
  'grass',
  'epiphyte',
])

export function sceneryVisibility(world, light, multiDraw = false, batches = null, terrainBlocks = false, occlude = false, clusterLod = false, plants = null) {
  const blockers = occlude && multiDraw && !terrainBlocks ? vegetationOcclusion() : null
  const jobs = [[], [], [], []],
    disposers = []
  const eye = new SceneryFrustum(),
    sun = new SceneryFrustum(),
    mirror = new SceneryFrustum()
  const waterView = { intersectsBox: box => eye.intersectsBox(box) && !blockers.behindBank(box) }
  const all = { intersectsBox: () => true }
  const allFine = { intersectsBox: (b) => b.distant === false }
  const origin = new T.Vector3()
  const mainLens = new T.Vector3()
  let perspective = false
  const backFacing = box => behindEnvelope(box.facing, mainLens)
  const props = new SceneryFrustum()
  // Cull the fixed shadow pass against the light, without applying
  // perspective error estimates from the player's view to the sun.
  const lenses = clusterLod && multiDraw ? [{}, { scale: Infinity }, {}] : null
  const fades = []
  const contact = new T.Box3()
  let epoch = 0, reduced = false,
    needsMirror = true,
    activeContact = false
  // The trail floor shares one list between the eye and the moving map.
  // A sweep includes the original bounds at t=0 and offscreen casters
  // whose shadows reach either view. The rest of the scenery has separate lists.
  const floor = {
    intersectsBox: (b) =>
      shadowReach(b, eye.planes, light) || (needsMirror && shadowReach(b, mirror.planes, light)),
  }
  const moving = {
    intersectsBox: (b) => sun.intersectsBox(b) && floor.intersectsBox(b),
  }
  function cameras(
    main,
    reflection,
    refresh = true,
    active = null,
    anchor = main.position,
    simplify = false,
    height = 0,
  ) {
    epoch++
    if (lenses) {
      terrainLens(main, height, lenses[0])
      if (refresh) terrainLens(reflection, height, lenses[2])
    }
    reduced = simplify
    // Use pivot locations even during paused flight. Include springs that
    // are still settling and allow for Float32 hinge quantization.
    activeContact = !!active?.size
    contact.makeEmpty()
    if (active) {
      for (const blade of active) contact.expandByPoint(blade.pivot)
      contact.expandByScalar(0.001)
    }
    needsMirror = refresh
    origin.copy(anchor)
    for (const sphere of fades) sphere.set(origin.x, origin.y, origin.z, sphere.w)
    viewVolume(main, eye)
    if (refresh) viewVolume(reflection, mirror)
  }
  world.traverse((mesh) => {
    if (!mesh.isMesh || mesh.isSkinnedMesh) return
    const track = plants?.track(mesh)
    if (mesh.userData.moving || !mesh.frustumCulled) return
    const flags = mesh.material.defines
    let job
    if (mesh.isInstancedMesh && mesh.instanceColor) job = instances(mesh, batches, blockers, track)
    else if (lenses && (mesh.userData.homeGridSize || mesh.userData.headlandGridSize)) {
      const select = terrainClusters(mesh, mesh.userData.homeGridSize ?? mesh.userData.headlandGridSize)
      const ground = flags.GROUND && blockers?.ground(mesh, maxClusterStep)
      job = (volume, layer) => {
        select(volume === all || !lenses[layer] ? null : volume, layer, lenses[layer], origin)
        if (ground && layer === 0 && volume !== all) ground()
      }
    } else if ((flags.LOCAL_COLOR || flags.HEADLAND) && mesh.geometry.index && mesh.geometry.index.count > 2800) {
      const ground = flags.GROUND && blockers?.ground(mesh)
      const facingMaterial = mesh.material
      const staticFacing = multiDraw && flags.GROUND && !terrainBlocks &&
        !flags.FOLIAGE && !flags.FLOOR_PATCH && !flags.FLEX && !flags.SOFT &&
        facingMaterial.side === T.FrontSide &&
        (mesh.userData.gridSize || mesh.userData.homeGridSize || mesh.userData.headlandGridSize)
      const index = tileIndex(
        mesh.geometry,
        mesh.userData.tileSize ?? (flags.HEADLAND ? 8 : flags.GROUND ? 2.6 : 1.85),
        (b, indices, start, count) => {
          track?.(b)
          return motionBounds(b, flags, b, mesh.geometry.attributes, indices, start, count)
        },
        multiDraw ? mesh : null,
        // Separate high and low fronds sharing a ground tile without
        // changing triangle order. Adjacent survivors still draw together.
        multiDraw && flags.FROND ? 256 : Infinity,
        null,
        true,
        flags.GROUND && !mesh.userData.gridSize ? homeTerrainTile : null,
        terrainBlocks && flags.GROUND,
        staticFacing,
      )
      mesh.frustumCulled = false
      const horizon = !terrainBlocks && (mesh.userData.homeGridSize || mesh.userData.headlandGridSize)
      const bounds = multiDraw && (mesh.userData.gridSize || horizon) && mesh.geometry.boundingBox
      const mixed = terrainBlocks && multiDraw && (mesh.userData.gridSize || mesh.userData.homeGridSize)
      let far = false
      const terrain = {
        backFacing: null,
        tilePlanes() {
          const view = this.volume
          if (!mixed && (view === eye || view === mirror) && plainFrustum(view)) return view.planes
        },
        // All rows in a block have the same distant flag. The parent
        // has already passed that test and the eye-frustum intersection.
        containsTiles: b => terrain.volume === eye && terrain.tilePlanes() && !crossesEdge(b, eye.planes),
        intersectsBox(b) {
          if (mixed && b.region) {
            if (far) return false // use the original whole-patch distant stream
            const r = b.region
            if (r.epoch !== epoch) {
              r.epoch = epoch
              // New simplification is limited to one millimetre of vertical
              // deviation per metre of range. Do not treat this geometric
              // bound as a screen-space shading/colour guarantee.
              const keep = Math.max(34, r.error * 1000)
              r.far = reduced && r.box.distanceToPoint(origin) > (r.far ? keep : keep + 6)
            }
            if ((b.distant === 2) !== r.far) return false
          } else if (b.distant !== far) return false
          return terrain.volume.intersectsBox(b)
        },
      }
      job = (volume, layer) => {
        if ((bounds || mixed) && volume !== all) {
          // Keep the original whole-patch distant stream on eligible
          // grids. Within a near patch the optional region selector may
          // still simplify far-away sections for both views.
          // Even on Full use the edge-matched survey stream for the
          // newly visible hills beyond the old camera limit.
          const beyond = horizon ? (far ? 280 : 300) : reduced ? (far ? 34 : 40) : (far ? 405 : 425)
          far = !!bounds && bounds.distanceToPoint(origin) > beyond
          // Reject against this pass only after advancing whole-patch
          // LOD hysteresis. Only the main view can register a blocker.
          if (!mixed && (volume === eye || volume === mirror) && !volume.intersectsBox(bounds)) {
            mesh._multiDrawCount = 0
            mesh.geometry.setDrawRange(0, 0)
            mesh.visible = false
            return
          }
          terrain.volume = volume
          terrain.backFacing = staticFacing && layer === 0 && volume === eye &&
            mesh.material === facingMaterial && mesh.material.side === T.FrontSide && mesh.matrixWorld.equals(identity) &&
            perspective ? backFacing : null
          volume = terrain
        } else if ((bounds || mixed) && volume === all) {
          // Allocate the maximum drawable survey, never all overlapping
          // levels at once. Coarse rows remain resident in the source.
          volume = allFine
        }
        mesh.geometry = index.select(volume, layer)
        mesh.visible = mesh.geometry.drawRange.count > 0
        if (ground && layer === 0 && volume !== all) ground()
      }
      disposers.push(() => index.dispose(mesh.geometry))
    } else if ((flags.COCONUT || flags.FROND) && mesh.userData.foliageRange) {
      // Single-stem cells fall below the tile threshold. Retain their
      // original indices for the coast contact solver.
      const g = mesh.geometry
      if (!g.boundingBox) g.computeBoundingBox()
      const box = motionBounds(g.boundingBox.clone(), flags, undefined, g.attributes, g.index.array, 0, g.index.count)
      mesh.frustumCulled = false
      track?.(box)
      job = volume => { mesh.visible = volume.intersectsBox(box) }
    } else return
    // The far beach is behind the island. Do not submit its tiny shell,
    // litter and herb meshes through several dozen metres of forest.
    // Keep all canopy, palms, large rock silhouettes and terrain.
    let reach = Infinity
    const id = mesh.material.name
    if (flags.GRASS || flags.BLOOM || id === 'chip') reach = 20
    else if (flags.ROOTS || flags.MOSS || id === 'pebble' || id === 'shell' || id === 'whelk' || id === 'coral') reach = 24
    else if (flags.MUSA) reach = 42
    else if (flags.FLEX || flags.SOFT) reach = 30
    reach = mesh.userData.foliageRange ?? (flags.TREE_ORIGIN ? westernReach : reach)
    if (mesh.userData.minRange) {
      const activate = job
      // Retain each crown until the entire box is inside the near zone.
      const {
        minRange, detailRange = minRange, reducedRange = detailRange, canopyEnd = Infinity,
        mirrorFallback, reducedMirrorFallback,
      } = mesh.userData
      const end2 = canopyEnd * canopyEnd
      let start = minRange
      const sphere = mesh.userData.fadeSphere = new T.Vector4(0, 0, 0, detailRange)
      fades.push(sphere)
      const distant = {
        tilePlanes(b) {
          const view = this.volume
          if ((view === eye || view === mirror) && plainFrustum(view) &&
              b.distanceToPoint(origin) > start && (end2 === Infinity || farthestSquared(b, origin) <= end2))
            return view.planes
        },
        containsTiles: b => distant.volume === eye && distant.tilePlanes(b) && !crossesEdge(b, eye.planes),
        intersectsBox(box) {
          if (!distant.volume.intersectsBox(box)) return false
          return farthestSquared(box, origin) > start * start && (end2 === Infinity || inRange(box, origin, end2))
        },
      }
      job = (volume, layer) => {
        // The eastern detail batches do not reflect. Keep the proxy at
        // full coverage in that pass, even directly below the camera.
        const fallback = layer === 2 && (mirrorFallback || (reduced && reducedMirrorFallback))
        sphere.w = fallback ? 0 : reduced ? reducedRange : detailRange
        start = minRange * (sphere.w / detailRange)
        distant.volume = volume
        activate(volume === all ? volume : distant, layer)
      }
    }
    if (Number.isFinite(reach)) {
      // Material instances can be shared by beds with different reaches.
      // Keep one eye and one end distance per draw, including sun and mirror.
      if (flags.RANGE_FADE || flags.FLEX || flags.SOFT || flags.BARK) {
        mesh.userData.fadeSphere = new T.Vector4(0, 0, 0, reach)
        fades.push(mesh.userData.fadeSphere)
      }
      const activate = job
      let radius2 = reach * reach
      const smallCaster = flags.GRASS || flags.BLOOM || id === 'blade'
      // Only shorten beds with a continuous rest-space fade. Preserve
      // tall silhouettes, paired canopy LODs and all contact geometry.
      const lowBed = flags.RANGE_FADE && understory.has(id) && !flags.MUSA && !mesh.userData.minRange
      const bedEnd = lowBed ? Math.min(reach, smallCaster ? 22 : 26) : reach
      // The dense instanced beds have cheap, tight boxes. Whole crown
      // tiles are too broad to justify these extra tests.
      const occludeBed = blockers && mesh.isInstancedMesh && flags.FOLIAGE
      const nearby = {
        containsWord(b) {
          if (nearby.volume !== eye || !reduced || !blockers || !plainFrustum(eye) || crossesEdge(b, eye.planes)) return false
          return farthestSquared(b, origin) < radius2
        },
        refine(box) {
          // Keep the complete parent through a touch or settling spring.
          if (box.wind && activeContact && contact.intersectsBox(box.pivots ?? box)) return false
          return crossesEdge(box.wind ?? box, eye.planes)
        },
        intersectsBox(b) {
          // The shader fades from rest coordinates in all passes.
          const wind = b.wind, rest = wind ?? b
          if (!inRange(rest, origin, radius2)) return false
          const swept = activeContact && wind && contact.intersectsBox(b.pivots ?? b)
          const box = swept ? b : rest
          if (nearby.volume !== eye) return nearby.volume.intersectsBox(box)
          if (!eye.intersectsBox(box)) return false
          if (!occludeBed || !reduced) return true
          // Group bounds lack individual pivots. Descend through them
          // whenever a soft plant might be moving or settling.
          if (swept || (flags.SOFT && activeContact && !wind)) return true
          return !blockers.hidden(box)
        },
      }
      job = (volume, layer) => {
        // Short blades and flowers lose their individual shadows at
        // distance. Fade with the existing rest-space shader, keeping
        // long low-sun shadows and every canopy caster at full range.
        let end = reach
        if (reduced && volume !== all) {
          if (layer === 0) end = bedEnd
          if (layer === 2 && understory.has(id)) end = Math.min(6, reach)
          if (layer === 3 && (smallCaster || lowBed)) {
            const short = flags.GRASS || flags.BLOOM ? 10 : smallCaster ? 13 : bedEnd - 5
            end = Math.min(reach, short + 3 / Math.max(0.08, light.y))
          }
        }
        radius2 = end * end
        if (mesh.userData.fadeSphere && !mesh.userData.minRange) mesh.userData.fadeSphere.w = end
        nearby.volume = volume
        // Fixed shadow caches and startup buffers must stay independent
        // of the current eye. Wind casters track the same range as color.
        activate(layer === 1 || volume === all ? volume : nearby, layer)
      }
    }
    // Retain the original clipping distance for small coastal props.
    // The extended projection is for terrain and standing vegetation.
    if ((flags.STONE || flags.STRANDED || (flags.TUFA && !flags.CLIFF)) && !Number.isFinite(reach)) {
      const activate = job
      job = (volume, layer) => activate(volume === eye || volume === mirror ? props : volume, layer)
    }
    if (understory.has(id)) {
      const activate = job
      const bank = { intersectsBox: (b) => inRange(b, origin, 6 ** 2) && mirror.intersectsBox(b) }
      job = (volume, layer) => activate(reduced && layer === 2 && volume !== all ? bank : volume, layer)
    }
    for (let i = 0; i < 4; i++) if (mesh.layers.isEnabled(i)) jobs[i].push(job)
  })
  function prepare(camera, layer, inset = 0) {
    if (layer === 0) {
      perspective = camera.isPerspectiveCamera
      if (perspective) mainLens.setFromMatrixPosition(camera.matrixWorld)
    }
    const view = viewVolume(camera, layer === 0 ? eye : layer === 2 ? mirror : sun)
    // Orthographic sides only. The fixed cache needs its full guard band.
    if (layer === 3 && inset) for (let i = 0; i < 4; i++) sun.planes[i].constant -= inset
    if (layer === 0 || layer === 2) {
      props.copy(view)
      props.planes[4].constant -= Math.max(0, props.planes[4].distanceToPoint(camera.position) - 425)
    }
    if (layer === 0) blockers?.begin(camera, reduced)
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
    get waterView() {
      waterView.bank = blockers?.bank()
      return waterView.bank ? waterView : eye
    },
    floor,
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
