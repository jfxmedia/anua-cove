import { BufferGeometry, ShapeUtils, Vector2 } from 'three'
import { geometry } from './geometry.js'
import { land } from './coast.js'
import { wetTracks } from './cascade.js'
import { rockShape } from './rock-shape.js'
import { blocks, crown, ledgeBack, ledgeHeight } from './falls-rock.js'

// All the fractured blocks share a draw and triangle index for contact.
// Every exposed end has its own split face and its own material coordinates.
export function tufaGeometry() {
  const p = [], indices = [], uv = [], shade = []
  const { abs, min, max, sin, cos } = Math
  const paths = wetTracks()
  let stride
  function band(z, start, seed, edge) {
    const first = p.length / 3
    const local = paths.filter(q => abs(q.z - z) < q.radius)
    return (x, y, crease) => {
      const k = p.length / 3
      p.push(x, y, z)
      uv.push(z, x + y)
      // Water stains the receiving grooves and dribbles beneath their
      // overhangs. Leave high dry facets between neighbouring branches.
      // Record only the path of the water over these blocks. Damp stone at
      // the pool's edge is a separate material property. Baking a full
      // coat here hid the moving contact line in the shader.
      let wet = 0
      for (const q of local) {
        const fall = q.y - y
        const drip = q.lip && fall > 0
        const dx = x - q.x - (drip ? min(.13, fall * .26) : 0)
        const dist = dx * dx + (drip ? .061 : 1) * fall * fall + (z - q.z) ** 2
        wet = max(wet, 1 - dist / (q.radius * q.radius))
      }
      shade.push(wet, min(1, crease + edge), seed)
      if (!start && k > first) {
        indices.push(k - stride - 1, k - 1, k - stride, k - 1, k, k - stride)
      }
    }
  }
  for (const b of blocks) {
    const seed = (b.seed * .618034) % 1
    for (let j = 0; j <= b.count; j++) {
      const s = b.sections[j]
      const z = b.center + b.width * (2 * j / b.count - 1)
      const first = p.length / 3
      const write = band(z, !j, seed, .36 * max(0, 1 - min(j, b.count - j) / 4))
      const front = s.wall[0].x
      write(s.back, b.base, .76)
      for (const { x, y } of s.wall) {
        write(x, y, .18 + min(.57, max(0, (x - min(s.x, front)) * 3.4)))
      }
      for (let m = 1; m <= 18; m++) {
        const x = s.x + (s.back - s.x) * (m / 18) ** 1.35
        write(x, crown(s, x), .045 + .3 * (m / 18) ** 3)
      }
      write(s.back, b.base, .76)
      stride = p.length / 3 - first
      // Preserve the undercut when closing an exposed fracture plane.
      if (j === 0 || j === b.count) {
        const ends = []
        for (let k = first; k < first + stride - 1; k++)
          ends.push(new Vector2(p[3 * k], p[3 * k + 1]))
        for (const [a, c, d] of ShapeUtils.triangulateShape(ends, []))
          indices.push(first + a, first + (j ? c : d), first + (j ? d : c))
      }
    }
  }
  // A short recessed chute seals the spring to the top rocks. Keep the
  // gravel behind the water, including between two neighbouring blocks.
  for (let j = 0; j <= 112; j++) {
    const z = 20.74 + .0225 * j, back = ledgeBack(z)
    const first = p.length / 3
    const point = band(z, !j, .73, .08)
    const base = min(1.74, ledgeHeight(0, back, z))
    const crest = land(15.5, z)
    point(back, .08, .74)
    for (let i = 0; i <= 20; i++) {
      const t = i / 20, x = back + (15.5 - back) * t
      const rib = .029 * sin(25 * z + 2 * t) + .015 * cos(32 * z - 7 * t)
      point(x, max(land(x, z) + .009, base + (crest - base) * t ** .81 + rib * sin(Math.PI * t)), .42)
    }
    point(15.56, crest - .13, .4)
    stride = p.length / 3 - first
  }
  return geometry(p, indices, uv, shade)
}

export function fallsGeology(env) {
  const g = tufaGeometry()
  const mesh = env.add(g, env.material('strata', ['DOUBLE', 'LIMESTONE', 'TUFA', 'LOCAL_COLOR']), true, true)
  mesh.name = 'Spring boulders'
  // Visibility tiles rewrite the draw indices as the camera turns.
  // Keep fixed triangle numbers for the collision grid, sharing positions.
  const solid = new BufferGeometry()
  solid.setAttribute('position', g.attributes.position)
  solid.setIndex(g.index.clone())
  const shape = rockShape(solid, 0, 0, 0, 1, 0)
  const { min, max } = shape.bounds
  env.colliders.push({
    x: (min.x + max.x) / 2, z: (min.z + max.z) / 2, a: 0,
    rx: (max.x - min.x) / 2, rz: (max.z - min.z) / 2,
    top: max.y, shape, kind: 'rock', creek: true, cascade: true,
  })
}
