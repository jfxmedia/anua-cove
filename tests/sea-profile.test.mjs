import assert from 'node:assert/strict'
import test from 'node:test'
import { readSeaProfile, seaProfileDefines, seaProfileVariants } from '../src/sea-profile.js'
import { seaDefines } from '../src/material-arrays.js'
import { refractionGLSL } from '../src/refraction.js'
import { readFileSync } from 'node:fs'
import { shaderKey } from '../gpu/layout.js'
import { summarize, walkProfile, walkSummary, walkTotals } from '../src/telemetry.js'
import { privateReport } from '../src/walk-report.js'

const params = (q) => new URLSearchParams(q)
const modes = ['full','foam-tail','foam-caps','bed-light','gradient']
test('sea diagnostic is explicitly allowlisted in verify-only handheld sessions', () => {
  for (const mode of modes) {
    const query = params('verify&seaProfile=' + mode)
    assert.equal(readSeaProfile(query, true, false), mode)
    assert.equal(readSeaProfile(query, false, false), null)
    assert.equal(readSeaProfile(query, true, true), null)
    assert.equal(readSeaProfile(params('seaProfile=' + mode), true, false), null)
  }
  assert.equal(readSeaProfile(params('verify&seaProfile=unknown'), true, false), null)
  assert.equal(readSeaProfile(params('verify'), true, false), null)
  assert.deepEqual(seaProfileDefines(null), {})
  assert.deepEqual(seaProfileDefines('full'), {})
})
test('every immutable diagnostic profile matches catalogue keys for both texture layouts', () => {
  const mesh = { material:{vertexShader:'vertex', fragmentShader:'fragment'} }
  const keys = seaProfileVariants({}).map(variant => shaderKey(mesh,variant))
  assert.equal(keys.length,8)
  assert.equal(new Set(keys).size,8)
  const originals = []
  for(const expanded of [false,true]) {
    const textures = expanded ? {foamMap:{}} : {}
    const normal = seaDefines(textures)
    originals.push(shaderKey(mesh,normal))
    for(const mode of modes.slice(1)) {
      const runtime = { ...normal, ...seaProfileDefines(mode) }
      assert(keys.includes(shaderKey(mesh,runtime)), 'catalogue key differs from runtime')
    }
  }
  assert(originals.every(key=>!keys.includes(key)))
})
test('diagnostic name appears only in local report, including full control mode', () => {
  const frames = [16,33]
  const work = frames.map((_,i) => ({at:i,callbackMs:4,effectsMs:2,shoreMs:1,draws:9,triangles:100,gpu:{sea:8,exposure:1}}))
  const run = {
    version:'v0.178', driver:'Test GPU', renderer:'WebGPU', resolution:'800 × 600',
    view:'First person', shoreImplementation:'WebAssembly', gpuTimerAvailable:true,
    renderPercent:67, samples:0, outputResolution:'1200 × 900', quality:'High',lighting:'Advanced',
    seconds:40, ...summarize(frames), sections:walkProfile(frames,work), totals:walkTotals(frames,work),
  }
  const normal = privateReport(run)
  assert.doesNotMatch(walkSummary(run),/Sea diagnostic/)
  for (const mode of modes) {
    const diag={...run,seaProfile:mode}
    assert(walkSummary(diag).includes('Sea diagnostic ' + mode))
    assert.deepEqual(privateReport(diag),normal)
  }
})


test('bed-light ablation uses the same undisplaced bed pixel as the full shader', () => {
  const source = readFileSync(new URL('../src/water.js', import.meta.url), 'utf8')
  assert.match(source, /#ifdef SEA_PROFILE_BED_LIGHT\s+if\(haze<1\.\)bottom=mix\(rawBedLight\(pixelCoord\),bottom,haze\);/)
  assert.match(refractionGLSL, /#ifdef SEA_PROFILE_BED_LIGHT[\s\S]*?vec3 rawBedLight\(ivec2 pixel\)\{\s+return readLight\(texelFetch\(under,pixel,0\)\.rgb\);\s+\}/)
})
