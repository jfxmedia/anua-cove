import { geometry } from './geometry.js'
import { land } from './coast.js'
import { rockShape } from './rock-shape.js'
import { ledgeBack, ledgeFront, ledgeHeight, ledgeWall } from './falls-rock.js'

// Trace a continuous section up the submerged foot, both overhangs and the
// eroded chute behind the top drop. Shared vertices keep the wet seams closed.
export function tufaGeometry() {
  const p = [], indices = [], uv = []
  let stride
  for (let j = -1; j <= 101; j++) {
    const z = 22 + (Math.max(0, Math.min(100, j)) - 50) * .025
    const side = j < 0 ? -.14 : j > 100 ? .14 : 0
    const start = p.length / 3
    function point(x, y) {
      const k = p.length / 3
      const h = side ? .05 + .018 * y : y
      p.push(x, h, z + side)
      uv.push(.65 * z, .65 * (x + h))
      if (start && k > start) {
        indices.push(k - stride - 1, k - 1, k - stride, k - 1, k, k - stride)
      }
    }
    // Meet the upper wall at its actual intersection with the sloped shelf.
    let joint = ledgeFront(0, z)
    for (let i = 0; i < 5; i++) joint = ledgeWall(0, ledgeHeight(1, joint, z), z)
    let y = .08
    const back = ledgeBack(z)
    for (const stage of [1, 0]) {
      const lip = ledgeFront(stage, z)
      const top = ledgeHeight(stage, lip, z)
      for (let i = stage ? 0 : 1; i <= 32; i++) {
        const h = top - (top - y) * (1 - i / 32) ** 1.3
        point(ledgeWall(stage, h, z), h)
      }
      for (let i = 1; i <= 26; i++) {
        const x = lip + ((stage ? joint : back) - lip) * i / 26
        y = ledgeHeight(stage, x, z)
        point(x, y)
      }
    }
    const crest = land(15.5, z)
    for (let i = 1; i <= 20; i++) {
      const t = i / 20
      const x = back + (15.5 - back) * t
      const rib = .032 * Math.sin(25 * z + 2 * t) + .019 * Math.cos(32 * z - 7 * t)
      point(x, Math.max(land(x, z) + .014, y + (crest - y) * t ** .64 + rib * Math.sin(Math.PI * t)))
    }
    point(15.56, crest - .1)
    stride = p.length / 3 - start
  }
  return geometry(p, indices, uv)
}

export function fallsGeology(env) {
  const g = tufaGeometry()
  const mesh = env.add(g, env.material('strata', ['DOUBLE', 'LIMESTONE', 'TUFA']), true, true)
  mesh.name = 'Spring tufa ledges'
  const shape = rockShape(g, 0, 0, 0, 1, 0)
  const { min, max } = shape.bounds
  env.colliders.push({
    x: (min.x + max.x) / 2, z: (min.z + max.z) / 2, a: 0,
    rx: (max.x - min.x) / 2, rz: (max.z - min.z) / 2,
    top: max.y, shape, kind: 'rock', creek: true,
  })
}
