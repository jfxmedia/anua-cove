import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene, Vector3 } from 'three'
import { smooth } from '../src/coast.js'
import { stoneEntry } from '../src/stone-entry.js'
import { compile } from '../tools/gpu-shaders.mjs'

test('stone tears steer only the sun reflection using the original coverage and textures', () => {
  for (const uniforms of [{}, { foamMap: {} }]) {
    const { material } = stoneEntry(new Scene(), uniforms, {}).mesh
    const { defines, vertexShader: vert, fragmentShader: frag } = material
    assert.match(frag, /vec2 dh=vec2\(dFdx\(holes\),dFdy\(holes\)\)[\s\S]*if\(!visible\)discard;/)
    assert.match(frag, /vec3 slope=cross\(dy\*dh.x-dx\*dh.y,n\)/)
    assert.match(frag, /reflect\(-eye,normalize\(n-curl\*slope\)\)/)
    assert.match(frag, /float alpha=aeration\.x\*mix\(1\.,holes,torn\);/)
    assert.match(frag, /float fres=pow\(1\.-clamp\(abs\(dot\(n,eye\)\)/)
    const { textures } = compile({ defines, vert, frag })
    const maps = uniforms.foamMap ? ['foamMap', 'chopMap'] : ['seaMaps']
    assert.deepEqual(textures.map(t => t.name), ['shadowTex', 'movingTex', ...maps, 'depth'])
  }
})

test('the rim turns with a folding sheet and vanishes on unresolved or unbroken film', () => {
  const dx = new Vector3(.001, 0, 0), dy = new Vector3(.0004, .002, 0)
  const axis = new Vector3(1, 0, 0)
  function bend(x, y, gx, gy, wet, torn = 1) {
    const area = x.clone().cross(y)
    const n = area.clone().normalize()
    const slope = y.clone().multiplyScalar(gx).addScaledVector(x, -gy).cross(n)
    const resolved = 1 - smooth(.0625, .25, gx * gx + gy * gy)
    const curl = .64 * torn * wet * (1 - wet) * resolved * n.z
    return slope.multiplyScalar(-curl / Math.sqrt(Math.max(1e-20, slope.lengthSq() + 90000 * area.lengthSq())))
  }
  // The aperture opens toward -X. As the film turns edge-on the
  // camera sees the opposite side and the signed slope should reverse.
  for (let i = 0; i <= 180; i++) {
    const y = dy.clone().applyAxisAngle(axis, i * Math.PI / 180)
    const tilt = bend(dx, y, .2, .08, .5)
    assert(tilt.length() <= .16)
    if (i === 90) assert(tilt.length() < 1e-12)
    else assert(i < 90 ? tilt.x < 0 : tilt.x > 0)
    assert(Math.abs(tilt.y) + Math.abs(tilt.z) < 1e-12)
    assert(tilt.clone().add(bend(y, dx, .08, .2, .5)).length() < 1e-12)
  }
  for (const args of [[0, 0, .5], [.3, .4, .5], [.2, 0, .5, 0], [.2, 0, 0], [.2, 0, 1]])
    assert.equal(bend(dx, dy, ...args).length(), 0)
})
