import * as T from 'three'
import { head, section } from './spring-layout.js'
import { land } from './coast.js'
import { trunk } from './collisions.js'

// The current palms over the creek carry the first viable grip more
// than six metres up. Three broken riparian saplings reach out over the
// pools. Coordinates follow the surveyed banks, clear of the movable snag.
// Each row ends with the observed patch of water below the low fork.
const forks = [
  [[3.76, 9.36], [4.57, 1.03, 9.18], [4.68, 0.83, 9.94], [3.61, 2.11, 9.78], [5.32, 8.86]],
  [[9.24, 13.09], [8.05, 1.36, 12.44], [8.11, 1.04, 13.53], [9.14, 2.38, 12.53], [7.17, 12.68]],
  [[11.49, 25.67], [11.23, 1.51, 23.19], [10.26, 1.26, 23.11], [11.68, 2.24, 25.17], [11.35, 21.91]],
]

export function riverPerches(env) {
  const hunting = [], lookouts = []
  const positions = [], normals = [], uv = [], colors = [], indices = []
  const v = (x, y, z) => new T.Vector3(x, y, z)
  const up = v(0, 1, 0)
  // Parallel transport the bark seam across the bend. The last horizontal
  // twig has a vertex directly on top so both feet can wrap the same wood.
  function limb(points, base, tip, grip = false) {
    const sides = base > 0.022 ? 10 : 6
    let axis = up.clone(), length = 0
    for (let i = 0; i < points.length; i++) {
      const at = points[i]
      if (i) length += at.distanceTo(points[i - 1])
      const f = i / (points.length - 1)
      const tangent = points[Math.min(i + 1, points.length - 1)].clone()
        .sub(points[Math.max(0, i - 1)]).normalize()
      if (grip) axis.copy(up)
      if (Math.abs(axis.dot(tangent)) > 0.98) axis.set(1, 0, 0)
      axis.addScaledVector(tangent, -axis.dot(tangent)).normalize()
      const side = tangent.clone().cross(axis)
      for (let j = 0; j <= sides; j++) {
        const angle = j * 2 * Math.PI / sides
        const n = axis.clone().multiplyScalar(Math.cos(angle)).addScaledVector(side, Math.sin(angle))
        const radius = (base + (tip - base) * f) * (grip ? 1 : 1 + 0.062 * Math.sin(3 * angle + f))
        const point = at.clone().addScaledVector(n, radius)
        if (f === 1 && !grip) point.addScaledVector(tangent, tip * Math.sin(4 * angle))
        const id = positions.length / 3
        positions.push(point.x, point.y, point.z)
        normals.push(n.x, n.y, n.z)
        uv.push(j / sides, length / (7 * base))
        const value = 0.76 + 0.1 * Math.sin(4 * angle) + 0.12 * f
        colors.push(value * 0.97, value, value * 0.84)
        if (i && j) indices.push(id - sides - 2, id - sides - 1, id, id - sides - 2, id, id - 1)
      }
    }
    const last = positions.length / 3 - 1
    for (let i = 1; i < sides - 1; i++) indices.push(last, last - i - 1, last - i)
  }
  for (const [i, [[x, z], low, side, high, [tx, tz]]] of forks.entries()) {
    const ground = land(x, z)
    const root = v(x, ground - 0.12, z)
    const sign = i === 1 ? -1 : 1
    const elbow = v(x + 0.134 * sign, ground + 0.32, z - 0.05)
    const fork = elbow.clone().lerp(v(...high), 0.41).add(v(-0.082, 0, 0.043 * sign))
    const crown = v(...high).add(v(-0.24 * sign, -0.14, -0.063))
    // The walker's obstacle follows the woody stem. The fine horizontal
    // twigs remain accessible to the birds from both sides.
    env.colliders.push(trunk(x, z, fork.x - x, fork.z - z, 0.065, crown.y, 'tree'))
    limb([root, v(x - 0.074, ground + 0.144, z + 0.043), elbow, fork, crown,
      crown.clone().add(v(-0.045, 0.19, -0.03))], 0.064, 0.02)
    // A second, lower lateral twig approaches a shoal from another side.
    for (const grip of [low, side, high]) {
      const top = grip === high
      const site = v(...grip)
      const direction = top ? v(sign, 0, 0.21).normalize() : v(tx - site.x, 0, tz - site.z).normalize()
      const across = direction.clone().cross(up)
      const attach = (top ? crown : grip === side ? fork : elbow).clone()
      const base = site.clone().addScaledVector(direction, -0.17)
      const knee = attach.clone().lerp(base, 0.56).addScaledVector(across, top ? -0.037 : 0.085)
      knee.y += top ? 0.046 : 0.069
      const radius = top ? 0.012 : 0.015
      const tip = site.clone().addScaledVector(direction, 0.19)
      limb([attach, knee, base], top ? 0.023 : 0.039, radius * 1.19)
      limb([base, site, tip], radius * 1.2, radius * 0.8, true)
      limb([knee, knee.clone().addScaledVector(across, 0.14).add(v(0, 0.087, 0)),
        knee.clone().addScaledVector(across, 0.19).add(v(-0.039, 0.16, -0.063))], 0.012, 0.003)
      if (!top) {
        const spur = tip.clone().addScaledVector(across, 0.066)
          .addScaledVector(direction, 0.12).add(v(0, -0.026, 0))
        limb([tip, spur, spur.clone().addScaledVector(direction, 0.09).add(v(0, 0.036, 0))], 0.012, 0.004)
      }
      const list = top ? lookouts : hunting
      list.push({ x: site.x, y: site.y + radius, z: site.z, type: 'branch', radius,
        yaw: Math.atan2(direction.x, direction.z), tx, tz })
    }
  }
  const wood = new T.BufferGeometry()
  for (const [name, data, n] of [['position', positions, 3], ['normal', normals, 3],
    ['uv', uv, 2], ['shade', colors, 3]])
    wood.setAttribute(name, new T.Float32BufferAttribute(data, n))
  wood.setIndex(indices)
  env.add(wood, env.material('tree', ['DOUBLE', 'WOOD', 'LOCAL_COLOR'])).name = 'Creek hunting perches'
  const rocks = env.colliders.filter(o => o.kind === 'rock' && o.shape &&
    o.z < 26 && ((o.z > 12 && o.x > 3 && o.x < 14.5) ||
      (o.z > -2 && o.z <= 12 && Math.abs(o.x - section(o.z)) < 3.4)))
  return { hunting, lookouts, rocks }
}

