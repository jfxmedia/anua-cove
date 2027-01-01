// Small foliage shares a colour/normal atlas and the same hinge convention
// as the large blades. Build once, then let the scene index cull by tile.
import { Float32BufferAttribute, Vector3 } from 'three'
import { land } from './coast.js'
import { geometry } from './geometry.js'
import { atlasSize, plates } from './herbarium.js'
const { sin, cos, abs, min, max } = Math
const up = new Vector3(0, 1, 0)
export function foliageBed(env) {
  const positions = [],
    indices = [],
    uv = [],
    shade = [],
    hinge = [],
    breeze = []
  const { brush } = env
  function pivot(root, flex) {
    const id = flex && brush ? brush.register(root.x, root.y, root.z, flex) : 0
    return [root.x, root.y, root.z, id]
  }
  function vertex(p, plate, u, t, tint, value, axis, wind, i, j, cols) {
    const [x, y, w, h] = plates[plate]
    const k = positions.length / 3
    positions.push(p.x, p.y, p.z)
    uv.push((x + 8 + u * (w - 16)) / atlasSize, (y + 8 + t * (h - 16)) / atlasSize)
    shade.push(tint[0] * value, tint[1] * value, tint[2] * value)
    hinge.push(...axis)
    breeze.push(wind)
    if (i && j) indices.push(k - cols - 2, k - cols - 1, k, k, k - 1, k - cols - 2)
  }
  // Integrate the midrib by arc length. A returning tip can curl all the
  // way back under the leaf. Rotate the cross section around that rib.
  function leaf(
    root,
    plate,
    angle,
    length,
    width,
    lift,
    bend,
    tint,
    {
      steps = 5,
      cols = 2,
      pinnae = false,
      flex = 0.78,
      axis = pivot(root, flex),
      twist = 0,
      fold = 0.18,
      swerve = 0,
      roll = 0,
      wind = 0.19,
      shape = null,
      lean = null,
      ground = false,
      baseTint = tint,
    } = {},
  ) {
    const center = root.clone(),
      lateral = new Vector3(),
      normal = new Vector3(),
      point = new Vector3()
    const blade = axis[3]
    const midpoint = pinnae && new Vector3()
    const stride = pinnae ? 2 : 1
    // Every litter vertex uses the same rest-height reference; only its
    // contact with the terrain under the curved blade varies.
    const rootGround = ground ? land(root.x, root.z) : 0
    for (let row = 0; row <= steps * stride; row++) {
      const i = row / stride, between = row % stride
      const t = i / steps,
        at = between ? t : (i - 0.5) / steps
      const a = angle + swerve * sin(at * 4.8),
        b = lift - bend * at
      const rib = between ? midpoint.copy(center) : center
      if (i) {
        const d = length / steps * (between ? .5 : 1)
        rib.x += cos(a) * cos(b) * d
        rib.y += sin(b) * d
        rib.z += sin(a) * cos(b) * d
        if (lean) rib.addScaledVector(lean, (between ? .5 : 1) / steps)
      }
      const w = width * (shape ? max(0.012, shape(t)) : 1)
      const yaw = pinnae ? angle + swerve * sin(t * 4.8) : a
      const tilt = pinnae ? lift - bend * t : b
      lateral.set(-sin(yaw), 0, cos(yaw))
      normal.set(-cos(yaw) * sin(tilt), cos(tilt), -sin(yaw) * sin(tilt))
      if (between) {
        // Bow each half-step away from the chord by its local curvature.
        // The original rib stations and player contacts stay fixed.
        const arc = length / (8 * steps * steps)
        rib.addScaledVector(normal, bend * arc)
           .addScaledVector(lateral, -4.8 * swerve * cos(t * 4.8) * cos(tilt) * arc)
      }
      const rot = roll + twist * t
      const sample = i === Math.ceil(steps * 0.56) || i === steps
      if (blade && brush.spray && !ground && !pinnae && t >= .5)
        brush.spray.sample(blade, center.x, center.y, center.z, min(.065, .006 + .8 * w))
      if (blade && sample) {
        const y = center.y + (ground ? land(center.x, center.z) - rootGround : 0)
        brush.sample(blade, center.x, y, center.z, min(0.067, 0.011 + 0.73 * w))
      }
      // Adiantum has a long bare stipe. The pinnae start at 19% of
      // the drawing, but halfway along the physical frond.
      const maiden = plate === 'maidenhair'
      const v = maiden ? (t < 0.5 ? t * 0.38 : 0.19 + (t - 0.5) * 1.62) : t
      for (let j = 0; j <= cols; j++) {
        const u = (2 * j) / cols - 1
        // Shallow troughs beside the raised rachis turn up at the margins.
        const cup = fold * abs(u) * (pinnae ? 2.4 * abs(u) - 1.4 : 1)
        point
          .copy(rib)
          .addScaledVector(lateral, w * (u * cos(rot) - cup * sin(rot)))
          .addScaledVector(normal, w * (u * sin(rot) + cup * cos(rot)))
        if (ground) point.y += land(point.x, point.z) - rootGround
        // Smaller sites follow the tilting pinnae as well as the rib.
        if (pinnae && blade && brush.spray && t >= .5 && abs(u) <= .5)
          brush.spray.sample(blade, point.x, point.y, point.z, .003 + .39 * w)
        vertex(
          point,
          plate,
          j / cols,
          v,
          i === 0 ? baseTint : tint,
          0.61 + 0.49 * t + 0.07 * u,
          axis,
          wind * t * t,
          row,
          j,
          cols,
        )
      }
    }
    return center
  }
  // Slightly domed pad against the wood. Its perimeter sinks into the
  // bark, so even the lowest moss tufts share the tilt of the host.
  function moss(root, a, radius, tint) {
    const axis = pivot(root, 0),
      point = new Vector3(),
      outward = new Vector3(cos(a), 0, sin(a))
    const along = new Vector3(-sin(a), 0, cos(a))
    for (let i = 0; i <= 4; i++)
      for (let j = 0; j <= 4; j++) {
        const u = j * 0.5 - 1,
          v = i * 0.5 - 1
        point
          .copy(root)
          .addScaledVector(along, radius * u)
          .addScaledVector(up, radius * 1.54 * v)
          .addScaledVector(outward, radius * (0.46 - 0.89 * u * u - 0.58 * v * v))
        vertex(point, 'moss', j / 4, i / 4, tint, 1 - 0.41 * (u * u + v * v), axis, 0, i, j, 4)
      }
  }
  function finish(name, range, cast) {
    if (!indices.length) return
    const g = geometry(positions, indices, uv, shade)
    g.setAttribute('breeze', new Float32BufferAttribute(breeze, 1))
    g.setAttribute('hinge', new Float32BufferAttribute(hinge, 4))
    const mesh = env.add(
      g,
      env.material('epiphyte', ['FOLIAGE', 'LOCAL_COLOR', 'DOUBLE', 'FLEX']),
      cast,
      false,
    )
    mesh.name = name
    mesh.userData.foliageRange = range
  }
  return { leaf, moss, pivot, finish }
}
