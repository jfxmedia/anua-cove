import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Matrix4, BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute } from 'three'
import { shoreParts } from './beach-data.js'

// Coordinates, normals and atlas addresses are quantized together before bundling.
export function beachMesh(id) {
  const bytes = Uint8Array.from(atob(shoreParts[id]), c => c.charCodeAt(0))
  const data = new Uint16Array(bytes.buffer)
  const count = data[0]
  const p = [], n = [], uv = []
  for (let i = 1; i <= count * 8; i += 8) {
    for (let j = 0; j < 3; j++) {
      p.push(data[i + j] / 65535 - .5)
      n.push(data[i + 3 + j] / 32767.5 - 1)
    }
    uv.push(data[i + 6] / 65535, data[i + 7] / 65535)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(p, 3))
  g.setAttribute('normal', new Float32BufferAttribute(n, 3))
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  g.setIndex(new Uint16BufferAttribute(data.subarray(1 + count * 8), 1))
  return g
}

// Only combine the static render copies. Keep the surveys, individual contact
// meshes and runoff outlets in local space. Visibility tiles this one index
// independently for the camera, reflection and fixed sunlight.
export function batchBeachRocks(world, env) {
  const parts = []
  const matrix = new Matrix4()
  for (const mesh of world.children.slice()) {
    if (!mesh.isInstancedMesh || !mesh.material.defines.STONE ||
        !['shelf', 'limpet'].includes(mesh.material.name)) continue
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix)
      const g = mesh.geometry.clone().applyMatrix4(matrix)
      const shade = new Float32Array(g.attributes.position.count * 3)
      const tint = mesh.instanceColor.array.subarray(i * 3, i * 3 + 3)
      for (let k = 0; k < shade.length; k += 3) shade.set(tint, k)
      g.setAttribute('shade', new Float32BufferAttribute(shade, 3))
      parts.push(g)
    }
    world.remove(mesh)
  }
  if (!parts.length) return
  const surface = env.material('shelf', ['STONE', 'DOUBLE', 'LOCAL_COLOR'])
  const batch = env.add(mergeGeometries(parts), surface)
  batch.name = 'Beach rocks'
  batch.userData.surveyedWater = true
  return batch
}

// Shells, washed-up wood and coral use different surface shaders, but their
// fixed, opaque silhouettes need only positions. Leave the much denser full
// pebble mesh instanced. Retain the original per-fragment size cutoff.
export function batchBeachShadows(world, env) {
  const parts = []
  const matrix = new Matrix4()
  for (const mesh of world.children) {
    if (!mesh.isInstancedMesh || !mesh.layers.isEnabled(1)) continue
    if (!['driftwood', 'shell', 'whelk', 'coral', 'pebble-lo'].includes(mesh.name)) continue
    const casters = mesh.userData.sunCasters
    for (let i = 0; i < mesh.count; i++) {
      if (casters && !casters[i]) continue
      mesh.getMatrixAt(i, matrix)
      const g = new BufferGeometry()
      g.setAttribute('position', mesh.geometry.attributes.position.clone().applyMatrix4(matrix))
      g.setIndex(mesh.geometry.index)
      parts.push(g)
    }
    mesh.layers.disable(1)
  }
  if (!parts.length) return
  // Reuse the tiled rocks' depth program. This mesh never draws in colour.
  const surface = env.material('shelf', ['STONE', 'DOUBLE', 'LOCAL_COLOR'])
  const batch = env.add(mergeGeometries(parts), surface)
  batch.name = 'Strand shadows'
  batch.layers.set(1)
  batch.userData.surveyedWater = true
  return batch
}

// The long valley seams, stranded wood, roots and leaf stalks each share
// one shader and one set of layers per group. Let the existing tile index
// select the visible triangles for each pass. Run before the eastern forest
// so its distant root cells keep their independent bounds.
export function batchCoastCells(world, env) {
  const groups = new Map()
  for (const mesh of world.children) {
    const { material, name } = mesh
    if (!mesh.isMesh || mesh.isInstancedMesh || !material?.defines.LOCAL_COLOR) continue
    const strip = material.defines.GROUND && name.endsWith(' transition')
    if (!strip && !['Stranded wood', 'Exposed roots', 'Bark curls', 'Petioles'].includes(name)) continue
    if (!groups.has(material)) groups.set(material, [])
    groups.get(material).push(mesh)
  }
  for (const [material, cells] of groups) {
    const first = cells[0]
    if (cells.length < 2 || cells.some(m => m.layers.mask !== first.layers.mask)) continue
    const g = mergeGeometries(cells.map(m => m.geometry))
    const batch = env.add(g, material, first.layers.isEnabled(1), first.layers.isEnabled(2))
    batch.name = material.defines.GROUND ? 'Terrain transitions' : first.name
    batch.userData.waterContact = false
    for (const mesh of cells) {
      if (material.defines.GROUND || material.defines.FOLIAGE) world.remove(mesh)
      else {
        // Preserve local bounds, topology and original traversal order for
        // the waterline solver. Never sample the combined render mesh.
        mesh.layers.disableAll()
        mesh.visible = mesh.frustumCulled = false
      }
    }
  }
}
