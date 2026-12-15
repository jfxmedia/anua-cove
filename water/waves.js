import * as T from 'three'
import { change } from './shading.js'

// A periodic 4 m patch of short wind waves. Generate both kernels from
// the same integer wave vectors. Phase speeds use the gravity-capillary
// dispersion relation for deep water. The island renderer stays WebGL 2.
const size = 128
const spectrum = [
  [5, 4, 0.011],
  [2, 9, 0.014],
  [-3, 11, 0.012],
  [9, 8, 0.009],
  [7, 16, 0.01],
  [13, 15, 0.007],
  [-9, 18, 0.008],
  [4, 23, 0.006],
  [-2, 29, 0.005],
  [19, 24, 0.004],
  [8, 37, 0.003],
]
function waves(wgsl) {
  return spectrum
    .map(([x, z, a], i) => {
      const n = Math.hypot(x, z),
        k = (2 * Math.PI * n) / 4
      const omega = Math.sqrt(9.81 * k + 0.000074 * k ** 3)
      const vec = (x, y) => (wgsl ? 'vec2f' : 'vec2') + '(' + x.toFixed(8) + ',' + y.toFixed(8) + ')'
      return (
        'slope += ' +
        vec((x * a) / n, (z * a) / n) +
        ' * cos(dot(p, ' +
        vec(x * 2 * Math.PI, z * 2 * Math.PI) +
        ') - ' +
        omega.toFixed(7) +
        ' * t + ' +
        (i * 2.395).toFixed(4) +
        ');'
      )
    })
    .join('\n')
}

async function compute(lost) {
  const adapter = await navigator.gpu?.requestAdapter()
  if (!adapter) throw new Error('WebGPU adapter unavailable')
  const device = await adapter.requestDevice()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('webgpu')
  try {
    device.pushErrorScope('validation')
    ctx.configure({
      device,
      format: 'rgba8unorm',
      alphaMode: 'opaque',
      usage:
        GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    })
    const module = device.createShaderModule({
      code: `
      @group(0) @binding(0) var outMap: texture_storage_2d<rgba8unorm,write>;
      @group(0) @binding(1) var<uniform> t: f32;
      @compute @workgroup_size(8,8)
      fn main(@builtin(global_invocation_id) xy:vec3u) {
        let p=(vec2f(xy.xy)+0.5)/${size}.0;
        var slope=vec2f(0.0);
        ${waves(true)}
        textureStore(outMap,xy.xy,vec4f(slope*6.0+0.5,0.0,1.0));
      }`,
    })
    const pipeline = await device.createComputePipelineAsync({
      layout: 'auto',
      compute: { module, entryPoint: 'main' },
    })
    const uniform = device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
    const seconds = new Float32Array(1)
    function render(time) {
      seconds[0] = time
      device.queue.writeBuffer(uniform, 0, seconds)
      const group = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: ctx.getCurrentTexture().createView() },
          { binding: 1, resource: { buffer: uniform } },
        ],
      })
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginComputePass()
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, group)
      pass.dispatchWorkgroups(size / 8, size / 8)
      pass.end()
      device.queue.submit([encoder.finish()])
    }
    render(0)
    const error = await device.popErrorScope()
    if (error) throw error
    const texture = new T.CanvasTexture(canvas)
    texture.flipY = false
    texture.generateMipmaps = false
    texture.minFilter = T.LinearFilter
    texture.wrapS = texture.wrapT = T.RepeatWrapping
    const gpu = {
      texture,
      update(time) {
        render(time)
        texture.needsUpdate = true
      },
      dispose() {
        texture.dispose()
        ctx.unconfigure()
        device.destroy()
      },
    }
    device.lost.then(() => lost(gpu))
    device.onuncapturederror = () => lost(gpu)
    return gpu
  } catch (error) {
    device.destroy()
    throw error
  }
}

export function windWaves(renderer, enabled) {
  const rt = new T.WebGLRenderTarget(size, size, {
    depthBuffer: false,
    wrapS: T.RepeatWrapping,
    wrapT: T.RepeatWrapping,
  })
  const clock = { value: 0 },
    map = { value: rt.texture }
  const material = new T.ShaderMaterial({
    uniforms: { t: clock },
    depthTest: false,
    depthWrite: false,
    vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `uniform float t;
      void main(){
        vec2 p=gl_FragCoord.xy/${size}.0;
        vec2 slope=vec2(0.);
        ${waves(false)}
        gl_FragColor=vec4(slope*6.+.5,0.,1.);
      }`,
  })
  const mesh = new T.Mesh(new T.PlaneGeometry(2, 2), material),
    camera = new T.Camera()
  mesh.frustumCulled = false
  let gpu = renderer.wind?.(size, waves(true)) ?? null,
    last = -1,
    count = 0,
    disposed = false
  if (gpu) map.value = gpu.texture
  function fallback() {
    const old = gpu
    gpu = null
    map.value = rt.texture
    old?.dispose()
    last = -1
  }
  return {
    install(normals) {
      // Fold the result into the existing resolved displacement map.
      // This extra sampler belongs only to the gradient pass.
      Object.assign(normals.uniforms, { windMap: map, studyOn: enabled })
      normals.fragmentShader =
        'uniform sampler2D windMap; uniform bool studyOn; uniform vec2 rippleOrigin;\n' +
        change(
          normals.fragmentShader,
          'float focus=max(',
          `
          if(studyOn && !nearField){
            vec2 patchPoint = rippleOrigin + gl_FragCoord.xy/density;
            vec2 capillary=(textureLod(windMap,patchPoint*.25,0.).rg-.5)/6.;
            // Wind dies away under the canopy.
            slope+=capillary*(1.-.91*smoothstep(-1.,5.,patchPoint.y));
          }
          float focus=max(`,
        )
    },
    native: !!renderer.isAnuaGPU,
    async useGPU(onLost) {
      if (renderer.isAnuaGPU) return
      if (gpu) {
        fallback()
        return
      }
      const next = await compute((device) => {
        if (device === gpu) {
          fallback()
          onLost()
        }
      })
      if (disposed) {
        next.dispose()
        return
      }
      gpu = next
      map.value = gpu.texture
      last = -1
    },
    update(time) {
      if (!enabled.value) return
      const frame = Math.floor(time * 30)
      if (frame === last) return
      last = frame
      if (gpu) {
        gpu.update(frame / 30)
        count++
        return
      }
      const target = renderer.getRenderTarget()
      clock.value = frame / 30
      renderer.setRenderTarget(rt)
      renderer.render(mesh, camera)
      renderer.setRenderTarget(target)
    },
    get backend() {
      return gpu ? 'WebGPU' : 'WebGL 2'
    },
    get dispatches() {
      return count
    },
    dispose() {
      disposed = true
      fallback()
      rt.dispose()
      material.dispose()
      mesh.geometry.dispose()
    },
  }
}
