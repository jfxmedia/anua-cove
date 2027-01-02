import * as T from 'three'
import { sanderlingPlumage } from './sanderling-plumage.js'

// Perching rigs have 14 moving parts, including 4 wing panels. Keep all
// their vertices in joint-local space. Only the matrices and tint change
// between draws, including when a second bird uses the same geometry.
const joints = 14

function geometry(parts) {
  const g = new T.BufferGeometry()
  const count = parts.reduce((n, p) => n + p.geometry.attributes.position.count, 0)
  for (const [key, size] of Object.entries({
    position: 3, normal: 3, uv: 2, pigment: 3, foldedPosition: 3, sheen: 4, joint: 1,
  })) g.setAttribute(key, new T.BufferAttribute(new Float32Array(count * size), size))
  const out = g.attributes
  const index = []
  let offset = 0
  for (const [id, part] of parts.entries()) {
    const a = part.geometry.attributes
    for (const key of ['position', 'normal', 'uv', 'pigment'])
      out[key].array.set(a[key].array, offset * out[key].itemSize)
    out.foldedPosition.array.set((a.foldedPosition ?? a.position).array, offset * 3)
    const end = offset + a.position.count
    out.joint.array.fill(id, offset, end)
    if (a.foldedPosition) out.sheen.array.set(a.sheen.array, offset * 4)
    else for (let i = 0; i < a.position.count; i++) {
      out.sheen.setXYZW(i + offset, a.sheen.getX(i),
        a.normal.getX(i), a.normal.getY(i), a.normal.getZ(i))
    }
    for (const k of part.geometry.index.array) index.push(k + offset)
    offset = end
  }
  g.setIndex(index)
  return g
}

export function perchingDraw(world, rigs, u, label, tones) {
  const shared = new Map()
  const sphere = new T.Sphere()
  const draws = rigs.map(rig => {
    const parts = []
    rig.root.traverse(p => { if (p.isMesh) parts.push(p) })
    if (parts.length !== joints) throw Error('Perching bird joint count changed')
    const key = parts.map(p => p.geometry.id).join(',')
    if (!shared.has(key)) shared.set(key, geometry(parts))
    const transforms = parts.map(() => new T.Matrix4())
    const material = sanderlingPlumage({ ...u, birdPose: { value: transforms } }, true, true, true)
    const mesh = new T.InstancedMesh(shared.get(key), material, 1)
    mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(3), 3).setUsage(T.DynamicDrawUsage)
    mesh.name = label + ' ' + rig.species
    mesh.layers.enable(1)
    mesh.layers.enable(2)
    mesh.boundingSphere = new T.Sphere()
    mesh.userData.moving = true
    mesh.visible = false
    world.add(mesh)
    return { mesh, parts, transforms, wing: parts.find(p => p.geometry.attributes.foldedPosition) }
  })

  function draw(birds) {
    for (let i = 0; i < draws.length; i++) {
      const { parts, mesh, transforms, wing } = draws[i]
      mesh.visible = rigs[i].root.visible
      if (!mesh.visible) continue
      mesh.boundingSphere.makeEmpty()
      for (let j = 0; j < parts.length; j++) {
        const p = parts[j]
        const world = transforms[j].copy(p.matrixWorld)
        if (!p.visible) world.elements[15] = 0
        else mesh.boundingSphere.union(sphere.copy(p.geometry.boundingSphere).applyMatrix4(world))
      }
      // The four panels use one extension, but have separate wrist and
      // shoulder poses. A calling kiskadee can spread without taking off.
      const spread = Math.fround(wing.userData.spread)
      const tone = Math.fround(tones[i]), wet = Math.fround(birds[i].wet)
      const tint = mesh.instanceColor
      if (tint.array[0] !== spread || tint.array[1] !== tone || tint.array[2] !== wet) {
        tint.setXYZ(0, spread, tone, wet)
        tint.needsUpdate = true
      }
    }
  }
  function hide() {
    for (const { mesh } of draws) mesh.visible = false
  }
  return { draw, hide }
}
