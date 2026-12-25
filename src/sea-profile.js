// Explicit, local benchmark diagnostics. These are deliberately inferior
// shader variants for measuring marginal work, not quality presets.
const flags = Object.freeze({
  'foam-tail': 'SEA_PROFILE_FOAM_TAIL',
  'foam-caps': 'SEA_PROFILE_FOAM_CAPS',
  'bed-light': 'SEA_PROFILE_BED_LIGHT',
  gradient: 'SEA_PROFILE_GRADIENT',
})

export function readSeaProfile(params, handheld, pc) {
  if (!handheld || pc || !params.has('verify')) return null
  const profile = params.get('seaProfile')
  return profile === 'full' || Object.hasOwn(flags, profile) ? profile : null
}

export function seaProfileDefines(profile) {
  return Object.hasOwn(flags, profile) ? { [flags[profile]]: 1 } : {}
}

// Both texture layouts use the same ablation and exact runtime define order.
// The ordinary material catalogue still handles the two full variants.
export function seaProfileVariants(defines) {
  const { SEPARATE_SEA, ...other } = defines
  return Object.values(flags).flatMap(flag => [
    { [flag]: 1, ...other },
    { SEPARATE_SEA: 1, [flag]: 1, ...other },
  ])
}

export function isSeaProfileVariant(defines) {
  return Object.values(flags).some(flag => Object.hasOwn(defines, flag))
}
