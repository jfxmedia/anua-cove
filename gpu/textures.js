import * as T from 'three'
import { depthResolver } from './compute.js'

// One reusable downsample pipeline per format. Limit every view to one
// layer and mip so the source and destination subresources never overlap.
function downsample(device, timer) {
  const formats = new Map()
  const module = device.createShaderModule({
    code: `
  @group(0) @binding(0) var src: texture_2d<f32>;
  @group(0) @binding(1) var tap: sampler;
  struct Corner { @builtin(position) p:vec4f, @location(0) uv:vec2f }
  @vertex fn vertex(@builtin(vertex_index) id:u32)->Corner {
    let uv=vec2f(f32((id<<1u)&2u),f32(id&2u));
    return Corner(vec4f(uv*vec2f(2,-2)+vec2f(-1,1),0,1),uv);
  }
  @fragment fn fragment(in:Corner)->@location(0) vec4f {
    return textureSampleLevel(src,tap,in.uv,0.);
  }`,
  })
  const sampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear' })
  return (image) => {
    const { format } = image
    if (!formats.has(format))
      formats.set(
        format,
        device.createRenderPipeline({
          layout: 'auto',
          vertex: { module },
          fragment: { module, targets: [{ format }] },
        }),
      )
    const pipeline = formats.get(format),
      levels = []
    for (let layer = 0; layer < image.depthOrArrayLayers; layer++) {
      let prev
      for (let mip = 0; mip < image.mipLevelCount; mip++) {
        const view = image.createView({
          dimension: '2d',
          baseArrayLayer: layer,
          arrayLayerCount: 1,
          baseMipLevel: mip,
          mipLevelCount: 1,
        })
        if (prev) {
          const group = device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [
              { binding: 0, resource: prev },
              { binding: 1, resource: sampler },
            ],
          })
          levels.push({ view, group })
        }
        prev = view
      }
    }
    return (commands) => {
      for (const { view, group } of levels) {
        const pass = commands.beginRenderPass({
          timestampWrites: timer(),
          colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store' }],
        })
        pass.setPipeline(pipeline)
        pass.setBindGroup(0, group)
        pass.draw(3)
        pass.end()
      }
    }
  }
}
function formatOf(t) {
  if (t.format === T.RGBA_ASTC_8x8_Format) return 'astc-8x8-unorm'
  if (t.format === T.RGBA_ASTC_4x4_Format) return 'astc-4x4-unorm'
  if (t.format === T.RGBA_BPTC_Format) return 'bc7-rgba-unorm'
  if (t.format === T.RGB_ETC2_Format) return 'etc2-rgb8unorm'
  if (t.format === T.RedFormat) return 'r8unorm'
  if (t.format === T.RGFormat) return 'rg8unorm'
  return t.type === T.FloatType ? 'rgba32float' : 'rgba8unorm'
}
function wrap(mode) {
  return mode === T.RepeatWrapping
    ? 'repeat'
    : mode === T.MirroredRepeatWrapping
      ? 'mirror-repeat'
      : 'clamp-to-edge'
}
// Only explicit-LOD consumers can declare a bound. Include both sides of
// fractional LODs for trilinear filtering, even on non-square targets.
export function mipLevelCount(t, w, h) {
  if (!t.generateMipmaps) return 1
  const last = Math.floor(Math.log2(Math.max(w, h)))
  const lod = t.userData?.maxSampleLod
  return 1 + (Number.isFinite(lod) && lod >= 0 ? Math.min(last, Math.ceil(lod)) : last)
}

// Brush contacts provide component ranges in a 384 by 384 quaternion map.
// Merge nearby rows and bound the number of queue writes even in dense scrub.
export function writeChangedRows(ranges, stride, write) {
  ranges.sort((a, b) => a.start - b.start)
  let first = Math.floor(ranges[0].start / stride)
  let end = first,
    writes = 0
  for (const { start, count } of ranges) {
    const row = Math.floor(start / stride)
    if (row > end + 1 && writes < 7) {
      write(0, 1, first, end - first)
      writes++
      first = row
    }
    end = Math.max(end, Math.ceil((start + count) / stride))
  }
  write(0, 1, first, end - first)
}

