// Opaque base colors only. Keep leaf coverage, normal and numerical
// channels and every water or sand input at original precision.
export const sceneryMaps = new Set(['tree', 'granite', 'reef', 'tor', 'marisol'])

// Direct ASTC albedo, individually tested with linear alpha mips.
// Keep normal, tissue, numerical and terrain-array maps unchanged.
export const foliageMaps = new Set(['pachira', 'frond', 'parlor', 'musa', 'epiphyte'])

// Fine leaflets on these two plates lost coverage at the fourth mip
// with larger blocks. Broad, continuous blades need fewer bits.
export const foliageBlock = id => id === 'pachira' || id === 'parlor' ? 4 : 8
