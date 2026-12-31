// Loopback-only GPU probe of the *compiled* sea transmission block.
// This deliberately does not start an island, compare screenshots, or
// claim whole-pass timing. Use the real scenes for final integration QA.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { registerHooks } from 'node:module'
import { translate } from 'naga-wasm'
import { compile } from './gpu-shaders.mjs'
import { launchGpu } from './browser.mjs'

// Export the actual material sources for this offline check only.
const hook = registerHooks({
  load(url, context, next) {
    const result = next(url, context)
    if (url !== new URL('../src/water.js', import.meta.url).href) return result
    return { ...result, source: result.source.toString() + '\nexport {waveVert,waveFrag};\n' }
  },
})
const { waveVert, waveFrag } = await import('../src/water.js')
hook.deregister()

// Reconstruct only the two changed expressions in the preceding shader,
// keeping every other material input, define and compiler flag intact.
const candidate = ` float path=-min(optical,45.);
 vec3 trans=vec3(0.);
 if(upstream<1.)trans=exp(path*mix(vec3(.96,.479,.441),vec3(.72,.215,.167),fresh));
 if(upstream>0.)trans=mix(trans,exp(path*vec3(.285,.087,.058)),upstream);`
const previous = ` vec3 trans=exp(-min(optical,45.)*mix(vec3(.96,.479,.441),vec3(.72,.215,.167),fresh));
 trans=mix(trans,exp(-min(optical,45.)*vec3(.285,.087,.058)),upstream);`
assert(waveFrag.includes(candidate), 'Transmission source changed; review both optics paths')
const baseline = waveFrag.replace(candidate, previous)

