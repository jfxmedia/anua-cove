import { Matrix4, Vector3 } from 'three'
import { smooth } from './coast.js'
import { poseWings } from './grackle-wings.js'

// The joints bring the wing alongside the body. The feathers still need
// to slide over one another. Fit their closed shape once in torso space
// (millimetres, +Z towards the bill), then return to each bone's frame.
function fold(p, s, layer) {
  const x = p.x * s * 1000,
    y = p.y * 1000
  let z = p.z * 1000
  // Stagger the trailing edges and carry the scapulars over the elbow.
  if (layer === 0) z -= 11 * smooth(0, 35, 24 - z)
  if (layer === 1) z -= (7 + 0.3 * y) * smooth(0, 44, -z - 16)
  const tip = smooth(26, 116, -z)
  const mid = 7 + 0.27 * z + 12 * tip
  const breadth = 31 - 7 * smooth(0, 44, z) - 23 * smooth(4, 120, -z)
  const depth = 29 + 0.12 * z - 12 * tip
  // Wrap each row around the flank. The outer primaries stack tightly
  // above the tail instead of staying fanned in a vertical plane.
  const row = layer === 1 && y > 17 ? 17 + (y - 17) * 0.32 : y
  const angle = (row - 10 + 14 * tip) * 0.035
  const loft = (x - 30) * (0.68 - 0.47 * tip)
  p.set(s * (breadth + loft) * Math.cos(angle), mid + (depth + loft) * Math.sin(angle), z)
  return p.multiplyScalar(0.001)
}

function shape(geometry, matrix, s, layer) {
  const inverse = matrix.clone().invert()
  const point = new Vector3()
  const { position, normal } = geometry.attributes
  const open = position.array.slice(),
    extended = normal.array.slice()
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(matrix)
    fold(point, s, layer)
      .applyMatrix4(inverse)
      .toArray(position.array, 3 * i)
  }
  geometry.computeVertexNormals()
  const closed = position.array.slice(),
    folded = normal.array.slice()
  // Both extremes must stay in the same culling volume through a blend.
  geometry.computeBoundingSphere()
  const tucked = geometry.boundingSphere.clone()
  position.array.set(open)
  normal.array.set(extended)
  geometry.computeBoundingSphere()
  geometry.boundingSphere.union(tucked)
  return (amount) => {
    for (let i = 0; i < open.length; i++) {
      position.array[i] = closed[i] + (open[i] - closed[i]) * amount
      normal.array[i] = folded[i] + (extended[i] - folded[i]) * amount
    }
    position.needsUpdate = normal.needsUpdate = true
  }
}

export function foldingWing(wing, parts) {
  poseWings([wing], { phase: 0, spread: 0, tuck: 0, brake: 0, bank: 0 })
  const matrix = new Matrix4()
  const shapes = parts.map(({ parent, geometry }, layer) => {
    parent.updateMatrix()
    matrix.multiply(parent.matrix)
    if (!layer) {
      const inverse = matrix.clone().invert()
      for (const point of wing.shaft) {
        point.applyMatrix4(matrix)
        fold(point, wing.s, layer).applyMatrix4(inverse)
      }
    }
    parent.rotation.set(0, 0, 0)
    return shape(geometry, matrix, wing.s, layer)
  })
  let last = 1
  return (open) => {
    const amount = smooth(0, 0.84, open)
    if (amount === last) return
    last = amount
    for (const blend of shapes) blend(amount)
  }
}
