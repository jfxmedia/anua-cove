// Called only from the loopback WebGPU verifier. Check the exact checkpoint
// against the trainer before testing it on a moving, held-out sequence.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { collectHistory } from './collect-history.mjs'
import { neuralShader } from './neural-history.mjs'
import { predict } from './train-history.mjs'

export async function checkNeuralHistory(page) {
  const url = new URL(page.url())
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.searchParams.has('verify'))
    throw Error('Offline verification page required')
  const { HISTORY_MODEL, HISTORY_COMPARE, HISTORY_DATA, WATER_HISTORY_DATA } = process.env
  if (!HISTORY_DATA && !WATER_HISTORY_DATA) throw Error('Choose an output for held-out scores')
  const model = JSON.parse(await readFile(HISTORY_MODEL, 'utf8'))
  const comparison = HISTORY_COMPARE ? JSON.parse(await readFile(HISTORY_COMPARE, 'utf8')) : null
  await verifyPrediction(page, model)
  if (comparison) await verifyPrediction(page, comparison)
  if (HISTORY_DATA) await collectHistory(page, HISTORY_DATA, false, process.env, model, comparison)
  if (WATER_HISTORY_DATA) await collectHistory(page, WATER_HISTORY_DATA, true, process.env, model, comparison)
}

async function verifyPrediction(page, model) {
  const code = neuralShader(model) + `
@group(0) @binding(0) var<storage,read> rows:array<vec4f>;
@group(0) @binding(1) var<storage,read_write> predictions:array<f32>;
@compute @workgroup_size(1)
fn main(@builtin(global_invocation_id) id:vec3u) {
  let k=id.x*4u;
  let a=rows[k];
  let b=rows[k+1u];
  let m=rows[k+2u];
  let n=rows[k+3u];
  predictions[id.x]=neuralWeight(m.y,m.z,m.w,n.x,n.y,n.w,u32(n.z),a.rgb,vec3f(a.w,b.xy));
}`
  const rows = []
  for (const tag of [0,1,2,3,4,5,6,7,8]) for (const w of [0,.06,.53,.81,1]) {
    rows.push([.12,.25,.3,.27,.21,.42,0,0,0,w,.024,1.5,.4,.5,tag,.88])
    rows.push([.86,.7,.63,.52,.4,.61,0,0,0,w,.09,23,.07,.85,tag,1])
    for (const travel of [0, .03125, .12, .25, .6])
      rows.push([.12,.25,.30,.12,.27,.30,0,0,0,w,.02,travel,.04,.67,tag,.97])
  }
  const predicted = await page.evaluate(async ({ code, rows }) => {
    const device = await (await navigator.gpu.requestAdapter()).requestDevice()
    const B = GPUBufferUsage
    const buffer = (size, usage) => device.createBuffer({ size, usage })
    try {
      const pipeline = await device.createComputePipelineAsync({
        layout: 'auto', compute: { module: device.createShaderModule({ code }) },
      })
      const bytes = rows.length * 4
      const input = buffer(bytes * 16, B.COPY_DST | B.STORAGE)
      const result = buffer(bytes, B.COPY_SRC | B.STORAGE)
      const read = buffer(bytes, B.COPY_DST | B.MAP_READ)
      device.queue.writeBuffer(input, 0, new Float32Array(rows.flat()))
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginComputePass()
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [input, result].map((buffer, binding) => ({ binding, resource: { buffer } })),
      }))
      pass.dispatchWorkgroups(rows.length)
      pass.end()
      encoder.copyBufferToBuffer(result, 0, read, 0, bytes)
      device.queue.submit([encoder.finish()])
      await read.mapAsync(GPUMapMode.READ)
      return Array.from(new Float32Array(read.getMappedRange()))
    } finally {
      device.destroy()
    }
  }, { code, rows })
  const error = Math.max(...rows.map((row, i) => Math.abs(predict(model, row) - predicted[i])))
  assert(error < .00002, 'GPU history prediction diverged by ' + error)
  console.log(model.version, 'GPU/CPU max error', error)
}
