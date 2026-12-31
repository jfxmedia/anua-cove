// Opaque base colors only. Keep leaf coverage, normal and numerical
// channels and every water or sand input at original precision.
export const sceneryMaps = new Set(['tree', 'granite', 'reef', 'tor', 'marisol'])

// Direct ASTC4x4 albedo, individually tested with linear alpha mips.
// Keep normal, tissue, numerical and terrain-array maps unchanged.
export const foliageMaps = new Set(['pachira', 'frond', 'parlor', 'musa', 'epiphyte'])
