import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene, Vector3 } from 'three'
import { motionTag } from '../gpu/motion-inputs.js'
import { waterfall } from '../src/waterfall.js'

const { mesh } = waterfall(new Scene(), {}, {})
const shader = mesh.material.fragmentShader

test('a torn sheet keeps one lateral coordinate and curls only at a stretched free edge', () => {
  assert.match(shader, /bool curtain=!splash && !attached;/)
  assert.match(shader, /vec3 across=vec3\(0\.,0\.,1\.\);/)
  assert.match(shader, /float curl=sheet\.x\*rim\*.*stretch;/)
  assert.doesNotMatch(shader, /st\.x\+=.*sheet\.x/)
  // Both kinds of sheet thin out before a cell disappears. Only
  // the sparse runoff gets the extra lateral rim falloff.
  assert.match(shader, /cover\*=mix\(smoothstep\(\.035,\.58,mass\),smoothstep\(\.01,\.32,load\.x\)\*\(1\.-\.53\*rim\),load\.w\);/)
})

test('the cross-stream tangent stays perpendicular to the normal around the entire lip', () => {
  assert.match(mesh.material.vertexShader, /radial\.z\*=radial\.y-radial\.x;/)
  for (const grade of [0, .25, .5, .75, 1]) {
    for (const tilt of [-.4, -.05, 0, .05, .4]) {
      const normal = new Vector3(grade - 1, grade, 0).normalize()
      normal.z = tilt * (normal.y - normal.x)
      assert(Math.abs(normal.dot(new Vector3(tilt, -tilt, 1))) < 1e-7)
      assert(Math.abs(normal.dot(new Vector3(-grade, grade - 1, 0))) < 1e-7)
    }
  }
})

test('free water reflects at both interfaces without an opaque outline at grazing angles', () => {
  assert.match(shader, /float fres=waterFresnel\(cosine,ct\);/)
  assert.match(shader, /if\(!attached\)fres=2\.\*fres\/\(1\.\+fres\);/)
  assert.match(shader, /fres\*=masking;/)
  assert.match(shader, /if\(lit>0\.\)\{[\s\S]*?glint=lit\*masking\*/)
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
  assert.match(shader, /float opaqueDepth=textureLod\(depth,gl_FragCoord\.xy\/size,0\.\)\.r;/)
  assert.match(shader, /gl_FragCoord\.z<=opaqueDepth/)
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
