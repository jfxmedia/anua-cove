import { BufferGeometry, Float32BufferAttribute } from 'three'
import { land, rng } from './coast.js'
import { cliffWidth, cliffX, exposure } from './headland.js'
import { rockShape } from './rock-shape.js'
import { floorSample } from './trail-floor.js'

// A long split along the bedding, two transverse breaks and a chipped lip.
// Bake the tilt into the mesh so the render and the upright collision index
// use exactly the same vertices, even where a slab hangs over the shore.
export function fracture(seed, depth, dip, tilt, worn = false) {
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
  const base = worn ? .86 : 1, rim = worn ? .82 : .96
  for (let i = 0; i < n; i++) {
    const a = (i + random() * .44) * 2 * Math.PI / n
    const u = Math.cos(a), v = Math.sin(a)
    const split = i === joint || i === (joint + 7) % n
    // Wave-tumbled blocks lose their square corners and sharp shoulders.
    const r = (.43 + random() * .08) / (worn ? 1 : Math.hypot(u ** 3, v ** 3) ** (1 / 3))
    const x = depth * u * r, z = v * r
    const edge = .38 + random() * .09
    const shoulder = (worn ? .37 : .64) + random() * .29
    const notch = split ? (worn ? .92 : .76) : 1
    point(.69 * x, -.48, .69 * z, .65)
    point(base * x, -.36 + .18 * random(), base * z, .33)
    point(x * notch, -.12 + .22 * random(), z * notch, split ? .74 : .21)
    point(rim * x, edge - .06 - .14 * random(), rim * z, .13)
    point(shoulder * x, edge, shoulder * z, .055)
  }
  point(0, -.49, 0, .7)
  point(0, .47, 0, .06)
  for (let i = 0; i < n; i++) {
    const edge = 5 * i, next = 5 * ((i + 1) % n)
    let k = edge
    // Split the normals across fracture planes but leave the weathered
    // shoulders rounded. Duplicate the same coordinates to keep a seal.
    if (!worn && (i % 3 === 1 || i === joint || i === (joint + 7) % n)) {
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
  const stone = material('strata', ['LIMESTONE', 'TUFA', 'CLIFF', 'LOCAL_COLOR', 'RANGE_FADE'])
  meshes['cliff-slab'] = fracture(153, .71, .08, -.14)
  meshes['cliff-ledge'] = fracture(486, .55, -.11, -.22)
  meshes['cliff-block'] = fracture(672, .93, .32, -.21, true)
  meshes['cliff-scree'] = fracture(524, .72, -.37, .51, true)

  // The surf cuts into the actual terrain triangles between survey points.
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
    // Keep even the ends of a tilted slab out of the sandy beach centres.
    const g = meshes[id]
    const { min, max } = g.boundingBox
    const rx = size * Math.max(-min.x, max.x), rz = size * Math.max(-min.z, max.z)
    const radius = rx * Math.abs(Math.sin(a)) + rz * Math.abs(Math.cos(a))
    if (exposure(z) < .12 || !exposure(z - radius) || !exposure(z + radius)) return
    const lip = cliffX(z)
    if (x < lip || x > lip + cliffWidth(z) + 3) return
    const y = ground(x, z)
    // Include the high corner of a tilted cap in the 15-foot limit.
    const top = y + height * g.boundingBox.max.y
    if (top > 4.57 || top < -.14 || (!solid && y > .7)) return
    batch(id, stone, x, y, z, size, height, size, a, [1, 1, mineral()], solid, solid)
    if (!solid) return
    const shape = rockShape(g, x, y, z, size, a, height / size)
    colliders.push({
      x, z, a, rx, rz,
      bottom: shape.bounds.min.y, top: shape.bounds.max.y, kind: 'rock', shape,
    })
  }

  // Thin, adjoining beds follow the local strike. A set can surface high
  // on the bluff or as a nearly submerged bench under a breaking wave.
  const ledges = []
  for (let z = -165; z < 247; z += 2.7 + 14 * random() ** 2) {
    const rock = exposure(z)
    if (rock < .18 || ground(cliffX(z), z) < .5) continue
    const a = Math.atan2(cliffX(z + 2) - cliffX(z - 2), 4)
    const width = 2 + rock * (1 + 4 * random())
    const level = .2 + .81 * random()
    const count = 1 + Math.floor(random() * 4)
    for (let i = 0; i < count; i++) {
      const k = z + width * (random() - .5)
      const lip = cliffX(k)
      const x = lip + (toe(k) - lip) * (level + .34 * (random() - .5))
      const size = width * (.35 + .53 * random())
      const height = size * (.18 + .23 * random())
      place(i % 2 ? 'cliff-slab' : 'cliff-ledge', x, k, size, height, a + .34 * (random() - .5))
    }
    if (random() < .28) {
      const size = 1.4 + random() * 1.6
      place('cliff-block', toe(z) + 1 + random() * 2, z, size, size * .91, a)
    }
    ledges.push({ z, width })
  }
  flush(240)

  // Detached blocks concentrate at the toe, breaking into smaller pieces
  // at the edges of each outcrop and where rock grades into sand.
  const chips = []
  for (const ledge of ledges) {
    const count = Math.floor(2 + ledge.width * 1.35 * random())
    for (let i = 0; i < count; i++) {
      const offset = random() - .5
      const z = ledge.z + ledge.width * offset * 1.68
      const size = .32 + (1 - Math.abs(offset)) * exposure(z) * 1.87 * random() ** 2
      const x = toe(z) + size * (random() * 1.45 - .62)
      const a = random() * Math.PI * 2
      place(i % 2 ? 'cliff-scree' : 'cliff-block', x, z, size, size * (.5 + random() * .53), a)
      chips.push({ x, z })
    }
  }
  flush(128)

  for (const group of chips) {
    const count = Math.floor(2 + 7 * random())
    for (let i = 0; i < count; i++) {
      const z = group.z + (random() - .5) * 2.6
      const x = group.x + (random() - .5) * 1.8
      const size = .07 + .23 * random() ** 2
      place('cliff-scree', x, z, size, size * .52, random() * Math.PI * 2, false)
    }
  }
  flush(42)
}
