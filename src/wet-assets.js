// Wet props use an upright indexed mesh, either a GLB or a packed beach part.
// The same key drives the loader, offline bake, material, contact and drips.
// Optional maps are packed normal/height (-n) and occlusion/roughness (-arm).
export const strand = { size: 1024, beach: true, material: 'strand', normal: true }
export const wetAssets = {
  shard: { size: 896, stone: true, normal: true, arm: true, low: true },
  granite: { size: 640, stone: true, normal: true, arm: true, low: true },
  tor: { size: 768, stone: true, normal: true, arm: true, low: true },
  reef: { size: 640, stone: true, normal: true, arm: true, low: true },
  pebble: { size: 256, normal: true, low: true },
  shell: { size: 192 },
  driftwood: { ...strand, wood: true },
  shelf: { ...strand, stone: true, arm: true, low: true },
  limpet: { ...strand, stone: true, arm: true, low: true },
  whelk: { ...strand },
  coral: { ...strand },
}
