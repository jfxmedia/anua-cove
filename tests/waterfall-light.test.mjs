import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { waterfall } from '../src/waterfall.js'
import { sheetAirGLSL } from '../src/cascade-froth.js'
import { cascadeFlow } from '../src/cascade.js'
import { compile } from '../tools/gpu-shaders.mjs'

const shader = waterfall(new Scene(), {}, cascadeFlow()).mesh.material.fragmentShader

test('the free sheet has a continuous moving chart with longer folds along the flow', () => {
  assert.match(shader, /vec2 st=vec2\(sheet\.z,-sheet\.w\*\(curtain\?2\.55:1\.35\)\)/)
  assert.match(shader, /chopAt\(st\*\(curtain\?vec2\(1\.28,\.59\):attached\?vec2\(1\.36,\.67\)/)
  assert.match(shader, /mat2\(1\.42,\.86,-\.86,1\.42\)\*st/)
  // Aeration uses the interpolated physical tracer; the chart only
  // modulates real pockets, never invents an opaque white stripe.
  assert.match(shader, /sheetAir\(mass,load\.z,thread,foamAmount\)/)
  assert.match(shader, /sheetAir\(sat\(load\.x\),load\.z,thread,foamAmount\)\.y\*smoothstep\(\.02,\.27,load\.x\)/)
})

test('aerated impact scatters more than a clear thin sheet, without clipping the white core', () => {
  assert.match(sheetAirGLSL, /float core=froth\*\(\.28\+\.72\*mass\)/)
  assert.match(sheetAirGLSL, /float tau=max\(0\.,amount\*core\*\(\.65\+1\.15\*pockets\+1\.60\*core\)\)/)
  assert.match(sheetAirGLSL, /float scatter=1\.-1\.\/\(1\.\+tau\*\(1\.\+\.5\*tau\)\)/)
  function scatter(mass, froth, pockets, amount) {
    const core = froth * (.28 + .72 * mass)
    const tau = Math.max(0, amount * core * (.65 + 1.15 * pockets + 1.6 * core))
    return 1 - 1 / (1 + tau * (1 + .5 * tau))
  }
  for (let i = 0; i <= 20; i++) {
    for (let j = 0; j <= 20; j++) {
      const mass = i / 20, pocket = j / 20
      assert.equal(scatter(mass, 0, pocket, 1), 0)
      assert.equal(scatter(mass, 1, pocket, 0), 0)
      let prev = 0
      for (let k = 1; k <= 20; k++) {
        const val = scatter(mass, k / 20, pocket, 1)
        assert(val > prev && val < 1)
        prev = val
      }
    }
  }
  assert(scatter(.1, .2, .4, 1) < .09)
  assert(scatter(.95, .95, .7, 1) > .85)
})

test('thin films transmit the underlying scene while thicker folds increase extinction', () => {
  assert.match(shader, /float tau=\(\.012\+mass\*\(\.067\+\.047\*ridge\)\)\/ct/)
  assert.match(shader, /float tau=\(\.008\+\.076\*load\.x\)\/ct/)
  assert.equal([...shader.matchAll(/density=tau\/\(1\.\+tau\)/g)].length, 2)
  const ct = c => Math.sqrt(1 - (1-c*c)/(1.333*1.333))
  for (const angle of [0, .25, .5, .75, 1]) {
    for (const ridge of [0, .5, 1]) {
      const extinction = mass => {
        const tau = (.012+mass*(.067+.047*ridge))/ct(angle)
        return tau/(1+tau)
      }
      assert(extinction(.1) < .04)
      assert(extinction(1) > extinction(.1))
      assert(extinction(1) < .17)
    }
  }
})

test('bank reflections use directional shelter, retain Fresnel and add no binding in either layout', () => {
  assert.match(shader, /float reflectedOpening=skyAccess\(shelter,ray\.xz\);/)
  assert.match(shader, /float canopy=smoothstep\(-\.65,\.40,ray\.y\);/)
  assert.match(shader, /vec3 bank=fill\*mix\(.*canopy\)\*\(\.68\+\.32\*reflectedOpening\);/)
  assert.match(shader, /float window=reflectedOpening\*smoothstep\(\.0,\.46,ray\.y\);/)
  assert.match(shader, /float fres=waterFresnel\(cosine,ct\);/)
  assert.match(shader, /if\(!attached\)fres=2\.\*fres\/\(1\.\+fres\);/)
  for (const params of [{}, {foamMap: {}}]) {
    const { material: { defines, vertexShader:vert, fragmentShader:frag } } = waterfall(new Scene(), params, cascadeFlow()).mesh
    const { textures, fragment, attributes } = compile({defines,vert,frag})
    const maps = params.foamMap ? ['foamMap','chopMap'] : ['seaMaps']
    assert.deepEqual(textures.map(t => t.name),
      ['islandSky','twilightMap','shadowTex','movingTex','skyMap','grit',...maps,'depth'])
    assert(!attributes.includes('uv'))
    assert.match(fragment,/textureSampleLevel/)
  }
})
