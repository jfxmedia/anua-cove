// Run against the loopback server. Optional first argument is a JSON array
// of { colors: [c00,c10,c01,c11], frac, scale, ids, expected } in encoded RGB.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { spatialWGSL } from '../gpu/spatial.js'
import { launchGpu } from './browser.mjs'

const tolerance = 2e-5
const cases = []
const glints = []
function add(colors, [x, y], scale, ids, expected, control) {
  const base = cases.length
  function variant(order, frac) {
    cases.push({ colors: order.map(i => colors[i]), ids: order.map(i => ids[i]), frac, scale, expected, base, control })
  }
  variant([0, 1, 2, 3], [x, y])
  variant([1, 0, 3, 2], [1-x, y])
  variant([2, 3, 0, 1], [x, 1-y])
  variant([0, 2, 1, 3], [y, x])
  return base
}
const water = [.07, .29, .38], crest = [1, .97, .93]
const highlight = [crest, water, water, water]
for (const scale of [.5, 2/3, .75, .89]) {
  glints.push([[.125, .1875], [.875, .8125]].map(frac => add(highlight, frac, scale, [8, 6, 6, 6])))
  for (const colors of [Array(4).fill(water), highlight, [water, crest, crest, water],
    [water, [.12, .24, .05], [.74, .59, .33], [.18, .63, .55]]]) {
    for (const frac of [[0, 0], [.12, .37], [.49, .51], [.68, .81]]) {
      const control = add(colors, frac, scale, [1, 1, 1, 1])
      for (const tag of [4, 5, 6, 7, 8]) add(colors, frac, scale, Array(4).fill(tag), null, control)
      add(colors, frac, scale, [8, 4, 5, 6])
    }
  }
}
const references = process.argv[2] ? JSON.parse(await readFile(process.argv[2], 'utf8')) : []
if (process.argv[2]) assert(references.length, 'Expected at least one reference')
for (const { colors, frac, scale, ids, expected } of references) {
  assert(expected.length === 3 && expected.every(Number.isFinite))
  add(colors, frac, scale, ids, expected)
}

const code = spatialWGSL + `
@group(0) @binding(0) var<storage,read> inputs:array<vec4f>;
@group(0) @binding(1) var<storage,read_write> results:array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid:vec3u){
  if(gid.x>=arrayLength(&results)){return;}
  let k=5u*gid.x;
  let a=inputs[k]; let b=inputs[k+1u]; let c=inputs[k+2u]; let d=inputs[k+3u];
  let p=inputs[k+4u];
  let ids=vec4u(vec4f(a.w,b.w,c.w,d.w));
  results[gid.x]=vec4f(neuralSpatial(a.rgb,b.rgb,c.rgb,d.rgb,p.xy,p.z,ids),1.);
}`
const rows = cases.flatMap(({ colors, ids, frac, scale }) =>
  [...colors.flatMap((c, i) => [...c, ids[i]]), ...frac, scale, 0])
assert(rows.length === 20*cases.length && rows.every(Number.isFinite))
const origin = 'http://127.0.0.1:' + (process.env.PORT || 3000)
assert.equal(new URL(origin).hostname, '127.0.0.1')
const browser = await launchGpu()
try {
  const page = await browser.newPage()
  await page.goto(origin + '/credits.txt')
  const result = await page.evaluate(async ({ code, rows }) => {
    const device = await (await navigator.gpu.requestAdapter()).requestDevice()
    device.pushErrorScope('validation')
    const pipeline = await device.createComputePipelineAsync({
      layout: 'auto', compute: { module: device.createShaderModule({ code }) },
    })
    const count = rows.length / 20, bytes = count * 16, B = GPUBufferUsage
    const input = device.createBuffer({ size: rows.length * 4, usage: B.STORAGE | B.COPY_DST })
    const output = device.createBuffer({ size: bytes, usage: B.STORAGE | B.COPY_SRC })
    const read = device.createBuffer({ size: 2*bytes, usage: B.MAP_READ | B.COPY_DST })
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [input, output].map((buffer, binding) => ({ binding, resource: { buffer } })),
    })
    device.queue.writeBuffer(input, 0, new Float32Array(rows))
    const cmd = device.createCommandEncoder()
    for (let run = 0; run < 2; run++) {
      const pass = cmd.beginComputePass()
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, group)
      pass.dispatchWorkgroups(Math.ceil(count/64))
      pass.end()
      cmd.copyBufferToBuffer(output, 0, read, run*bytes, bytes)
    }
    device.queue.submit([cmd.finish()])
    const error = await device.popErrorScope()
    if (error) throw Error(error.message)
    await read.mapAsync(GPUMapMode.READ)
    const values = Array.from(new Float32Array(read.getMappedRange()))
    read.unmap()
    device.destroy()
    return values
  }, { code, rows })

  let tagDelta = 0, symmetryError = 0, referenceError = 0
  for (const [i, { colors, base, control, expected }] of cases.entries()) {
    assert.equal(result[4*i+3], 1, 'Missing output ' + i)
    for (let j = 0; j < 3; j++) {
      const value = result[4*i+j], taps = colors.map(c => c[j])
      assert(value >= Math.min(...taps)-tolerance && value <= Math.max(...taps)+tolerance, 'Channel bounds ' + i)
      assert.equal(result[4*(i+cases.length)+j], value, 'Repeatability ' + i)
      const difference = k => Math.abs(value - result[4*k+j])
      symmetryError = Math.max(symmetryError, difference(base))
      if (expected) referenceError = Math.max(referenceError, Math.abs(value - expected[j]))
      if (control !== undefined && base === i) tagDelta = Math.max(tagDelta, difference(control))
    }
  }
  for (const [near, far] of glints) assert(result[4*near] > result[4*far] + tolerance, 'Lost thin highlight')
  console.log('Spatial kernel', { cases: cases.length, references: references.length, symmetryError, referenceError, tagDelta })
  assert(symmetryError <= tolerance && referenceError <= tolerance)
  assert(tagDelta > tolerance, 'Surface classes had no effect')
} finally {
  await browser.close()
}
