// Object-aware temporal reconstruction. No additional geometry draws,
// no separately materialized motion field, and no readback during play.
import { Matrix4, Vector3, Quaternion, Texture } from 'three'
import { motionTag, rigidReprojection } from './motion-inputs.js'
import { reconstructionFilterWGSL } from './reconstruction-filter.js'

export function reconstructionJitter(frame) {
  function halton(i, b) {
    let v = 0,
      f = 1 / b
    while (i) {
      v += (i % b) * f
      i = Math.floor(i / b)
      f /= b
    }
    return v - 0.5
  }
  const i = (frame % 8) + 1
  return [halton(i, 2), halton(i, 3)]
}
export const historyBytes = (w, h, ow, oh) => 8 * (w * h + ow * oh)

export const reconstructionWGSL = `
struct Frame {
  invVP: mat4x4f, oldVP: mat4x4f, oldHull: mat4x4f, oldStone: mat4x4f,
  policy: vec4f,
  jitter: vec4f,
}
@group(0) @binding(0) var<uniform> f: Frame;
@group(0) @binding(1) var depth: texture_depth_2d;
@group(0) @binding(2) var tags: texture_2d<u32>;
@group(0) @binding(3) var source: texture_2d<f32>;
@group(0) @binding(4) var pastColor: texture_2d<f32>;
@group(0) @binding(5) var pastMeta: texture_2d<u32>;
@group(0) @binding(6) var resolved: texture_storage_2d<rgba8unorm,write>;
@group(0) @binding(7) var metadata: texture_storage_2d<r32uint,write>;

${reconstructionFilterWGSL}
fn viewDepth(d:f32)->f32 {
  return f.policy.x*f.policy.y/(f.policy.y+d*(f.policy.x-f.policy.y));
}
fn packDepth(z:f32,tag:u32)->u32 {
  return (bitcast<u32>(z)&0xfffffffcu)|tag;
}
fn decodedZ(m:u32)->f32 {return bitcast<f32>(m&0xfffffffcu);}
fn inside(uv:vec2f)->bool {
  return all(uv>=vec2f(0.))&&all(uv<vec2f(1.));
}
// Interpolate in display space without letting a previously visible frond,
// crest or silhouette leak into the background. The alpha channel holds the
// surface class, so hardware filtering here would blend invalid neighbors.
fn previousTap(p:vec2i, tag:u32)->vec4f {
  let t=textureLoad(pastColor,p,0);
  let sameClass=(u32(round(t.a*255.))&7u)==tag;
  return select(vec4f(0.),vec4f(t.rgb,1.),sameClass);
}
fn previousColor(uv:vec2f, size:vec2u, tag:u32)->vec4f {
  let pos=uv*vec2f(size)-.5;
  let a=vec2i(floor(pos));
  let t=fract(pos);
  let edge=vec2i(size)-1;
  let lo=max(a,vec2i(0));
  let hi=min(a+1,edge);
  return mix(mix(previousTap(lo,tag),previousTap(vec2i(hi.x,lo.y),tag),t.x),
             mix(previousTap(vec2i(lo.x,hi.y),tag),previousTap(hi,tag),t.x),t.y);
}
@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) gid:vec3u) {
  let size=textureDimensions(resolved);
  if(any(gid.xy>=size)){return;}
  let at=vec2i(gid.xy);
  let dim=textureDimensions(source);
  let r=vec2f(dim);
  let edge=vec2i(dim)-1;
  // Every input texel has exactly one writer (output >= input in both axes).
  // The second history is compact at input resolution rather than a full
  // RGBA16 motion image. Both outputs share the same dispatch.
  if(all(gid.xy<dim)) {
    let tag=textureLoad(tags,at,0).x;
    let d=textureLoad(depth,at,0);
    let safe=tag>0u&&tag<4u&&d<1.&&textureLoad(source,at,0).a==0.;
    textureStore(metadata,at,vec4u(select(0u,packDepth(viewDepth(d),tag),safe),0,0,0));
  }

  let uv=(vec2f(at)+.5)/vec2f(size);
  let px=(uv+f.jitter.xy)*r-.5;
  let a=vec2i(floor(px));
  let frac=fract(px);
  let p00=clamp(a,vec2i(0),edge);
  let p10=clamp(a+vec2i(1,0),vec2i(0),edge);
  let p01=clamp(a+vec2i(0,1),vec2i(0),edge);
  let p11=clamp(a+vec2i(1),vec2i(0),edge);
  let c00=textureLoad(source,p00,0);
  let c10=textureLoad(source,p10,0);
  let c01=textureLoad(source,p01,0);
  let c11=textureLoad(source,p11,0);
  let scale=r.x/f32(size.x);
  var c=reconstructionFilter(c00.rgb,c10.rgb,c01.rgb,c11.rgb,frac,scale);
  // Never blend an edge with reactive water, spray or foam, even if all
  // depth taps belong to static sand below it. Unknown material fails closed.
  let reactive=max(max(c00.a,c10.a),max(c01.a,c11.a))>0.;
  var tag=select(textureLoad(tags,p00,0).x,4u,reactive);
  var reused=false;
  if(!reactive&&tag>0u&&tag<4u&&textureLoad(tags,p10,0).x==tag&&
      textureLoad(tags,p01,0).x==tag&&textureLoad(tags,p11,0).x==tag) {
    let d00=textureLoad(depth,p00,0);
    let d10=textureLoad(depth,p10,0);
    let d01=textureLoad(depth,p01,0);
    let d11=textureLoad(depth,p11,0);
    let z0=viewDepth(min(min(d00,d10),min(d01,d11)));
    let z1=viewDepth(max(max(d00,d10),max(d01,d11)));
    // Same coarse surface class can still hide a different foreground.
    // Do not track depth edges as smooth surfaces.
    if(z1>=f.policy.y*.999||z1-z0>max(.025,.035*z0)){tag=0u;}
    else if(f.policy.z>0.&&(tag!=3u||f.policy.w>0.)) {
      let p=clamp(vec2i(floor(px+.5)),vec2i(0),edge);
      let s=(vec2f(p)+.5)/r;
      let d=textureLoad(depth,p,0);
      let h=f.invVP*vec4f(s*2.-1.,d*2.-1.,1.);
      let world=h/h.w;
      var old=f.oldVP*world;
      if(tag==2u){old=f.oldHull*world;}else if(tag==3u){old=f.oldStone*world;}
      let prevUV=.5+.5*old.xy/max(old.w,1e-8)+uv-(s-f.jitter.xy);
      // Color history is in unjittered output coordinates. Depth history is
      // in the previous jittered input raster. Test depth before reading color.
      let prevMetaUV=prevUV+f.jitter.zw;
      if(old.w>0.&&abs(old.z)<=old.w&&inside(prevUV)&&inside(prevMetaUV)) {
        let m=textureLoad(pastMeta,vec2i(prevMetaUV*r),0).x;
        if((m&3u)==tag&&abs(decodedZ(m)-old.w)<=max(.018,.006*old.w)) {
          let history=previousColor(prevUV,size,tag);
          // Require a majority of compatible history. Reduce trust near
          // disocclusions, during quick turns and on moving shadow edges.
          if(history.a>.5) {
            let past=history.rgb/history.a;
            let delta=abs(c-past);
            let change=max(max(delta.r,delta.g),delta.b);
            let travel=length((prevUV-uv)*r);
            let stable=(1.-smoothstep(.018,.105,change))*(1.-.55*smoothstep(1.,14.,travel));
            let weight=mix(.78,.56,scale*2.-1.)*stable*history.a;
            // Limit the reprojected color to the local range and variance.
            // At half scale a single bright texel may span four output pixels.
            let lo=min(min(c00.rgb,c10.rgb),min(c01.rgb,c11.rgb));
            let hi=max(max(c00.rgb,c10.rgb),max(c01.rgb,c11.rgb));
            let mean=.25*(c00.rgb+c10.rgb+c01.rgb+c11.rgb);
            let square=.25*(c00.rgb*c00.rgb+c10.rgb*c10.rgb+c01.rgb*c01.rgb+c11.rgb*c11.rgb);
            let radius=1.35*sqrt(max(vec3f(0.),square-mean*mean))+.002;
            c=mix(c,clamp(past,max(lo,mean-radius),min(hi,mean+radius)),weight);
            reused=weight>0.;
          }
        }
      }
    }
  } else if(!reactive) {tag=0u;}
  // Alpha stores eligibility and a test-only history-used bit. The exposure
  // finishing shader reads only RGB; no new shader catalog is required.
  textureStore(resolved,at,vec4f(c,f32(tag+select(0u,8u,reused))/255.));
}`

