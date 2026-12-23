import { Box3, Matrix4, Vector3 } from 'three'
import { meshSection, sectionLines, waveGrid } from './water-section.js'

// Keep solid meshes by default. Terrain, soft vegetation and effects have
// no solid waterline. Surveyed scenery already feeds the rock solver.
function solid(mesh) {
  if (!mesh.isMesh || mesh.isSkinnedMesh || mesh.userData.waterContact === false) return false
  const d = mesh.material?.defines ?? {}
  return !(
    d.GROUND ||
    d.HEADLAND ||
    d.CANOPY ||
    d.FOLIAGE ||
    d.SWARD ||
    d.FLOOR_PATCH ||
    d.SOFT ||
    d.TRAVELER ||
    d.NACRE ||
    mesh.userData.surveyedWater
  )
}

export function geometryContacts(shore, root) {
  const meshes = new Map(),
    watched = new Set(),
    cache = new WeakMap()
  const box = new Box3(),
    matrix = new Matrix4(),
    size = new Vector3()
  const grid = waveGrid(shore)
  function add(mesh, initial) {
    if (!solid(mesh)) return
    const g = mesh.geometry
    if (!g.attributes.position?.count) return
    if (!g.boundingBox) g.computeBoundingBox()
    if (g.boundingBox.isEmpty() || !Number.isFinite(g.boundingBox.min.x + g.boundingBox.max.x)) return
    // Visibility compacts initial static batches in place. Preserve the
    // original transforms separately from their camera-dependent draw list.
    const culled = initial && mesh.frustumCulled && !mesh.userData.moving
    const snapshot = culled && mesh.isInstancedMesh && mesh.instanceColor
    const tiled = culled && !snapshot && mesh.material?.defines?.LOCAL_COLOR && g.index?.count > 2800
    meshes.set(mesh, {
      // The CPU tile path rewrites the original index and swaps geometries.
      source: tiled
        ? {
            attributes: g.attributes,
            index: g.index.clone(),
            drawRange: { ...g.drawRange },
            boundingBox: g.boundingBox.clone(),
          }
        : null,
      index: g.index,
      revision: g.index?.version,
      geometry: g,
      position: g.attributes.position,
      version: g.attributes.position.version,
      instances: snapshot ? mesh.instanceMatrix.clone() : null,
      count: snapshot ? mesh.count : null,
      bodies: new Map(),
    })
  }
  function listen(node) {
    if (watched.has(node)) return
    watched.add(node)
    node.addEventListener('childadded', added)
    node.addEventListener('childremoved', removed)
  }
  function attach(node) {
    listen(node)
    add(node, false)
    for (const child of node.children) attach(child)
  }
  function detach(node) {
    watched.delete(node)
    meshes.delete(node)
    node.removeEventListener('childadded', added)
    node.removeEventListener('childremoved', removed)
    for (const child of node.children) detach(child)
  }
  function added(e) {
    attach(e.child)
  }
  function removed(e) {
    detach(e.child)
  }
  // Capture geometry before visibility indexing. Watch subsequent gameplay
  // additions after sky, avatar, projectiles and render effects are installed.
  root.traverse((mesh) => add(mesh, true))
  function watch() {
    root.traverse(listen)
  }
  function section(g, world) {
    const scale = world.getMaxScaleOnAxis()
    g.boundingBox.getSize(size)
    // Use the local axis closest to vertical, including props authored Z-up.
    const m = world.elements
    const vertical = (i) => Math.abs(m[i + 1]) / Math.hypot(m[i], m[i + 1], m[i + 2])
    const up =
      vertical(4) >= Math.max(vertical(0), vertical(8)) ? 'y' : vertical(0) > vertical(8) ? 'x' : 'z'
    const u = up === 'x' ? 'y' : 'x',
      v = up === 'z' ? 'y' : 'z'
    const span = Math.max(size[u], size[v])
    if (!(scale * span >= 0.025) || !Number.isFinite(scale * span)) return null
    const pitch = Math.min(span / 3, 0.16 / scale)
    const key = up + pitch
    let byPitch = cache.get(g)
    if (!byPitch) cache.set(g, (byPitch = new Map()))
    if (!byPitch.has(key)) byPitch.set(key, sectionLines(g, pitch, up, u, v))
    const lines = byPitch.get(key)
    if (!lines.length) return null
    return meshSection(shore, lines, pitch, g.boundingBox, Math.min(1, (scale * span) / 0.38), u, v)
  }
  function step(t, player, wake, emit) {
    for (const [mesh, record] of meshes) {
      const g = record.source ?? mesh.geometry
      if (!g.attributes.position) continue
      if (
        (!record.source &&
          (record.geometry !== g || record.index !== g.index || record.revision !== g.index?.version)) ||
        record.position !== g.attributes.position ||
        record.version !== g.attributes.position.version
      ) {
        cache.delete(g)
        if (record.source) g.boundingBox.setFromBufferAttribute(g.attributes.position)
        else g.computeBoundingBox()
        record.index = g.index
        record.revision = g.index?.version
        record.geometry = g
        record.position = g.attributes.position
        record.version = record.position.version
        record.bodies.clear()
      }
      mesh.updateWorldMatrix(true, false, true)
      const count = record.count ?? (mesh.isInstancedMesh ? mesh.count : 1)
      for (let i = 0; i < count; i++) {
        if (mesh.isInstancedMesh) {
          matrix.fromArray((record.instances ?? mesh.instanceMatrix).array, i * 16)
          matrix.premultiply(mesh.matrixWorld)
        } else matrix.copy(mesh.matrixWorld)
        box.copy(g.boundingBox).applyMatrix4(matrix)
        let body = record.bodies.get(i)
        if (
          box.min.y > 1.1 ||
          box.max.y < -0.65 ||
          box.min.x > player.x + 18 ||
          box.max.x < player.x - 18 ||
          box.min.z > player.z + 18 ||
          box.max.z < player.z - 18
        ) {
          body?.contact?.reset()
          continue
        }
        if (!body) {
          body = { matrix: matrix.clone(), moving: mesh.userData.moving, contact: section(g, matrix) }
          record.bodies.set(i, body)
        }
        if (!body.contact) continue
        if (!body.moving && !body.matrix.equals(matrix)) body.moving = true
        body.contact.step(matrix, t, wake, emit, body.moving ? grid : null, player)
      }
      if (mesh.isInstancedMesh && !record.instances)
        for (const i of record.bodies.keys()) if (i >= count) record.bodies.delete(i)
    }
  }
  function reset() {
    for (const record of meshes.values())
      for (const body of record.bodies.values()) body.contact?.reset()
  }
  function dispose() {
    for (const node of watched) {
      node.removeEventListener('childadded', added)
      node.removeEventListener('childremoved', removed)
    }
    meshes.clear()
    watched.clear()
  }
  return { step, reset, watch, dispose }
}
