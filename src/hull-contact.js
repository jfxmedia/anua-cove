import { surfaceContact } from './surface-contact.js'

// Waterplane at Marisol's nominal draft. Match the flared plank cutout in
// water.js, including the changing normal at the shoulders and the transom.
function beam(x) {
  const s = (x + 1.5) / 3
  return 0.833 * (0.546 - 0.523 * (1 - s) ** 3.65 - 0.146 * s ** 5)
}

export function hullContact(shore, draft) {
  const stations = []
  function station(x, z, nx, nz) {
    stations.push([x, z, nx, nz])
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 15; i++) {
      const x = -1.19 + i * 0.18
      station(x, side * beam(x), (beam(x - 0.01) - beam(x + 0.01)) / 0.02, side)
    }
  }
  station(-1.25, 0, -1, 0)
  for (const z of [-0.25, -0.08, 0.08, 0.25]) station(1.41, z, 1, 0)
  return surfaceContact(shore, stations, { line: draft, height: 0.52 })
}
