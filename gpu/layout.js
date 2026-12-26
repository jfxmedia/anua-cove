// A material's executable shader depends on these flags as well as its source.
// The build catalogue and the live renderer use the same lookup.
export function definesFor(mesh) {
  const flags = { ...mesh.material.defines }
  if (mesh.isInstancedMesh) flags.USE_INSTANCING = 1
  if (mesh.instanceColor) flags.USE_INSTANCING_COLOR = 1
  if (mesh.isSkinnedMesh) flags.USE_SKINNING = 1
  if (mesh.isPoints) flags.POINT_QUAD = 1
  if (mesh.geometry?.attributes.packedHingeID) flags.PACKED_HINGE = 1
  return flags
}

export function shaderKey(mesh, defines = definesFor(mesh)) {
  const m = mesh.material
  const key = JSON.stringify(defines) + '\n' + m.vertexShader + '\n' + m.fragmentShader
  let h = 2166136261
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619)
  return (h >>> 0).toString(36)
}