// The creek runs beyond the grackles' perch survey. Sample the actual
// rock scans on both banks and beside the falls, keeping one usable
// landing per outcrop. Reject shelves too steep for both feet.
export function riverLedges(rocks, habitat) {
  const rests = []
  for (const o of rocks) {
    const estuary = o.z <= 12
    const min = estuary ? head(o.z) + 0.22 : 0.62
    if (o.top < min || o.top > 2.65) continue
    let best
    for (const dx of [0, -0.4, 0.4]) for (const dz of [0, -0.4, 0.4]) {
      const x = o.x + dx * o.rx, z = o.z + dz * o.rz
      const height = o.shape.height
      const y = height(x, z)
      if (!(y > (best?.y ?? min)) || y < habitat.bed(x, z) + 0.05 ||
          habitat.surface(x, z) > y || habitat.blocked?.(x, y + 0.06, z)) continue
      const feet = [height(x - 0.025, z), height(x + 0.025, z),
        height(x, z - 0.025), height(x, z + 0.025)]
      if (feet.some(h => Math.abs(y - h) > 0.014)) continue
      const yaw = z < 19 ? Math.atan2(section(z) - x, 0) : Math.atan2(11.3 - x, 22 - z)
      // The estuary is a watch post, not a spawning point. Hunt here
      // only if the live school moves within reach.
      best = { x, y, z, yaw, type: 'rock', refuge: !estuary }
    }
    if (best && !rests.some(p => Math.hypot(p.x - best.x, p.z - best.z) < 1.4))
      rests.push(best)
  }
  return rests
}