export function textureStore(device, timer) {
  const U = GPUTextureUsage,
    images = new WeakMap(),
    targets = new WeakMap()
  // Single-pass attachments always clear and discard. Older browsers
  // still get those operations without the transient allocation hint.
  const temporary = U.RENDER_ATTACHMENT | (U.TRANSIENT_ATTACHMENT ?? 0)
  const mipmaps = downsample(device, timer),
    resolve = depthResolver(device, timer)
  const empty = new Map()
  // Shore surveys and atlases share one 64 KiB strip. writeTexture copies its input
  // at the call, so the next band can reuse it even on a different layer.
  const stripPixels = 16384
  let strip
  // Pack narrow RGBA8 strips only. Broad water, a single row and
  // two-byte rock history keep the source pitch.
  function canPack(data, pixel, width, columns, count) {
    return count > 1 && columns * 2 <= width && columns * count <= stripPixels &&
      pixel === 4 && data instanceof Uint8Array && data.byteOffset % 4 === 0
  }
  function writeBand(rec, data, width, height, z, x, start, columns, count) {
    if (rec.wordSource !== data) {
      rec.words = new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4)
      rec.wordSource = data
    }
    strip ??= new Uint32Array(stripPixels)
    const pixels = rec.words
    let src = (z * height + start) * width + x
    for (let row = 0, dst = 0; row < count; row++, src += width)
      for (let i = src, end = src + columns; i < end; i++) strip[dst++] = pixels[i]
    device.queue.writeTexture(
      { texture: rec.image, origin: [x, start, z] },
      strip,
      { offset: 0, bytesPerRow: columns * 4 },
      [columns, count, 1],
    )
  }
  function register(t, image, owned = false) {
    const dimension = t.isDataArrayTexture ? '2d-array' : image.dimension
    const tagged = image.format === 'depth24plus-stencil8'
    const view = image.createView({ dimension, ...(tagged && { aspect: 'depth-only' }) })
    const nearest =
      t.magFilter === T.NearestFilter || t.type === T.FloatType || image.format === 'r32float' ||
      ((image.format === 'depth24plus' || tagged) && !t.compareFunction)
    const filter = nearest ? 'nearest' : 'linear'
    const sampler = device.createSampler({
      addressModeU: wrap(t.wrapS),
      addressModeV: wrap(t.wrapT),
      addressModeW: wrap(t.wrapR),
      minFilter: filter,
      magFilter: filter,
      mipmapFilter: filter,
      maxAnisotropy: nearest ? 1 : Math.min(t.anisotropy, 16),
      compare: t.compareFunction ? 'less-equal' : undefined,
    })
    const record = { image, view, sampler, version: t.version, owned }
    images.set(t, record)
    return record
  }
  function target(rt) {
    if (targets.has(rt)) return targets.get(rt)
    const { width, height } = rt,
      size = [width, height],
      sampleCount = rt.samples || 1
    if (rt.motionTags && (sampleCount !== 1 || !rt.depthBuffer || !rt.depthTexture))
      throw Error('Motion inputs require single-sample scene depth')
    const cleanup = [],
      finish = []
    function create(params) {
      const image = device.createTexture({ size, ...params })
      cleanup.push(image)
      return image
    }
    // The two sun passes need fragment discard for leaf silhouettes,
    // but no colour output. Keep the comparison depth attachment alone.
    const attachments = rt.depthOnly ? [] : rt.textures
    const formats = attachments.map(formatOf)
    const colors = attachments.map((t, i) => {
      const format = formats[i]
      if (t.userData.discard) {
        const image = create({ format, sampleCount, usage: temporary })
        return { view: image.createView(), loadOp: 'clear', storeOp: 'discard' }
      }
      const image = create({
        format,
        usage: U.RENDER_ATTACHMENT | U.TEXTURE_BINDING,
        mipLevelCount: mipLevelCount(t, width, height),
      })
      register(t, image)
      if (image.mipLevelCount > 1) finish.push(mipmaps(image))
      const out = image.createView({ mipLevelCount: 1 })
      if (sampleCount === 1) return { view: out, loadOp: 'clear', storeOp: 'store' }
      const multi = create({ format, sampleCount, usage: temporary })
      return { view: multi.createView(), resolveTarget: out, loadOp: 'clear', storeOp: 'discard' }
    })
    let depth, stencil
    if (rt.depthBuffer) {
      const t = rt.depthTexture
      const image = create({
        format: rt.motionTags ? 'depth24plus-stencil8' : 'depth24plus',
        sampleCount,
        usage: t ? U.RENDER_ATTACHMENT | U.TEXTURE_BINDING : temporary,
      })
      depth = {
        view: image.createView(),
        depthLoadOp: 'clear',
        depthClearValue: 1,
        depthStoreOp: t ? 'store' : 'discard',
      }
      if (rt.motionTags) {
        stencil = image.createView({ aspect: 'stencil-only' })
        Object.assign(depth, { stencilLoadOp: 'clear', stencilClearValue: 0, stencilStoreOp: 'store' })
      }
      // A single-sampled depth24plus image supports an unfilterable-float binding.
      // Existing postpasses read the red channel only; no resolve or copy is needed.
      if (t?.compareFunction || (t && sampleCount === 1)) register(t, image)
      else if (t) {
        if (sampleCount !== 4) throw Error('Expected four-sample coast depth')
        const output = create({ format: 'r32float', usage: U.STORAGE_BINDING | U.TEXTURE_BINDING })
        register(t, output)
        finish.push(resolve(depth.view, output))
      }
    }
    const result = {
      colors, depth, formats, sampleCount, finish, width, height,
      stencil, motionTags: rt.motionTags, alphaSkip: rt.alphaSkip,
    }
    targets.set(rt, result)
    function dispose() {
      rt.removeEventListener('dispose', dispose)
      for (const image of cleanup) image.destroy()
      for (const t of rt.textures) images.delete(t)
      if (rt.depthTexture) images.delete(rt.depthTexture)
      targets.delete(rt)
    }
    rt.addEventListener('dispose', dispose)
    return result
  }
  function copy(layer, image, z = 0, generate = true) {
    device.queue.copyExternalImageToTexture(
      { source: layer.image, flipY: layer.flipY },
      { texture: image, origin: [0, 0, z], premultipliedAlpha: false },
      [image.width, image.height],
    )
    if (generate && image.mipLevelCount > 1) {
      const encoder = device.createCommandEncoder()
      mipmaps(image)(encoder)
      device.queue.submit([encoder.finish()])
    }
  }
  function texture(t, kind) {
    // A promoted pair shares the original slots across all passes.
    t = t?.userData?.plantDetail ?? t
    if (!t) {
      if (!empty.has(kind)) {
        const data =
          kind === 'sampler3D'
            ? new T.Data3DTexture(new Uint8Array(4), 1, 1, 1)
            : new T.DataTexture(new Uint8Array(4), 1, 1)
        empty.set(kind, texture(data))
      }
      return empty.get(kind)
    }
    let rec = images.get(t)
    if (!rec && t.renderTarget) {
      target(t.renderTarget)
      rec = images.get(t)
    }
    if (rec && (!rec.owned || rec.version === t.version)) return rec
    const { width, height, depth = 1, data } = t.image
    if (!rec) {
      const format = formatOf(t)
      const image = device.createTexture({
        format,
        size: [width, height, depth],
        dimension: t.isData3DTexture ? '3d' : '2d',
        mipLevelCount: t.isCompressedTexture ? t.mipmaps.length : mipLevelCount(t, width, height),
        usage:
          U.COPY_DST | U.TEXTURE_BINDING | (data || t.isCompressedTexture ? 0 : U.RENDER_ATTACHMENT),
      })
      rec = register(t, image, true)
      rec.version = -1
      t.addEventListener('dispose', function dispose() {
        t.removeEventListener('dispose', dispose)
        images.delete(t)
        image.destroy()
      })
    }
    if (t.isCompressedTexture) {
      // WebGPU copies the physical block extent, including sub-block mips.
      const edge = t.format === T.RGBA_ASTC_8x8_Format ? 8 : 4
      const block = t.format === T.RGB_ETC2_Format ? 8 : 16
      t.mipmaps.forEach((mip, mipLevel) => {
        const cols = Math.ceil(mip.width / edge),
          rows = Math.ceil(mip.height / edge)
        device.queue.writeTexture(
          { texture: rec.image, mipLevel },
          mip.data,
          { bytesPerRow: cols * block },
          [cols * edge, rows * edge, 1],
        )
      })
    } else if (data) {
      const bytesPerRow = data.byteLength / (height * depth)
      const pixel = bytesPerRow / width
      const write = (z, n, y = 0, rows = height, x = 0, columns = width) =>
        device.queue.writeTexture(
          { texture: rec.image, origin: [x, y, z] },
          data,
          { offset: (z * height + y) * bytesPerRow + x * pixel, bytesPerRow, rowsPerImage: height },
          [columns, rows, n],
        )
      const rects = t.userData?.updateRects
      if (rec.version !== -1 && rects?.size && !t.userData.full) {
        for (const r of rects.values()) {
          // The browser transfers the span between rows too. A packed
          // strip keeps unrelated atlas columns out of that span.
          if (r.source) {
            device.queue.writeTexture(
              { texture: rec.image, origin: [r.x, r.y, 0] },
              r.source,
              { offset: 0, bytesPerRow: r.width * pixel },
              [r.width, r.height, 1],
            )
          } else if (canPack(data, pixel, width, r.width, r.height)) {
            // Merged contact/flash and skipped draws need the latest
            // atlas bytes, not an individual simulation's source.
            writeBand(rec, data, width, height, 0, r.x, r.y, r.width, r.height)
          } else write(0, 1, r.y, r.height, r.x, r.width)
        }
      } else if (rec.version !== -1 && t.layerUpdates?.size) {
        for (const z of t.layerUpdates) {
          const bands = t.userData.updateRows?.[z]
          if (bands) {
            for (const b of bands) {
              if (!b.count) continue
              if (canPack(data, pixel, width, b.width, b.count))
                writeBand(rec, data, width, height, z, b.x, b.start, b.width, b.count)
              else write(z, 1, b.start, b.count, b.x, b.width)
            }
          } else write(z, 1)
        }
      } else if (rec.version !== -1 && t.isDataTexture && t.updateRanges.length) {
        writeChangedRows(t.updateRanges, data.length / height, write)
      } else write(0, depth)
      if (rects) {
        rects.clear()
        t.userData.full = false
      }
      t.clearUpdateRanges()
      t.clearLayerUpdates?.()
      t.onUpdate?.(t)
    } else if (!t.isDataArrayTexture) copy(t, rec.image)
    rec.version = t.version
    return rec
  }
  return {
    texture,
    target,
    register,
    copyTextureToTexture(layer, t, region, offset) {
      copy(layer, texture(t).image, offset.z, t.mipmapsAutoUpdate)
    },
  }
}
