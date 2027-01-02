// Fixed roots with optional additive geometry. Reject entire subtrees before
// testing individual projected lengths. Output order stays stable as we turn.
import { Box3, Sphere, Vector3 } from 'three'

export function detailClusters(items, reach, minimum) {
  const span = new Vector3()
  function build(group) {
    const box = new Box3()
    let size = 0
    for (const item of group) {
      box.expandByPoint(item.point)
      size = Math.max(size, item.size)
    }
    box.expandByScalar(size * reach)
    const node = { size, box }
    if (group.length <= 24) node.items = group
    else {
      box.getSize(span)
      const axis = span.x > span.y && span.x > span.z ? 'x' : span.y > span.z ? 'y' : 'z'
      group.sort((a, b) => a.point[axis] - b.point[axis])
      const mid = group.length >> 1
      node.left = build(group.slice(0, mid))
      node.right = build(group.slice(mid))
    }
    return node
  }
  const root = build(items.slice())
  const bounds = new Sphere()
  function visit(node, view, v, focal, emit) {
    const { min, max } = node.box
    const depth = -v[14] - v[2] * (v[2] > 0 ? max.x : min.x)
      - v[6] * (v[6] > 0 ? max.y : min.y) - v[10] * (v[10] > 0 ? max.z : min.z)
    if (depth * minimum >= focal * node.size || !view.intersectsBox(node.box)) return
    if (node.items) {
      for (const item of node.items) {
        const p = item.point
        const z = -v[14] - v[2] * p.x - v[6] * p.y - v[10] * p.z
        if (z < -reach * item.size || z * minimum >= focal * item.size) continue
        // A close, oblique view can straddle many clusters. Cull their
        // offscreen members without dropping tips that cross the frame.
        if (!view.intersectsSphere(bounds.set(p, reach * item.size))) continue
        emit(item, focal * item.size / Math.max(.001, z))
      }
    } else {
      visit(node.left, view, v, focal, emit)
      visit(node.right, view, v, focal, emit)
    }
  }
  return (camera, view, focal, emit) => visit(root, view, camera.matrixWorldInverse.elements, focal, emit)
}
