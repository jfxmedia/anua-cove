// A registered prop needs an indexed, UV-unwrapped upright GLB plus albedo.
// The same key drives the loader, offline bake, material, contact and drips.
// Optional maps are packed normal/height (-n) and occlusion/roughness (-arm).
export const wetAssets = {
  shard: { size: 896, stone: true, normal: true, arm: true, low: true },
  granite: { size: 640, stone: true, normal: true, arm: true, low: true },
  tor: { size: 768, stone: true, normal: true, arm: true, low: true },
  reef: { size: 640, stone: true, normal: true, arm: true, low: true },
  pebble: { size: 256, normal: true, low: true },
  shell: { size: 192 },
  driftwood: { size: 512, model: 'stick2', material: 'stick', normal: true, wood: true },
}
