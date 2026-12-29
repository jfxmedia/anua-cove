// Experimental inputs, not a temporal upscaler or frame generator. Only the
// explicit one-sample touch verification route allocates the field. It is not
// fed to the camera-only history blend. No GPU readback in the frame loop.
import { Matrix4, Vector3, Quaternion } from 'three'

// Unknown is reactive by default: wind-deforming foliage, skinned traveler,
// alpha cutouts, streamed detail, rope, spray, and every unclassified material.
// The two moving rigid objects use *their own* transforms, not camera velocity.
export function motionTag(mesh, hull, stone) {
  if (mesh === hull) return 2
  if (mesh === stone) return 3
  const m = mesh.material,
    d = m.defines || {}
  if (
    !m.depthWrite ||
    !m.depthTest ||
    !m.colorWrite ||
    m.transparent ||
    mesh.isSkinnedMesh ||
    mesh.userData.moving ||
    d.FOLIAGE ||
    d.SWARD ||
    d.RANGE_FADE ||
    d.FLOOR_PATCH
  )
    return 0
  return d.GROUND || d.STONE ? 1 : 0
}

// Returns previous clip position from today's world point. The per-pixel
// difference is unjittered, in render UVs (previous minus current).
export function rigidReprojection(out, previousVP, previousModel, currentModel) {
  return out.copy(currentModel).invert().premultiply(previousModel).premultiply(previousVP)
}

export const motionWGSL = `
struct Frame {
  invVP: mat4x4f, oldVP: mat4x4f, oldHull: mat4x4f, oldStone: mat4x4f,
  // OpenGL camera near/far; valid previous frame; valid previous stone.
  policy: vec4f,
}
@group(0) @binding(0) var<uniform> f: Frame;
@group(0) @binding(1) var sceneDepth: texture_depth_2d;
@group(0) @binding(2) var tags: texture_2d<u32>;
@group(0) @binding(3) var composite: texture_2d<f32>;
@group(0) @binding(4) var lastField: texture_2d<f32>;
@group(0) @binding(5) var field: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let dim=textureDimensions(field);
  if(any(gid.xy>=dim)){ return; }
  let at=vec2i(gid.xy);
  let tag=textureLoad(tags,at,0).x;
  let coverage=textureLoad(composite,at,0).a;
  let depth=textureLoad(sceneDepth,at,0);
  // Redundant draws never silently receive camera motion. For reactive output
  // no color history should survive. -4 marks composed water, film, or spray.
  if(coverage>0. || tag==0u || depth>=1.) {
    textureStore(field,at,vec4f(0,0,0,select(0.,-4.,coverage>0.))); return;
  }
  let uv=(vec2f(at)+.5)/vec2f(dim);
  // Offscreen island targets are intentionally stored GL-bottom-first.
  let world=f.invVP*vec4f(uv*2.-1.,depth*2.-1.,1.);
  let p=world/world.w;
  var prior=f.oldVP*p;
  if(tag==2u){prior=f.oldHull*p;} else if(tag==3u){prior=f.oldStone*p;}
  let oldUV=.5+.5*prior.xy/max(prior.w,1e-8);
  let z=f.policy.x*f.policy.y/(f.policy.y+depth*(f.policy.x-f.policy.y));
  let id=f32(tag);
  var flow=vec2f(0.);
  var accepted=false;
  if(f.policy.z>0. && (tag!=3u || f.policy.w>0.) && prior.w>0. &&
    abs(prior.z)<=prior.w && all(oldUV>=vec2f(0.)) && all(oldUV<vec2f(1.))){
    flow=oldUV-uv;
    let old=textureLoad(lastField,vec2i(oldUV*vec2f(dim)),0);
    // Last visible surface, not current depth at the reprojected point.
    // Reject when it was another class or its view distance differed. Keep
    // the negative class on first sightings so it is eligible next frame.
    accepted=abs(old.a)==id && abs(old.b-prior.w)<=max(.018,.006*prior.w);
  }
  textureStore(field,at,vec4f(flow,z,select(-id,id,accepted)));
}`

