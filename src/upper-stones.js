import { Float32BufferAttribute, SphereGeometry } from 'three'
import { fracture } from './cliff-rocks.js'
import { land, rng } from './coast.js'
import { nearestTrail } from './mountain.js'
import { rockShape } from './rock-shape.js'
import { floorSample } from './trail-floor.js'
import { course, stationAt, upperAt } from './upper-course.js'
import { obstacles } from './upper-obstacles.js'

const { max, abs, atan2, PI } = Math
const end = course.at(-1)

// Water-worn gravel needs only two off-centre rings. Warp in object
// space so duplicate points on the seam remain coincident.
function pebble(width, tilt) {
  const g = new SphereGeometry(.52, 7, 3)
  const p = g.attributes.position, shade = []
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    p.setXYZ(i, width * x + .17 * y, y + .32 * x * z, z * (1 + .41 * x - .25 * y))
    shade.push(0, .26 - .33 * y, 1)
  }
  g.setAttribute('shade', new Float32BufferAttribute(shade, 3))
  g.rotateZ(tilt)
  g.computeVertexNormals()
  g.computeBoundingBox()
  return g
}

// Reuse the island's jointed limestone and scanned grain. A worn piece
// has a rounded shoulder and less pronounced joints than its parent bed.
export function upperStones({ meshes, colliders, material, batch, flush, floorPatches = [] }) {
  flush()
  const stone = material('strata', ['LIMESTONE', 'TUFA', 'CLIFF', 'LOCAL_COLOR', 'RANGE_FADE'])
  meshes['upper-ledge'] = fracture(957, .62, .08, -.18)
  meshes['upper-bed'] = fracture(112, .84, -.13, -.09)
  meshes['upper-worn'] = fracture(173, .94, -.05, .07, true)
  meshes['upper-round'] = fracture(262, .88, .095, -.095, true)
  meshes['upper-chip'] = pebble(.69, -.29)
  meshes['upper-pebble'] = pebble(.9, .13)
  const floor = (x, z) => floorSample(floorPatches, x, z)?.y ?? land(x, z)

  function place(id, p, x, y, z, size, height, a, solid = true) {
    const g = meshes[id]
    // The coastal shader's instance colour carries the local water plane
    // here. Negative first component distinguishes freshwater from shore.
    batch(id, stone, x, y, z, size, height, size, a,
      [-p.level, p.slope * p.tx, p.slope * p.tz], solid, solid)
    if (!solid) return
    const shape = rockShape(g, x, y, z, size, a, height / size)
    const { min: lo, max: hi } = g.boundingBox
    colliders.push({
      x, z, a, rx: size * max(-lo.x, hi.x), rz: size * max(-lo.z, hi.z),
      bottom: shape.bounds.min.y, top: shape.bounds.max.y, shape, kind: 'rock', upper: true,
    })
  }

  // Seat the sill below each scour pocket. At the water line the two
  // rounded meshes have mean radial extents of about 0.40 local units.
  const tumble = rng(4408)
  for (const { x, z, top, s, r } of obstacles) {
    const p = stationAt(s)
    const id = tumble() < .5 ? 'upper-worn' : 'upper-round'
    const box = meshes[id].boundingBox
    const span = top - floor(x, z) + .63 * r
    const height = span / (box.max.y - box.min.y)
    // A low crown cuts a smaller circle than the belly of the block.
    const shoulder = max(0, .23 - (top - p.level) / span)
    place(id, p, x, top - box.max.y * height, z, (2.5 + 2 * shoulder) * r, height, tumble() * 2 * PI)
  }

  // Exposed bedding on the outside of a turn forces the channel around
  // it. A broken set shares a strike, with gaps where the bed dips away.
  const random = rng(33273)
  for (let s = 3.2; s < end.s - 3; s += 1.8 + random() ** 2 * 8) {
    const p = stationAt(s)
    if (random() > .22 + 2 * abs(p.bend) + 1.6 * p.slope) continue
    const sign = abs(p.bend) > .035 ? -Math.sign(p.bend) : random() < .5 ? -1 : 1
    const strike = atan2(p.tx, p.tz) + .9 * (random() - .5)
    const count = 1 + Math.floor(3.4 * random())
    for (let i = 0; i < count; i++) {
      const q = stationAt(s + (i - 1) * (.56 + .42 * random()))
      const size = .51 + 1.42 * random() ** 1.4
      const d = sign * (q.width + .08 + size * (.31 + .32 * random()))
      const x = q.x - q.tz * d, z = q.z + q.tx * d
      const site = upperAt(x, z)
      if (!site || site.bank < .3 * size || (nearestTrail(x, z)?.distance ?? 6) < 1.12 + .55 * size) continue
      const height = size * (.38 + random() * .52)
      const skew = .33 * (random() - .5)
      // A low gravel bar interrupts the outcrop at the upper ford.
      if (site.side > 0 && abs(site.s - 171.7) < 1.65) continue
      place(i % 2 ? 'upper-bed' : 'upper-ledge', site, x, floor(x, z), z, size, height,
        strike + skew)
    }
  }

  // A short solution opening under a tilted roof. Buttresses bed into
  // the two banks and the back block conceals the upstream cut.
  const yaw = atan2(end.tx, end.tz)
  for (const [id, along, side, width, height, rise, skew] of [
    ['upper-bed', .52, -.04, 1.93, 1.87, .39, -.16],
    ['upper-ledge', -.15, .81, 1.79, 1.64, .27, -.29],
    ['upper-bed', -.29, -.97, 1.34, 1.05, .18, .21],
    ['upper-ledge', -.26, .11, 2.14, .71, .46, .14],
    ['upper-worn', -.83, -.77, .82, .78, .12, -.48],
  ]) {
    const x = end.x + along * end.tx - side * end.tz
    const z = end.z + along * end.tz + side * end.tx
    place(id, end, x, end.level + rise, z, width, height, yaw + skew)
  }
  flush(125)

  // Low cobble bars favour the inner bank of a wider bend. Smaller
  // fragments spill farther from the bank and trail downstream.
  const gravel = rng(63331)
  for (let s = 3; s < end.s - 1; s += 1.1 + gravel() ** 2 * 4.8) {
    const p = stationAt(s)
    const bank = abs(p.bend) > .038 ? Math.sign(p.bend) : gravel() < .5 ? -1 : 1
    const count = Math.floor((.38 + p.width) * (7 + 22 * gravel()))
    const patch = []
    for (let j = 0; j < count; j++) {
      const u = gravel()
      const q = stationAt(s + (gravel() - .5) * 1.36 - u * 1.24)
      const d = bank * (q.width * (1 - .58 * u) + .43 * (gravel() - .39))
      const x = q.x - d * q.tz, z = q.z + d * q.tx
      const size = .035 + (.23 - .13 * u) * gravel() ** 2
      if ((nearestTrail(x, z)?.distance ?? 6) < 1.15 ||
        patch.some(b => (b.x - x) ** 2 + (b.z - z) ** 2 < (.39 * (size + b.size)) ** 2)) continue
      const y = floor(x, z)
      if (colliders.some(o => o.upper && o.shape.height(x, z) > y)) continue
      const a = atan2(-q.tz, q.tx) + (gravel() - .5) * PI
      place(gravel() < .6 ? 'upper-chip' : 'upper-pebble', q, x, y, z,
        size, size * (.4 + .52 * gravel()), a, false)
      patch.push({ x, z, size })
    }
  }
  flush(28)
}
