import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene, Vector3 } from 'three'
import { motionTag } from '../gpu/motion-inputs.js'
import { waterfall } from '../src/waterfall.js'

const { mesh } = waterfall(new Scene(), {}, {})
const shader = mesh.material.fragmentShader

test('a turning rivulet keeps its two banks distinct through a fold and a camera reversal', () => {
  assert.match(shader, /cross\(dy\*side\.x-dx\*side\.y,normal\)/)
  assert.match(shader, /float curl=sheet\.x\*.*rim/)
  const x = new Vector3(1, 0, 0), y = new Vector3(0, 1, 0)
  // Under a tilted perspective the screen basis is neither orthogonal
  // nor constant. The recovered direction must still point to bank +1.
  for (const turn of [0, .5, 1.7, 3.1, 4.6]) {
    const bank = x.clone().applyAxisAngle(y, turn)
    for (const side of [-1, 1]) {
      const dx = bank.clone().multiplyScalar(.002 * side).addScaledVector(y, -.0007)
      const dy = y.clone().multiplyScalar(.001).addScaledVector(bank, .0003 * side)
      const normal = dx.clone().cross(dy).normalize()
      const du = dx.dot(bank), dv = dy.dot(bank)
      const across = dy.clone().multiplyScalar(du).addScaledVector(dx, -dv).cross(normal).normalize()
      assert(across.distanceTo(bank) < 1e-6)
    }
  }
})

test('a clear bead transmits an inverted view through its two interfaces with one depth-tested blend', () => {
  assert.equal(motionTag(mesh), 0)
  assert(mesh.material.transparent && !mesh.material.depthWrite && mesh.material.forceSinglePass)
  assert.match(shader, /gl_FragCoord\.z<=textureLod\(depth/)
  assert.match(shader, /dot\(axis,eye\)>0\./)
  assert.match(shader, /refract\(-eye,n,\.75\)/)
  assert.match(shader, /refract\(inside,-exitAxis,1\.\/\.75\)/)
  function refract(ray, normal, ratio) {
    const cosine = ray.dot(normal)
    const transmitted = Math.sqrt(1 - ratio * ratio * (1 - cosine * cosine))
    return ray.clone().multiplyScalar(ratio).addScaledVector(normal, -ratio * cosine - transmitted)
  }
  const incoming = new Vector3(0, 0, -1)
  for (const y of [-.999, -.75, -.2, 0, .2, .75, .999]) {
    const front = new Vector3(0, y, Math.sqrt(1 - y * y))
    const inside = refract(incoming, front, .75)
    const exit = front.clone().addScaledVector(inside, -2 * front.dot(inside))
    const through = refract(inside, exit.negate(), 1 / .75)
    assert(Math.abs(through.length() - 1) < 1e-6)
    if (y === 0) assert(through.equals(incoming))
    else assert(y * through.y < 0)
  }
})
