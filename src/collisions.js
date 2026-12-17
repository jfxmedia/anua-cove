// Scenery is fixed after planting. Index the full padded footprints so
// feet, pebbles and the shoulder camera only need the cell under the sample.
const grids = new WeakMap()
const cell = (n) => Math.floor(n / 2)
const pad = 0.3
const empty = []
export function indexObstacles(list) {
  const cells = new Map()
  for (const o of list) {
    const r = Math.max(o.rx, o.rz) + pad + (o.travel ?? 0)
    for (let z = cell(o.z - r); z <= cell(o.z + r); z++)
      for (let x = cell(o.x - r); x <= cell(o.x + r); x++) {
        const key = x + z * 1024
        if (!cells.has(key)) cells.set(key, [])
        cells.get(key).push(o)
      }
  }
  grids.set(list, cells)
}
export function nearby(list, x, z, radius = 0) {
  const grid = grids.get(list)
  if (!grid || radius > pad) return list
  return grid.get(cell(x) + 1024 * cell(z)) ?? empty
}

// Orient a trunk's footprint along the lean between its base and chest
// height. High overhangs remain walkable even on the low coconut palms.
export function trunk(x, z, dx, dz, width, top, kind, bottom) {
  const span = Math.hypot(dx, dz)
  return {
    x: x + dx * 0.5,
    z: z + dz * 0.5,
    rx: width + span * 0.5,
    rz: width,
    a: Math.atan2(-dz, dx),
    top,
    bottom,
    kind,
  }
}