const mat = () => new Matrix4()
export function reconstruction(device, images, pending, base, composite, hull, stone, timestampWrites) {
  const classify = (mesh) => motionTag(mesh, hull, stone)
  let pipeline, uniform
  const U = GPUTextureUsage,
    B = GPUBufferUsage
  const data = new Float32Array(72)
  const projection = mat(),
    invProjection = mat(),
    previousVP = mat(),
    prev = mat(),
    hullModel = mat(),
    stoneModel = mat()
  const position = new Vector3(),
    rotation = new Quaternion()
  const jitter = [0, 0],
    previousJitter = [0, 0],
    sequence = Array.from({ length: 8 }, (_, i) => reconstructionJitter(i))
  let color = [],
    meta = [],
    aliases = [],
    groups = [],
    oldDepth = null
  let width = 0,
    height = 0,
    ow = 0,
    oh = 0,
    index = 0,
    phase = 0,
    count = 0,
    previousTime = NaN,
    previousHour = NaN,
    oldStone = false
  let jittered = false
  const previousProjection = mat()
  const reset = () => {
    previousTime = NaN
    oldStone = false
    phase = 0
  }
  function release() {
    for (const t of [...color, ...meta]) t.destroy()
    color = []
    meta = []
    aliases = []
    groups = []
    oldDepth = null
    index = 0
    reset()
  }
  let enabled = false
  const active = () =>
    enabled && width > 0 && height > 0 && width <= ow && height <= oh && (width < ow || height < oh)
  function setup() {
    const rt = images.target(base)
    if (oldDepth === rt.stencil && color.length) return
    release()
    pipeline ??= device.createComputePipeline({
      label: 'Cove conservative temporal reconstruction',
      layout: 'auto',
      compute: { module: device.createShaderModule({ code: reconstructionWGSL }) },
    })
    uniform ??= device.createBuffer({ size: data.byteLength, usage: B.UNIFORM | B.COPY_DST })
    oldDepth = rt.stencil
    color = [0, 1].map((i) =>
      device.createTexture({
        label: 'Cove color history ' + i,
        size: [ow, oh],
        format: 'rgba8unorm',
        usage: U.STORAGE_BINDING | U.TEXTURE_BINDING | U.COPY_SRC,
      }),
    )
    meta = [0, 1].map((i) =>
      device.createTexture({
        label: 'Cove depth/class history ' + i,
        size: [width, height],
        format: 'r32uint',
        usage: U.STORAGE_BINDING | U.TEXTURE_BINDING,
      }),
    )
    aliases = color.map((image) => {
      const t = new Texture()
      images.register(t, image)
      return t
    })
    groups = color.map((image, i) =>
      device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: uniform } },
          { binding: 1, resource: images.texture(base.depthTexture).view },
          { binding: 2, resource: rt.stencil },
          { binding: 3, resource: images.texture(composite.texture).view },
          { binding: 4, resource: color[1 - i].createView() },
          { binding: 5, resource: meta[1 - i].createView() },
          { binding: 6, resource: image.createView() },
          { binding: 7, resource: meta[i].createView() },
        ],
      }),
    )
  }
  return {
    get active() {
      return active()
    },
    get nominalProjection() {
      return jittered ? projection : null
    },
    get bytes() {
      return active() ? historyBytes(width, height, ow, oh) : 0
    },
    resize(w, h, outW, outH, backgroundCopy, useHistory = true) {
      if (enabled === useHistory && width === w && height === h && ow === outW && oh === outH) {
        reset()
        return
      }
      const wasActive = active()
      release()
      enabled = useHistory
      width = w
      height = h
      ow = outW
      oh = outH
      if (wasActive !== active()) {
        // Output-only resizes can change eligibility without reallocating
        // the input targets. Drop the old depth and write-mask descriptors.
        base.dispose()
        composite.dispose()
        base.motionTags = active() ? classify : null
        composite.alphaSkip = active() ? backgroundCopy : null
      }
    },
    begin(camera) {
      if (!active()) return
      setup()
      projection.copy(camera.projectionMatrix)
      invProjection.copy(camera.projectionMatrixInverse)
      const pair = sequence[phase++ % 8]
      jitter[0] = pair[0] / width
      jitter[1] = pair[1] / height
      camera.projectionMatrix.elements[8] -= 2 * jitter[0]
      camera.projectionMatrix.elements[9] -= 2 * jitter[1]
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
      jittered = true
    },
    finish(camera) {
      if (!jittered) return
      camera.projectionMatrix.copy(projection)
      camera.projectionMatrixInverse.copy(invProjection)
      jittered = false
    },
    draw(time, hour, camera, inverseVP, eyeDepth) {
      if (!jittered) return null
      // Underwater the background itself is optically altered. Reject
      // all history there and on the first frame back above the surface.
      const clearLens = eyeDepth < -camera.near
      const continuous =
        clearLens &&
        Number.isFinite(previousTime) &&
        time > previousTime &&
        time - previousTime <= 0.1 &&
        Math.abs(hour - previousHour) < 0.02 &&
        position.distanceToSquared(camera.position) < 1 &&
        Math.abs(rotation.dot(camera.quaternion)) > 0.98 &&
        projection.equals(previousProjection)
      inverseVP.toArray(data, 0)
      previousVP.toArray(data, 16)
      rigidReprojection(prev, previousVP, hullModel, hull.matrixWorld).toArray(data, 32)
      rigidReprojection(prev, previousVP, stoneModel, stone.matrixWorld).toArray(data, 48)
      data.set([camera.near, camera.far, Number(continuous), Number(oldStone && stone.visible)], 64)
      data.set(jitter, 68)
      data.set(previousJitter, 70)
      device.queue.writeBuffer(uniform, 0, data)
      const pass = pending().beginComputePass({
        label: 'Cove temporal reconstruction (opt in)',
        timestampWrites: timestampWrites('reconstruction'),
      })
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, groups[index])
      pass.dispatchWorkgroups(Math.ceil(ow / 8), Math.ceil(oh / 8))
      pass.end()
      const output = aliases[index]
      index = 1 - index
      count++
      previousTime = clearLens ? time : NaN
      previousHour = hour
      previousVP.multiplyMatrices(projection, camera.matrixWorldInverse)
      hullModel.copy(hull.matrixWorld)
      stoneModel.copy(stone.matrixWorld)
      oldStone = stone.visible
      position.copy(camera.position)
      rotation.copy(camera.quaternion)
      previousProjection.copy(projection)
      previousJitter[0] = jitter[0]
      previousJitter[1] = jitter[1]
      return output
    },
    reset,
    dispose() {
      release()
      uniform?.destroy()
    },
    async inspect() {
      if (!color.length) return null
      const row = Math.ceil((ow * 4) / 256) * 256
      const buffer = device.createBuffer({ size: row * oh, usage: B.MAP_READ | B.COPY_DST })
      try {
        const cmd = device.createCommandEncoder()
        cmd.copyTextureToBuffer({ texture: color[1 - index] }, { buffer, bytesPerRow: row }, [ow, oh])
        device.queue.submit([cmd.finish()])
        await buffer.mapAsync(GPUMapMode.READ)
        const a = new Uint8Array(buffer.getMappedRange()),
          tags = [0, 0, 0, 0, 0],
          reuse = [0, 0, 0, 0, 0]
        for (let y = 0; y < oh; y++)
          for (let x = 0; x < ow; x++) {
            const n = a[y * row + x * 4 + 3],
              tag = n & 7
            tags[tag]++
            if (n & 8) reuse[tag]++
          }
        return {
          width: ow,
          height: oh,
          input: [width, height],
          tags,
          reuse,
          count,
          bytes: historyBytes(width, height, ow, oh),
          jitter: [...jitter],
        }
      } finally {
        buffer.destroy()
      }
    },
  }
}
