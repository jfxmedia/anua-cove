import { BufferGeometry, Float32BufferAttribute } from 'three'
import { land, rng } from './coast.js'
import { cliffWidth, cliffX } from './headland.js'
import { rockShape } from './rock-shape.js'
import { floorSample } from './trail-floor.js'

// A long split along the bedding, two transverse breaks and a chipped lip.
// Bake the tilt into the mesh so the render and the upright collision index
// use exactly the same vertices, even where a slab hangs over the shore.
function fracture(seed, depth, dip, tilt) {
  const random = rng(seed)
  const positions = [], uv = [], shades = [], indices = []
  function point(x, y, z, cleft) {
    positions.push(x, y, z)
    uv.push(z, y)
    // TUFA uses these channels for runoff, sheltered pores and mineral seed.
    shades.push(0, cleft, 1)
  }
  const n = 12
  const joint = Math.floor(random() * n)
  for (let i = 0; i < n; i++) {
    const a = (i + random() * .44) * 2 * Math.PI / n
    const u = Math.cos(a), v = Math.sin(a)
    const split = i === joint || i === (joint + 7) % n
    const r = (.43 + random() * .08) / Math.hypot(u ** 3, v ** 3) ** (1 / 3)
    const x = depth * u * r, z = v * r
    const edge = .38 + random() * .09
    const shoulder = .64 + random() * .29
    const notch = split ? .76 : 1
    point(.69 * x, -.48, .69 * z, .65)
    point(x, -.36 + .18 * random(), z, .33)
    point(x * notch, -.12 + .22 * random(), z * notch, split ? .74 : .21)
    point(.96 * x, edge - .06 - .14 * random(), .96 * z, .13)
    point(shoulder * x, edge, shoulder * z, .055)
  }
  point(0, -.49, 0, .7)
  point(0, .47, 0, .06)
  for (let i = 0; i < n; i++) {
    const edge = 5 * i, next = 5 * ((i + 1) % n)
    let k = edge
    // Split the normals across fracture planes but leave the weathered
    // shoulders rounded. Duplicate the same coordinates to keep a seal.
    if (i % 3 === 1 || i === joint || i === (joint + 7) % n) {
      k = positions.length / 3
      positions.push(...positions.slice(3 * edge, 3 * edge + 15))
      shades.push(...shades.slice(3 * edge, 3 * edge + 15))
      uv.push(...uv.slice(2 * edge, 2 * edge + 10))
    }
    for (let j = 0; j < 4; j++) {
      const l = k + j, m = next + j
      indices.push(l, l + 1, m, m, l + 1, m + 1)
    }
    indices.push(5 * n, edge, next, 5 * n + 1, next + 4, edge + 4)
  }
  const mesh = new BufferGeometry()
  mesh.setAttribute('position', new Float32BufferAttribute(positions, 3))
  mesh.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  mesh.setAttribute('shade', new Float32BufferAttribute(shades, 3))
  mesh.setIndex(indices)
  mesh.rotateX(dip).rotateZ(tilt)
  mesh.computeVertexNormals()
  mesh.computeBoundingBox()
  return mesh
}

export function cliffRocks({ meshes, material, batch, flush, colliders, floorPatches = [] }) {
  const random = rng(82317), mineral = rng(3548)
  const stone = material('strata', ['LIMESTONE', 'TUFA', 'LOCAL_COLOR', 'RANGE_FADE'])
  meshes['cliff-slab'] = fracture(153, .48, .08, -.14)
  meshes['cliff-fin'] = fracture(486, .68, -.19, .12)
  meshes['cliff-block'] = fracture(672, .93, .32, -.21)
  meshes['cliff-scree'] = fracture(524, .72, -.37, .51)

  // On a nearly vertical wall the height between terrain vertices can
  // differ by metres from the survey. Seat the rubble on the triangles.
  const ground = (x, z) => floorSample(floorPatches, x, z)?.y ?? land(x, z)
  function toe(z) {
    let lo = cliffX(z), hi = lo + cliffWidth(z)
    for (let i = 0; i < 9; i++) {
      const x = (lo + hi) / 2
      if (ground(x, z) > 0) lo = x
      else hi = x
    }
    return (lo + hi) / 2
  }

  function place(id, x, z, size, height, a, solid = true) {
    const y = ground(x, z)
    const g = meshes[id]
    if (y + height * g.boundingBox.max.y < -.18) return
    if (id === 'cliff-fin' || id === 'cliff-slab') {
      if (y < .52 * height) return
    } else if (!solid && y > .7) return
    batch(id, stone, x, y, z, size, height, size, a, [1, 1, mineral()], solid, solid)
    if (!solid) return
    const shape = rockShape(g, x, y, z, size, a, height / size)
    const { min, max } = g.boundingBox
    colliders.push({
      x, z, a,
      rx: size * Math.max(-min.x, max.x),
      rz: size * Math.max(-min.z, max.z),
      bottom: shape.bounds.min.y, top: shape.bounds.max.y, kind: 'rock', shape,
    })
  }

  // Sets of adjacent slabs share the local strike of the cliff. Leave long
  // stretches of unbroken wall between rockfalls and run a fan below each.
  const falls = []
  for (let z = -164; z < 247; z += 5 + 15 * random() ** 2) {
    const lip = cliffX(z), rise = ground(lip, z)
    if (rise < 2) continue
    const a = Math.atan2(cliffX(z + 3) - cliffX(z - 3), 6)
    const width = Math.min(rise, 3.1 + random() * 7.6)
    const reach = toe(z) - lip
    const level = .12 + .72 * random()
    const count = 2 + Math.floor(random() * 4)
    for (let i = 0; i < count; i++) {
      const dz = width * (random() - .5)
      const k = z + dz
      const x = cliffX(k) + reach * (level + .21 * (random() - .5))
      const size = width * (.45 + .74 * random())
      const height = Math.min(size * (.36 + 1.63 * random()), rise * .83)
      place(i % 2 ? 'cliff-slab' : 'cliff-fin', x, k, size, height, a + .29 * (random() - .5))
    }
    const size = 1.6 + .45 * width * random()
    place('cliff-block', lip + reach + size * .22, z, size, size * (.82 + .6 * random()), a)
    falls.push({ z, width })
  }
  flush(360)

  const chips = []
  for (const fall of falls) {
    const count = Math.floor(4 + fall.width * 1.4 * random())
    for (let i = 0; i < count; i++) {
      const z = fall.z + fall.width * (random() - .5) * 1.68
      const size = .51 + 2.31 * random() ** 2
      const waterline = toe(z)
      const x = waterline + size * (random() ** 2 * 1.05 - .11)
      const a = random() * Math.PI * 2
      place(i % 2 ? 'cliff-scree' : 'cliff-block', x, z, size, size * (.61 + random() * .68), a)
      chips.push({ offset: waterline - cliffX(z), z })
    }
  }
  flush(128)

  for (const group of chips) {
    const count = Math.floor(2 + 7 * random())
    for (let i = 0; i < count; i++) {
      const z = group.z + (random() - .5) * 3.6
      const x = cliffX(z) + group.offset + (random() - .5) * .58
      const size = .07 + .31 * random() ** 2
      place('cliff-scree', x, z, size, size * .52, random() * Math.PI * 2, false)
    }
  }
  flush(42)
}
