// Exact Float32 shared pivots for static authored FLEX foliage. The rotating
// quaternion table retains its original slot IDs and dirty rows. A second
// bank in that texture stores the original three pivot coordinates once.
import { BufferAttribute, Matrix4 } from 'three'
import { hingeSide } from './brush.js'

export function worldHingeIDs(geometry, brush) {
  if (!brush.packedHinges) return null
  const { hinge, position } = geometry.attributes
  if (!hinge || !position || hinge.itemSize !== 4 || position.itemSize !== 3 ||
      hinge.count !== position.count || !(hinge.array instanceof Float32Array) ||
      !(position.array instanceof Float32Array)) return null
  const slots = new Float32Array(hinge.count)
  let needsRestFetch = 0, rest = 0, zero = 0
  for (let i=0; i<hinge.count; i++) {
    const j = 4*i, id = hinge.array[j+3], k = 3*i
    if (id === 0) { zero++; continue }
    if (!Number.isInteger(id) || id < 0 || id >= brush.hinges.length || !brush.hinges[id]) return null
    const base = (hingeSide * hingeSide + id) * 4
    let exact = true
    for (let a=0; a<3; a++) {
      const p = position.array[k+a], root = hinge.array[j+a]
      if (!Number.isFinite(p) || root !== brush.data[base+a]) return null
      // Shader identity rotation originally subtracts and adds the pivot.
      // Preserve even the exceptional Float32 cancellation near the origin.
      exact &&= Math.fround(Math.fround(p-root)+root) === p
    }
    if (exact) rest++
    else needsRestFetch++
    slots[i] = exact ? id : -id
  }
  return { slots, zero, rest, needsRestFetch }
}

export function packWorldHinges(world, brush) {
  const stats = { meshes:0, fallback:0, savedBytes:0, zero:0, rest:0, needsRestFetch:0 }
  if (!brush.packedHinges) return stats
  world.updateMatrixWorld(true)
  const identity = new Matrix4()
  // Some materials can be shared, and geometry can be shared too. Do not
  // erase a source array that another usage needs for local-space animation.
  const refs = new Map()
  world.traverse(m => {
    if (m.isMesh) refs.set(m.geometry, (refs.get(m.geometry)||0)+1)
  })
  world.traverse(m => {
    if (!m.isMesh || m.isInstancedMesh || m.isSkinnedMesh || m.userData.moving ||
        !m.matrixWorld.equals(identity) || !m.material.defines?.FLEX ||
        m.material.defines.SOFT || refs.get(m.geometry)!==1) return
    const g=m.geometry
    const packed=worldHingeIDs(g,brush)
    if (!packed) { stats.fallback++; return }
    const { slots, zero, rest, needsRestFetch }=packed
    stats.savedBytes+=g.attributes.hinge.array.byteLength-slots.byteLength
    stats.meshes++
    stats.zero+=zero
    stats.rest+=rest
    stats.needsRestFetch+=needsRestFetch
    g.setAttribute('packedHingeID',new BufferAttribute(slots,1))
    g.deleteAttribute('hinge')
  })
  // The pivot bank has one fixed texel per slot, not per vertex; include
  // this memory even when the scene has no successful mesh conversions.
  stats.pivotBankBytes = hingeSide*hingeSide*16
  return stats
}
