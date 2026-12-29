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

test('free water reflects at both interfaces without an opaque outline at grazing angles', () => {
  assert.match(shader, /float fres=waterFresnel\(cosine,ct\);/)
  assert.match(shader, /if\(!rivulet\)fres=2\.\*fres\/\(1\.\+fres\);/)
  assert.match(shader, /fres\*=masking;/)
  assert.match(shader, /float glint=lit\*masking\*/)
  // Sweep incidence from the silhouette to face-on, including the
  // smoothest lip and roughest unresolved splash. Even the thickest
  // unaerated fold should show the stone clearly when viewed face-on.
  const ior = 1.333
  for (let i = 0; i <= 100; i++) {
    const c = i / 100, ct = Math.sqrt(1 - (1 - c * c) / (ior * ior))
    const rs = (c - ior * ct) / (c + ior * ct)
    const rp = (ior * c - ct) / (ior * c + ct)
    const fres = .5 * (rs * rs + rp * rp)
    for (const rough of [.048, .17, .49]) {
      const mask = 2 * c / (c + Math.hypot(c, rough * Math.sqrt(1 - c * c)))
      const reflected = mask * 2 * fres / (1 + fres)
      assert(reflected >= 0 && reflected < .8)
      if (!i) assert.equal(reflected, 0)
      if (i === 100) assert(Math.abs(reflected - .04) < .0002)
      const transmission = (1 - reflected) * (1 - (.026 + .046 + .098) / ct)
      assert(transmission >= 0 && transmission <= 1)
      if (i >= 80) assert(transmission > .74)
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