const mat = () => new Matrix4()
export function motionInputs(device, images, pending, base, composite, hull, stone) {
  base.motionTags = (mesh) => motionTag(mesh, hull, stone)
  const pipeline = device.createComputePipeline({
    label: 'Cove motion inputs (verification only)',
    layout: 'auto',
    compute: { module: device.createShaderModule({ code: motionWGSL }) },
  })
  const U = GPUTextureUsage,
    B = GPUBufferUsage
  const data = new Float32Array(68)
  const uniform = device.createBuffer({ size: data.byteLength, usage: B.UNIFORM | B.COPY_DST })
  const lastVP = mat(),
    hullModel = mat(),
    stoneModel = mat(),
    prev = mat()
  const pos = new Vector3(),
    rot = new Quaternion()
  let targets = [],
    views = [],
    groups = [],
    index = 0,
    width = 0,
    height = 0,
    oldDepth
  const priorProjection = mat()
  let priorTime = NaN,
    priorHour = NaN,
    oldStone = null,
    count = 0
  const clear = () => {
    for (const t of targets) t.destroy()
    targets = []
    views = []
    groups = []
    oldDepth = null
    priorTime = NaN
  }
  return {
    draw(time, hour, camera, inverseVP) {
      const rt = images.target(base)
      if (oldDepth !== rt.stencil || width !== base.width || height !== base.height) {
        clear()
        oldDepth = rt.stencil
        width = base.width
        height = base.height
        index = 0
        targets = [0, 1].map((i) =>
          device.createTexture({
            label: 'Cove surface motion ' + i,
            size: [width, height],
            format: 'rgba16float',
            usage: U.STORAGE_BINDING | U.TEXTURE_BINDING | U.COPY_SRC,
          }),
        )
        views = targets.map((t) => t.createView())
        groups = views.map((v, i) =>
          device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [
              { binding: 0, resource: { buffer: uniform } },
              { binding: 1, resource: images.texture(base.depthTexture).view },
              { binding: 2, resource: rt.stencil },
              { binding: 3, resource: images.texture(composite.texture).view },
              { binding: 4, resource: views[1 - i] },
              { binding: 5, resource: v },
            ],
          }),
        )
      }
      const continuous =
        Number.isFinite(priorTime) &&
        time > priorTime &&
        time - priorTime <= 0.1 &&
        Math.abs(hour - priorHour) < 0.02 &&
        camera.projectionMatrix.equals(priorProjection) &&
        pos.distanceToSquared(camera.position) < 1 &&
        Math.abs(rot.dot(camera.quaternion)) > 0.98
      inverseVP.toArray(data, 0)
      lastVP.toArray(data, 16)
      rigidReprojection(prev, lastVP, hullModel, hull.matrixWorld).toArray(data, 32)
      rigidReprojection(prev, lastVP, stoneModel, stone.matrixWorld).toArray(data, 48)
      data.set(
        [camera.near, camera.far, Number(continuous), Number(stone.visible && oldStone === stone.userData.throwSeed)],
        64,
      )
      device.queue.writeBuffer(uniform, 0, data)
      const pass = pending().beginComputePass({ label: 'Cove object motion and disocclusion' })
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, groups[index])
      pass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8))
      pass.end()
      index = 1 - index
      count++
      priorTime = time
      priorHour = hour
      oldStone = stone.visible ? stone.userData.throwSeed : null
      priorProjection.copy(camera.projectionMatrix)
      lastVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      hullModel.copy(hull.matrixWorld)
      stoneModel.copy(stone.matrixWorld)
      pos.copy(camera.position)
      rot.copy(camera.quaternion)
    },
    // Downstream reconstruction may bind this as a read-only sampled input.
    get fieldView() {
      return views[1 - index] ?? null
    },
    reset() {
      priorTime = NaN
      oldStone = null
    },
    dispose() {
      clear()
      uniform.destroy()
    },
    // Explicit numeric test readback only. No private images or GPU timings.
    async inspect() {
      if (!targets.length) return null
      const bytesPerRow = Math.ceil((width * 8) / 256) * 256
      const buffer = device.createBuffer({ size: bytesPerRow * height, usage: B.COPY_DST | B.MAP_READ })
      try {
        const cmd = device.createCommandEncoder()
        cmd.copyTextureToBuffer({ texture: targets[1 - index] }, { buffer, bytesPerRow }, [
          width,
          height,
        ])
        device.queue.submit([cmd.finish()])
        await buffer.mapAsync(GPUMapMode.READ)
        const pixels = new DataView(buffer.getMappedRange())
        const tags = [0, 0, 0, 0, 0],
          accepted = [0, 0, 0, 0],
          peakFlow = [0, 0, 0, 0],
          meanFlow = [0, 0, 0, 0]
        let finite = true
        for (let y = 0; y < height; y++)
          for (let x = 0; x < width; x++) {
            const i = y * bytesPerRow + x * 8
            const tag = pixels.getFloat16(i + 6, true),
              category = Math.abs(tag)
            if (!Number.isInteger(category) || category >= tags.length) {
              finite = false
              continue
            }
            tags[category]++
            if (tag > 0) {
              const d = Math.hypot(
                pixels.getFloat16(i, true) * width,
                pixels.getFloat16(i + 2, true) * height,
              )
              finite &&= Number.isFinite(d)
              accepted[tag]++
              meanFlow[tag] += d
              peakFlow[tag] = Math.max(peakFlow[tag], d)
            }
          }
        return {
          width,
          height,
          count,
          tags,
          accepted,
          peakFlow,
          meanFlow: meanFlow.map((s, i) => s / (accepted[i] || 1)),
          finite,
        }
      } finally {
        buffer.destroy()
      }
    },
  }
}