// Carry the expressions straight from the island compiler. In particular,
// do not reimplement exp, mix, freshwater weights, or color encoding in
// this test (doing so could hide a divergence introduced by translation).
function extract(code, changed) {
  const match = (pattern) => {
    const found = code.match(pattern)
    assert(found, 'Generated shader changed: ' + pattern)
    return found
  }
  const blend = match(/(    let _e\d+ = (channel_\d+);\n    let _e\d+ = (p_\d+)\[1u\];\n    upstream = [^\n]+;)/)
  const fresh = match(/(    let _e\d+ = channel_\d+;\n    let _e\d+ = p_\d+\[1u\];\n    headwater = [^\n]+;\n    let _e\d+ = headwater;\n    let _e\d+ = channel_\d+;\n    let _e\d+ = stream\[2u\];\n    (fresh_\d+) = max[^\n]+;)/)
  const start = match(changed
    ? /    let _e\d+ = optical;\n    (path_\d+) = -\(min[^\n]+;/
    : /    let _e\d+ = optical;\n    let _e\d+ = fresh_\d+;\n    trans = exp[^\n]+;/)
  const water = match(/    (water_\d+) = \(\([^\n]+ \+ \([^\n]+vec3\(1f\) - [^\n]+;/)
  const block = code.slice(start.index, water.index + water[0].length)
  assert(start.index < water.index && block.includes('trans = exp(') && block.includes('trans = mix('))
  const names = Object.fromEntries(['waterDepth', 'air', 'vis'].map((name) => {
    const declaration = block.match(new RegExp('let _e\\d+ = (' + name + '_\\d+);'))
    assert(declaration, 'Expected color input: ' + name)
    return [name, declaration[1]]
  }))
  const encoding = match(/fn (storeLight_\w+)\(c: ptr<function, vec3<f32>>\)[\s\S]+?\n\}\n/)[0]
  const finish = match(/fn (finishWater_\w+)\(water_\d+: ptr<function, vec3<f32>>, here: ptr<function, f32>\)[\s\S]+?\n\}\n/)
  return {
    code: `
@group(0) @binding(0) var<storage,read> rows:array<vec4f>;
var<private> horizon:vec3f;
${encoding}${finish[0]}
@vertex fn vert(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
  let corners=array<vec2f,3>(vec2f(-1.,-1.),vec2f(3.,-1.),vec2f(-1.,3.));
  return vec4f(corners[i],0.,1.);
}
struct Result {
  @location(0) bits:vec4u,
  @location(1) color:vec4f,
}
@fragment fn frag(@builtin(position) pixel:vec4f)->Result {
  let at=(u32(pixel.y)*128u+u32(pixel.x))*4u;
  let a=rows[at]; let b=rows[at+1u]; let c=rows[at+2u]; let d=rows[at+3u];
  let ${blend[2]}=a.x; let ${blend[3]}=vec2f(0.,a.y);
  let stream=vec4f(0.,0.,a.z,0.);
  var upstream:f32; var headwater:f32; var ${fresh[2]}:f32;
${blend[1]}
${fresh[1]}
  let optical=a.w; let ${names.waterDepth}=b.x;
  let ${names.air}=b.y; let skyShare=b.z; let ${names.vis}=b.w;
  let warm=c.x; let bottom=c.yzw; horizon=d.yzw;
  var trans:vec3f; var lagoon:vec3f; var ${water[1]}:vec3f;
  ${changed ? 'var ' + start[1] + ':f32;' : ''}
${block}
  var here=d.x;
  let color=${finish[1]}(&${water[1]},&here);
  return Result(bitcast<vec4u>(vec4f(trans,upstream)),color);
}
`,
    block,
  }
}

// The channel/stream samples and bed optical path are fixtures. The
// exact blend above uses the actual shader's 16.4/17.5 m switch and its
// freshwater tracer weights. Wet-lip optical depths and the adjacent
// z samples deliberately straddle both endpoints in the same quad.
const rows = []
const coords = [-20,-.02,0,1.849999,1.85,1.850001,3.65,5.479999,5.48,
  16.399998,16.4,16.400002,16.41,16.61,16.95,17.3,17.499998,17.5,17.500002,25]
const optics = [0,2**-24,.00049,.0005,.001,.008,.012,.025,.13,.38,1.39,4.7,45,60]
const weather = [
  [0,.68,.09,.35,.22,.05,.3,.72,4,.23,.38,.55],
  [1,1,.81,.6,.37,.29,.2,.9,2,.41,.64,.76],
  [.75,.3,.26,.14,.28,.19,.08,.8,23,.9,.39,.16],
  [.12,.28,.02,.024,.12,.07,.04,.74,45,.08,.11,.22],
]
for (const depth of optics) for (const stream of [0,.23,.71,1])
  for (const channel of [0,2**-24,.15,.48,.85,1])
    for (const [warm,air,vis,r,g,b,water,sky,here,hr,hg,hb] of weather)
    for (const z of coords) {
      // Above 17.5 m the chart reports zero or one, not a blend.
      if (z>=17.5 && channel!==0 && channel!==1) continue
      rows.push(channel,z,stream,depth,Math.max(depth,water*.001),air,sky,vis,
        warm,r,g,b,here,hr,hg,hb)
    }
const cases = rows.length/16
const width = 128, height = Math.ceil(cases/width)
while (rows.length < width*height*16) rows.push(...rows.slice(0,16))
const programs = []
for (const defines of [{},{ SEPARATE_SEA:1 },{ MOBILE:1 },{ SEPARATE_SEA:1,MOBILE:1 }]) {
  const old = compile({ defines,vert:waveVert,frag:baseline })
  const next = compile({ defines,vert:waveVert,frag:waveFrag })
  for (const key of ['vertex','slots','attributes','uniforms','textures'])
    assert.deepEqual(next[key], old[key], 'Optics must not change shader layout: ' + key)
  const original = extract(old.fragment,false), candidate = extract(next.fragment,true)
  for (const source of [original.block,candidate.block])
    assert(!/texture|dpdx|dpdy|fwidth/.test(source), 'No derivatives or textures allowed in optics branch')
  // A machine without Chromium can still validate each extracted stage
  // independently using WGPU's shader compiler. This is not a GPU test.
  for (const source of [original.code,candidate.code])
    assert.equal(translate({ from:'wgsl',source,to:'spirv' })[0],0x07230203)
  programs.push({ label: Object.keys(defines).join('+') || 'default',
    old:original.code,next:candidate.code })
}
if (process.argv.includes('--compile-only')) {
  console.log('Validated ' + programs.length*2 + ' WGSL probes for ' + cases + ' fixture pixels; GPU comparison not run.')
  process.exit(0)
}

// Use the project's headless WebGPU launcher, and a new isolated loopback
// page. Neither a signed-in browser nor a live Cove deployment is touched.
const server = createServer((_,res) => res.end('<!doctype html><title>Sea optics verification</title>'))
await new Promise((resolve,reject) => server.once('error',reject).listen(0,'127.0.0.1',resolve))
let browser
try {
  browser = await launchGpu()
  const page = await browser.newPage()
  await page.goto('http://127.0.0.1:' + server.address().port + '/?verify')
  const result = await page.evaluate(async ({ programs,rows,cases,width,height }) => {
    const adapter = await navigator.gpu?.requestAdapter()
    if (!adapter) throw Error('WebGPU adapter unavailable')
    const device = await adapter.requestDevice()
    const B = GPUBufferUsage, T = GPUTextureUsage
    const res = []
    const data = new Float32Array(rows)
    const input = device.createBuffer({ size:data.byteLength,usage:B.COPY_DST|B.STORAGE })
    device.queue.writeBuffer(input,0,data)
    async function render(code) {
      device.pushErrorScope('validation')
      const module = device.createShaderModule({ code })
      const report = await module.getCompilationInfo()
      const errors = report.messages.filter(m=>m.type==='error')
      if (errors.length) throw Error(errors.map(m=>m.message).join('\n'))
      const formats = ['rgba32uint','rgba8unorm']
      const pipeline = await device.createRenderPipelineAsync({
        layout:'auto',vertex:{ module,entryPoint:'vert' },
        fragment:{ module,entryPoint:'frag',targets:formats.map(format=>({ format })) },
        primitive:{ topology:'triangle-list' },
      })
      const textures = formats.map(format=>device.createTexture({
        size:[width,height],format,usage:T.RENDER_ATTACHMENT|T.COPY_SRC,
      }))
      const buffers = [16,4].map(n=>device.createBuffer({
        size:width*height*n,usage:B.COPY_DST|B.MAP_READ,
      }))
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginRenderPass({
        colorAttachments:textures.map(texture=>({ view:texture.createView(),
          loadOp:'clear',storeOp:'store',clearValue:{ r:0,g:0,b:0,a:0 } })),
      })
      pass.setPipeline(pipeline)
      pass.setBindGroup(0,device.createBindGroup({
        layout:pipeline.getBindGroupLayout(0),entries:[{ binding:0,resource:{ buffer:input } }],
      }))
      pass.draw(3)
      pass.end()
      for (let i=0;i<2;i++) encoder.copyTextureToBuffer({ texture:textures[i] },{
        buffer:buffers[i],bytesPerRow:width*(i===0?16:4),
      },[width,height])
      device.queue.submit([encoder.finish()])
      await Promise.all(buffers.map(b=>b.mapAsync(GPUMapMode.READ)))
      const error = await device.popErrorScope()
      if (error) throw error
      const bits = new Uint32Array(buffers[0].getMappedRange().slice(0,cases*16))
      const color = new Uint8Array(buffers[1].getMappedRange().slice(0,cases*4))
      buffers.forEach(b=>{b.unmap();b.destroy()})
      textures.forEach(t=>t.destroy())
      return { bits,color }
    }
    try {
      for (const program of programs) {
        const old = await render(program.old), next = await render(program.next)
        let bitDiff=0,colorDiff=0,maxColorDelta=0,first=null,sea=0,creek=0,mixed=0
        const f = new Float32Array(next.bits.buffer)
        for (let i=0;i<cases;i++) {
          const u=f[i*4+3]
          if (u===0) sea++; else if (u===1) creek++; else mixed++
          for (let k=0;k<4;k++) {
            const at=i*4+k
            bitDiff+=Number(old.bits[at]!==next.bits[at])
            colorDiff+=Number(old.color[at]!==next.color[at])
            maxColorDelta=Math.max(maxColorDelta,Math.abs(old.color[at]-next.color[at]))
            if (!first && (old.bits[at]!==next.bits[at] || old.color[at]!==next.color[at]))
              first={ i,k,old:old.bits[at],new:next.bits[at],oldByte:old.color[at],newByte:next.color[at],
                input:Array.from(data.subarray(i*16,i*16+16)) }
          }
        }
        res.push({ layout:program.label,cases,sea,creek,mixed,bitDiff,colorDiff,maxColorDelta,first })
      }
      return { adapter:adapter.info?.description||adapter.info?.device||'unknown',res }
    } finally { device.destroy() }
  },{ programs,rows,cases,width,height })
  console.log(JSON.stringify(result,null,2))
  for (const variant of result.res) {
    assert(variant.sea>0 && variant.creek>0 && variant.mixed>0)
    assert.equal(variant.bitDiff,0,variant.layout+' optical bits')
    assert.equal(variant.colorDiff,0,variant.layout+' RGBA8 bytes')
  }
} finally {
  await browser?.close()
  await new Promise(resolve=>server.close(resolve))
}
