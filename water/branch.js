import * as T from 'three'
import { snag } from './flow.js'

// One mesh for the whole fork, including the splintered ends. The ridges
// follow each limb and catch the same light as the trees on the bank.
export function branch(env) {
  const points = [],
    uv = [],
    indices = [],
    colors = []
  function limb(radius, tip, ...knots) {
    const curve = new T.CatmullRomCurve3(knots.map((p) => new T.Vector3(...p)))
    const rows = knots.length * 5,
      sides = 12
    const frame = curve.computeFrenetFrames(rows, false)
    const length = curve.getLength()
    for (let j = 0; j <= rows; j++) {
      const f = j / rows,
        at = curve.getPointAt(f)
      const scale = radius * (1 - f) + tip * f
      for (let k = 0; k <= sides; k++) {
        const angle = (2 * Math.PI * k) / sides,
          id = points.length / 3
        const r = scale * (1 + 0.075 * Math.cos(3 * angle + f * 3) + 0.041 * Math.sin(7 * angle + f * 2))
        const p = at
          .clone()
          .addScaledVector(frame.normals[j], r * Math.cos(angle))
          .addScaledVector(frame.binormals[j], r * Math.sin(angle))
        if (j === rows) p.addScaledVector(frame.tangents[j], tip * Math.sin(5 * angle) * 0.84)
        points.push(p.x, p.y, p.z)
        uv.push(k / sides, (length * f) / (radius * 7))
        const damp = 0.62 + 0.33 * Math.cos(angle + 0.2)
        colors.push(damp, damp * 0.93, damp * 0.76)
        if (j && k) indices.push(id - sides - 2, id - sides - 1, id, id - sides - 2, id, id - 1)
      }
    }
    const end = points.length / 3
    for (let k = 1; k < sides - 1; k++) indices.push(end - 1, end - k - 1, end - k - 2)
  }
  limb(
    0.143,
    0.066,
    [-0.13, -0.04, 0],
    [0.32, 0, 0.04],
    [0.85, -0.036, -0.025],
    [1.4, 0.012, 0.02],
    [1.96, -0.015, 0.001],
    [snag.length, 0, -0.04],
  )
  limb(0.084, 0.026, [0.78, -0.023, -0.02], [1.17, 0.14, 0.14], [1.65, 0.21, 0.28], [1.96, 0.36, 0.26])
  limb(0.032, 0.008, [1.44, 0.19, 0.24], [1.59, 0.3, 0.47], [1.89, 0.42, 0.55])
  limb(
    0.057,
    0.019,
    [1.38, 0.014, 0.025],
    [1.73, 0.04, -0.24],
    [2.04, 0.085, -0.31],
    [2.32, 0.11, -0.56],
  )
  limb(0.034, 0.009, [1.91, 0.083, -0.31], [2.07, 0.17, -0.24], [2.15, 0.26, -0.2])
  limb(0.069, 0.044, [0.24, 0, 0.03], [0.36, 0.21, -0.08], [0.5, 0.32, -0.08])
  limb(0.05, 0.018, [0.06, 0, 0.01], [0.22, -0.13, 0.28], [0.46, -0.2, 0.46])
  const geometry = new T.BufferGeometry()
  for (const [name, data, n] of [
    ['position', points, 3],
    ['uv', uv, 2],
    ['shade', colors, 3],
  ])
    geometry.setAttribute(name, new T.Float32BufferAttribute(data, n))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const mesh = env.add(geometry, env.material('tree', ['DOUBLE', 'WOOD', 'LOCAL_COLOR']))
  mesh.name = 'Creek snag'
  mesh.userData.movingBranch = true
  mesh.frustumCulled = false
  mesh.position.set(snag.x, snag.y, snag.z)
  return function pose(enabled, fall) {
    mesh.visible = enabled
    mesh.rotation.set(0, snag.yaw, 1.04 * (1 - Math.min(1, fall / 0.94) ** 2) - 0.085, 'YXZ')
  }
}
